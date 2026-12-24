import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { mutate } from '@/lib/db/write';
import { readSnapshot, saveSnapshot } from '@/lib/offline/db';
import { getSnapshotUserId } from '@/lib/offline/identity';
import { isOffline } from '@/lib/offline/state';

import {
  TopicTranslation,
  TranslateOptions,
  browserTranslate,
  hasBrowserTranslator,
  languageBase,
} from '@/lib/podcast/translation';

interface Row {
  id: string;
  topic_id: string;
  language: string;
  sentences: unknown;
  human_edited: unknown;
  source_fingerprint: string;
  source_sentence_count: number;
  status: string;
  provider: string | null;
}

function toTranslation(row: Row): TopicTranslation {
  return {
    id: row.id,
    topic_id: row.topic_id,
    language: row.language,
    sentences: Array.isArray(row.sentences) ? (row.sentences as string[]) : [],
    human_edited: Array.isArray(row.human_edited) ? (row.human_edited as boolean[]) : [],
    source_fingerprint: row.source_fingerprint ?? '',
    source_sentence_count: row.source_sentence_count ?? 0,
    status: row.status === 'ready' ? 'ready' : row.status === 'failed' ? 'failed' : 'draft',
    provider: row.provider,
  };
}

/**
 * Prepared narration translations for one topic (or a whole course when
 * `topicIds` is supplied). Reads are snapshot-cached so the podcast player can
 * switch language while offline.
 */
export function useTopicTranslations(topicIds: string[]) {
  const [translations, setTranslations] = useState<TopicTranslation[]>([]);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);
  const key = topicIds.slice().sort().join(',');

  const fetchAll = useCallback(async () => {
    const id = ++seq.current;
    const ids = key ? key.split(',') : [];
    if (ids.length === 0) {
      setTranslations([]);
      return;
    }
    setLoading(true);
    const userId = await getSnapshotUserId();
    const snapshotName = `topic-translations:${ids[0]}`;
    if (isOffline() && userId) {
      setTranslations((await readSnapshot<TopicTranslation[]>(userId, snapshotName)) ?? []);
      setLoading(false);
      return;
    }
    try {
      const { data, error } = await supabase
        .from('topic_script_translations')
        .select('*')
        .in('topic_id', ids);
      if (error) throw error;
      if (id !== seq.current) return;
      const rows = (data ?? []).map((r) => toTranslation(r as unknown as Row));
      setTranslations(rows);
      if (userId) void saveSnapshot(userId, snapshotName, rows);
    } catch (err) {
      console.warn('Failed to load translations', err);
      if (id === seq.current) setTranslations([]);
    } finally {
      if (id === seq.current) setLoading(false);
    }
  }, [key]);

  useEffect(() => { void fetchAll(); }, [fetchAll]);

  const find = useCallback(
    (topicId: string, language: string) =>
      translations.find((t) => t.topic_id === topicId && t.language === language),
    [translations],
  );

  /** Tier-1 write: verified, loud on refusal. */
  const save = useCallback(
    async (input: Omit<TopicTranslation, 'id'>) => {
      const rows = await mutate<{ id: string }>(
        { table: 'topic_script_translations', op: 'upsert', label: 'Translation' },
        () =>
          supabase
            .from('topic_script_translations')
            .upsert(
              {
                topic_id: input.topic_id,
                language: input.language,
                sentences: input.sentences,
                human_edited: input.human_edited,
                source_fingerprint: input.source_fingerprint,
                source_sentence_count: input.source_sentence_count,
                status: input.status,
                provider: input.provider ?? null,
              },
              { onConflict: 'topic_id,language' },
            )
            .select('id') as any,
      );
      await fetchAll();
      return rows[0]?.id;
    },
    [fetchAll],
  );

  const remove = useCallback(
    async (topicId: string, language: string) => {
      await mutate<{ id: string }>(
        { table: 'topic_script_translations', op: 'delete', label: 'Translation' },
        () =>
          supabase
            .from('topic_script_translations')
            .delete()
            .eq('topic_id', topicId)
            .eq('language', language)
            .select('id') as any,
      );
      await fetchAll();
    },
    [fetchAll],
  );

  return { translations, loading, find, save, remove, refetch: fetchAll };
}

export interface AutoTranslateResult {
  sentences: string[];
  provider: string;
}

/**
 * Fill a sentence array automatically using the author's own browser
 * (free, private, on-device). There is no server or paid fallback: if the
 * device cannot translate, the author pastes the lines in instead.
 * Always returns the same number of lines as it was given, or throws.
 */
export async function autoTranslate(
  sentences: string[],
  languageCode: string,
  opts: TranslateOptions = {},
): Promise<AutoTranslateResult> {
  const base = languageBase(languageCode);

  if (hasBrowserTranslator()) {
    // One call per sentence, in order, so media links stay aligned.
    const local = await browserTranslate(sentences, base, opts);
    if (local && local.length === sentences.length) {
      return { sentences: local, provider: 'browser' };
    }
  }

  throw new Error(
    'This device cannot translate on its own. Use a browser with built-in translation, or paste the translated lines in — one line per English line.',
  );
}
