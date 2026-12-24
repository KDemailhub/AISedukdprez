import { supabase } from '@/integrations/supabase/client';
import {
  deleteOutboxEntry,
  listOutbox,
  putOutboxEntry,
  setMeta,
  type OfflineEntity,
  type OutboxEntry,
} from './db';
import { emitOutboxChanged, getOfflineState, isNetworkError } from './state';

const TABLE: Record<OfflineEntity, 'courses' | 'topics' | 'course_canvases' | 'topic_frames' | 'topic_media' | 'sentence_media_links'> = {
  course: 'courses',
  topic: 'topics',
  course_canvas: 'course_canvases',
  topic_frame: 'topic_frames',
  topic_media: 'topic_media',
  sentence_media_link: 'sentence_media_links',
};

export type ConflictChoice = 'mine' | 'server' | 'skip';

export interface SyncReport {
  applied: number;
  conflicts: number;
  failed: number;
  skipped: number;
}

let running = false;

async function fetchServerRow(entity: OfflineEntity, id: string) {
  const { data, error } = await (supabase as any)
    .from(TABLE[entity])
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  return data as Record<string, unknown> | null;
}

async function findTopicMediaPair(patch: Record<string, unknown>) {
  const topicId = patch.topic_id as string | undefined;
  const mediaId = patch.media_id as string | undefined;
  if (!topicId || !mediaId) return null;
  const { data, error } = await (supabase as any)
    .from('topic_media')
    .select('*')
    .eq('topic_id', topicId)
    .eq('media_id', mediaId)
    .maybeSingle();
  if (error) throw error;
  return data as Record<string, unknown> | null;
}

async function findSentenceMediaLink(patch: Record<string, unknown>) {
  const topicId = patch.topic_id as string | undefined;
  const sentenceIndex = patch.sentence_index as number | undefined;
  if (!topicId || sentenceIndex == null) return null;
  const { data, error } = await (supabase as any)
    .from('sentence_media_links')
    .select('*')
    .eq('topic_id', topicId)
    .eq('sentence_index', sentenceIndex)
    .maybeSingle();
  if (error) throw error;
  return data as Record<string, unknown> | null;
}

/**
 * Runs one replay write and proves it changed a row.
 *
 * PostgREST answers 200 with no error when row-level security filters the
 * target, so an unauthorised update looks identical to a successful one. The
 * queue used to delete the entry at that point, destroying the only copy of
 * the user's offline work. Every replay write now asks for the affected ids
 * back and throws when none come, which parks the entry as failed instead.
 */
async function applyWrite(builder: any, what: string): Promise<void> {
  const { data, error } = await builder.select('id');
  if (error) throw error;
  const rows = Array.isArray(data) ? data : data ? [data] : [];
  if (rows.length === 0) {
    throw new Error(`${what} was not applied — the database accepted the request but changed nothing (it may be denied, or the row may be gone). Your queued change has been kept.`);
  }
}

