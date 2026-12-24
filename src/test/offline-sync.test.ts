import { describe, it, expect, vi, beforeEach } from 'vitest';

/* --------------------------- in-memory fake database -------------------------- */

const rows: Record<string, Record<string, any>[]> = { courses: [], topics: [], course_canvases: [], topic_frames: [], topic_media: [], sentence_media_links: [] };

function table(name: string) {
  const t = rows[name];
  return {
    select: () => {
      const filters: Array<[string, unknown]> = [];
      const chain: any = {
        eq: (c: string, v: unknown) => { filters.push([c, v]); return chain; },
        maybeSingle: async () => ({ data: t.find((r) => filters.every(([c, v]) => r[c] === v)) ?? null, error: null }),
      };
      return chain;
    },
    insert: async (row: any) => {
      if (t.some((r) => r.id === row.id)) return { error: { message: 'duplicate key' } };
      t.push({ updated_at: new Date().toISOString(), ...row });
      return { error: null };
    },
    update: (patch: any) => ({
      eq: (_c: string, v: string) => {
        const apply = () => {
          const r = t.find((x) => x.id === v);
          if (r) Object.assign(r, patch, { updated_at: new Date().toISOString() });
          return r ? [{ id: v }] : [];
        };
        // Mirrors PostgREST: `.select('id')` returns the affected rows.
        return { select: async () => ({ data: apply(), error: null }) };
      },
    }),
    delete: () => ({
      eq: (_c: string, v: string) => {
        const apply = () => {
          const i = t.findIndex((x) => x.id === v);
          if (i >= 0) { t.splice(i, 1); return [{ id: v }]; }
          return [];
        };
        return { select: async () => ({ data: apply(), error: null }) };
      },
    }),

  };
}

vi.mock('@/integrations/supabase/client', () => ({
  supabase: { from: (name: string) => table(name) },
}));

/* ------------------------------- fake outbox db ------------------------------- */

let outbox: any[] = [];
const meta: Record<string, unknown> = {};

vi.mock('@/lib/offline/db', () => ({
  listOutbox: async () => [...outbox].sort((a, b) => a.createdAt - b.createdAt),
  putOutboxEntry: async (e: any) => {
    const i = outbox.findIndex((x) => x.id === e.id);
    if (i >= 0) outbox[i] = e; else outbox.push(e);
  },
  deleteOutboxEntry: async (id: string) => { outbox = outbox.filter((e) => e.id !== id); },
  setMeta: async (k: string, v: unknown) => { meta[k] = v; },
}));

import { setOfflineState } from '@/lib/offline/state';
import { syncOutbox, resolveConflict } from '@/lib/offline/sync';

function entry(over: Partial<any> = {}) {
  return {
    id: crypto.randomUUID(),
    entity: 'topic',
    op: 'update',
    entityId: 't1',
    patch: { title: 'Mine' },
    baseUpdatedAt: null,
    userId: 'u1',
    createdAt: Date.now(),
    state: 'pending',
    attempts: 0,
    ...over,
  };
}

beforeEach(() => {
  rows.courses = []; rows.topics = []; rows.course_canvases = []; rows.topic_frames = []; rows.topic_media = []; rows.sentence_media_links = [];
  outbox = [];
  setOfflineState({ writeEnabled: true, userId: 'u1', adminName: 'inkd', online: true });
});

describe('offline sync', () => {
  it('applies a queued insert exactly once even when replayed twice', async () => {
    const e = entry({ op: 'insert', entity: 'course', entityId: 'c1', patch: { title: 'New course' } });
    outbox.push(e);
    await syncOutbox();
    // simulate the same change being queued again (e.g. a duplicated device queue)
    outbox.push({ ...e, id: crypto.randomUUID() });
    await syncOutbox();
    expect(rows.courses.filter((r) => r.id === 'c1')).toHaveLength(1);
  });

  it('keeps an update whose row cannot be read back (deleted OR access-denied are indistinguishable)', async () => {
    outbox.push(entry());
    const report = await syncOutbox();
    expect(report.failed).toBe(1);
    expect(outbox).toHaveLength(1);
    expect(outbox[0].state).toBe('failed');
    expect(outbox[0].patch).toEqual({ title: 'Mine' });
  });


  it('soft-deletes rather than removing rows', async () => {
    rows.topics.push({ id: 't1', title: 'A', is_deleted: false, updated_at: new Date().toISOString() });
    outbox.push(entry({ op: 'delete', patch: { deleted_by: 'admin' } }));
    await syncOutbox();
    expect(rows.topics).toHaveLength(1);
    expect(rows.topics[0].is_deleted).toBe(true);
  });

  it('replays an offline slide appearance change', async () => {
    rows.topic_frames.push({ id: 'f1', topic_id: 't1', background_color: null, updated_at: new Date().toISOString() });
    outbox.push(entry({ entity: 'topic_frame', entityId: 'f1', patch: { background_color: '#dbeafe' } }));
    await syncOutbox();
    expect(rows.topic_frames[0].background_color).toBe('#dbeafe');
    expect(outbox).toHaveLength(0);
  });

  it('replays an offline course canvas appearance change', async () => {
    rows.course_canvases.push({ id: 'cc1', course_id: 'c1', background_color: null, updated_at: new Date().toISOString() });
    outbox.push(entry({ entity: 'course_canvas', entityId: 'cc1', patch: { background_color: '#0f172a' } }));
    await syncOutbox();
    expect(rows.course_canvases[0].background_color).toBe('#0f172a');
  });

  it('upserts a queued sentence media link by topic and sentence', async () => {
    rows.sentence_media_links.push({ id: 'server-link', topic_id: 't1', sentence_index: 2, media_id: 'old', updated_at: new Date().toISOString() });
    outbox.push(entry({
      entity: 'sentence_media_link', op: 'insert', entityId: 'local-link',
      patch: { topic_id: 't1', sentence_index: 2, sentence_text: 'Hello', media_id: 'new' },
    }));
    await syncOutbox();
    expect(rows.sentence_media_links).toHaveLength(1);
    expect(rows.sentence_media_links[0].media_id).toBe('new');
  });

  it('parks a conflict when the server row moved on', async () => {
    const base = new Date(Date.now() - 60_000).toISOString();
    rows.topics.push({ id: 't1', title: 'Server version', updated_at: new Date().toISOString() });
    outbox.push(entry({ baseUpdatedAt: base }));
    const report = await syncOutbox();
    expect(report.conflicts).toBe(1);
    expect(rows.topics[0].title).toBe('Server version');
    expect(outbox[0].state).toBe('conflict');
  });

  it('keeps mine when the user resolves a conflict that way', async () => {
    const base = new Date(Date.now() - 60_000).toISOString();
    rows.topics.push({ id: 't1', title: 'Server version', updated_at: new Date().toISOString() });
    outbox.push(entry({ baseUpdatedAt: base }));
    await syncOutbox();
    await resolveConflict(outbox[0].id, 'mine');
    expect(rows.topics[0].title).toBe('Mine');
    expect(outbox).toHaveLength(0);
  });

  it('discards the offline edit when the user keeps the server version', async () => {
    const base = new Date(Date.now() - 60_000).toISOString();
    rows.topics.push({ id: 't1', title: 'Server version', updated_at: new Date().toISOString() });
    outbox.push(entry({ baseUpdatedAt: base }));
    await syncOutbox();
    await resolveConflict(outbox[0].id, 'server');
    expect(rows.topics[0].title).toBe('Server version');
    expect(outbox).toHaveLength(0);
  });
});
