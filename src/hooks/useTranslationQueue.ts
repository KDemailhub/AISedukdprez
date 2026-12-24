import { useEffect, useMemo, useRef, useState } from 'react';
import { parseSentences } from '@/lib/podcast/sentences';
import {
  TARGET_LANGUAGES,
  browserTranslate,
  createTranslator,
  fingerprintSentences,
  translationState,
  translatorAvailability,
} from '@/lib/podcast/translation';
import { useTopicTranslations } from '@/hooks/useTopicTranslations';

/**
 * Background re-translation for ONE topic.
 *
 * Runs strictly after a save has already landed (this hook only ever reads the
 * saved script), on the author's own device, and never blocks or touches the
 * topic save itself. A failure is recorded as `failed` on the translation row
 * and left retryable — the topic save is unaffected either way.
 *
 * It only refreshes languages that already exist for the topic: it never
 * silently starts a new language, and never triggers a language-pack download
 * (packs are installed from an explicit Enable action).
 */
export function useTranslationQueue(topicId: string | null, script: string, enabled: boolean) {
  const ids = useMemo(() => (topicId ? [topicId] : []), [topicId]);
  const { translations, find, save } = useTopicTranslations(ids);
  const [status, setStatus] = useState<string>('');
  const runningFor = useRef<string>('');

  const source = useMemo(() => parseSentences(script), [script]);
  const fingerprint = useMemo(() => fingerprintSentences(source), [source]);

  useEffect(() => {
    if (!enabled || !topicId || source.length === 0) return;
    const key = `${topicId}:${fingerprint}`;
    if (runningFor.current === key) return;

    const stale = TARGET_LANGUAGES.filter((l) => {
      const state = translationState(find(topicId, l.code), fingerprint, source.length);
      return state === 'stale' || state === 'failed';
    });
    if (stale.length === 0) return;

    runningFor.current = key;
    let cancelled = false;

    void (async () => {
      for (const lang of stale) {
        if (cancelled) return;
        // Only use a pack that is already installed — never start a download.
        if ((await translatorAvailability(lang.base)) !== 'available') continue;
        setStatus(`Updating ${lang.label} translation…`);
        const previous = find(topicId, lang.code);
        try {
          const translator = await createTranslator(lang.base);
          try {
            const lines = await browserTranslate(source, lang.base, { translator });
            if (cancelled) return;
            await save({
              topic_id: topicId,
              language: lang.code,
              sentences: lines,
              human_edited: lines.map(() => false),
              source_fingerprint: fingerprint,
              source_sentence_count: source.length,
              status: 'draft',
              provider: 'browser',
            });
          } finally {
            translator.destroy?.();
          }
        } catch {
          // Recorded, retryable, and completely separate from the topic save.
          if (previous) {
            try {
              await save({ ...previous, status: 'failed' });
            } catch { /* tier-2 bookkeeping: never surfaced as a save failure */ }
          }
        }
      }
      if (!cancelled) setStatus('');
    })();

    return () => { cancelled = true; };
  }, [enabled, topicId, fingerprint, source, find, save, translations]);

  return { status };
}