async function applyEntry(entry: OutboxEntry, force = false): Promise<'applied' | 'conflict' | 'dropped'> {
  const table = TABLE[entry.entity];

  if (entry.op === 'insert') {
    const existing = await fetchServerRow(entry.entity, entry.entityId);
    // Replaying an insert that already landed is a no-op, never a duplicate.
    if (existing) return 'dropped';
    // A link for the same (topic, media) pair may already exist under another id.
    if (entry.entity === 'topic_media' && (await findTopicMediaPair(entry.patch))) return 'dropped';
    if (entry.entity === 'sentence_media_link') {
      const existingLink = await findSentenceMediaLink(entry.patch);
      if (existingLink) {
        await applyWrite(
          (supabase as any).from(table).update(entry.patch).eq('id', existingLink.id as string),
          'Sentence media link',
        );
        return 'applied';
      }
    }
    const { error } = await (supabase as any)
      .from(table)
      .insert({ id: entry.entityId, ...entry.patch });
    if (error) throw error;
    return 'applied';
  }

  if (entry.op === 'delete' && entry.entity === 'topic_media') {
    // Match on the pair: the device may not have known the server-side row id.
    const pair = await findTopicMediaPair(entry.patch);
    if (!pair) return 'dropped';
    await applyWrite((supabase as any).from(table).delete().eq('id', pair.id as string), 'Media unlink');
    return 'applied';
  }

  if (entry.op === 'delete' && entry.entity === 'sentence_media_link') {
    const link = await findSentenceMediaLink(entry.patch);
    if (!link) return 'dropped';
    await applyWrite((supabase as any).from(table).delete().eq('id', link.id as string), 'Sentence media unlink');
    return 'applied';
  }

  const server = await fetchServerRow(entry.entity, entry.entityId);
  if (!server) {
    // We cannot see the row. That means it was deleted OR that read access is
    // denied — indistinguishable from here. Deleting the queued change would
    // throw the work away on a guess, so keep it and tell the user.
    throw new Error('The row this change belongs to could not be read back (deleted, or not visible to your account). Your queued change has been kept.');
  }

  if (entry.op === 'delete') {
    if (server.is_deleted === true) return 'dropped';
    await applyWrite(
      (supabase as any)
        .from(table)
        .update({ is_deleted: true, deleted_at: new Date().toISOString(), deleted_by: entry.patch.deleted_by ?? 'offline' })
        .eq('id', entry.entityId),
      'Delete',
    );
    return 'applied';
  }


  // update
  const serverUpdatedAt = server.updated_at as string | undefined;
  if (
    !force &&
    entry.baseUpdatedAt &&
    serverUpdatedAt &&
    new Date(serverUpdatedAt).getTime() > new Date(entry.baseUpdatedAt).getTime() + 1000
  ) {
    await putOutboxEntry({ ...entry, state: 'conflict', serverRow: server });
    return 'conflict';
  }

  await applyWrite((supabase as any).from(table).update(entry.patch).eq('id', entry.entityId), 'Update');
  return 'applied';
}


/**
 * Replays queued changes in creation order. Stops nothing on conflict — the
 * conflicting entry is parked for the user to decide and the rest continues.
 */
export async function syncOutbox(): Promise<SyncReport> {
  const report: SyncReport = { applied: 0, conflicts: 0, failed: 0, skipped: 0 };
  if (running) return report;
  const { userId } = getOfflineState();
  if (!userId) return report;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return report;

  running = true;
  try {
    const entries = await listOutbox(userId);
    for (const entry of entries) {
      if (entry.state === 'conflict') { report.conflicts += 1; continue; }
      try {
        const result = await applyEntry(entry);
        if (result === 'conflict') {
          report.conflicts += 1;
        } else {
          await deleteOutboxEntry(entry.id);
          report.applied += result === 'applied' ? 1 : 0;
          report.skipped += result === 'dropped' ? 1 : 0;
        }
      } catch (err) {
        report.failed += 1;
        const message = (err as { message?: string })?.message ?? 'Unknown error';
        await putOutboxEntry({
          ...entry,
          state: isNetworkError(err) ? 'pending' : 'failed',
          attempts: entry.attempts + 1,
          lastError: message,
        });
        // A network drop mid-replay: stop and try again on the next reconnect.
        if (isNetworkError(err)) break;
      }
    }
    await setMeta('lastSyncAt', Date.now());
  } finally {
    running = false;
    emitOutboxChanged();
  }
  return report;
}

/** User decision for a parked conflict. */
export async function resolveConflict(entryId: string, choice: ConflictChoice) {
  const { userId } = getOfflineState();
  const entries = await listOutbox(userId ?? undefined);
  const entry = entries.find((e) => e.id === entryId);
  if (!entry) return;

  if (choice === 'server' || choice === 'skip') {
    await deleteOutboxEntry(entry.id);
    emitOutboxChanged();
    return;
  }

  try {
    await applyEntry({ ...entry, state: 'pending' }, true);
    await deleteOutboxEntry(entry.id);
  } catch (err) {
    await putOutboxEntry({
      ...entry,
      state: 'failed',
      attempts: entry.attempts + 1,
      lastError: (err as { message?: string })?.message ?? 'Unknown error',
    });
  }
  emitOutboxChanged();
}

export async function retryFailed() {
  const { userId } = getOfflineState();
  const entries = await listOutbox(userId ?? undefined);
  await Promise.all(
    entries
      .filter((e) => e.state === 'failed')
      .map((e) => putOutboxEntry({ ...e, state: 'pending', lastError: undefined })),
  );
  emitOutboxChanged();
  return syncOutbox();
}
