/**
 * Podcast narration translation helpers.
 *
 * IMPORTANT — index safety.
 * `sentence_media_links` stores a positional `sentence_index` derived from
 * `parseSentences`. A translation is therefore stored as an ARRAY whose length
 * and order must match the English sentence array exactly. Nothing here is
 * allowed to merge, split, reorder or drop a line. The automatic path makes one
 * translate() call per English sentence, so the mapping holds by construction.
 */

export interface LanguageOption {
  /** BCP-47 tag used for voice selection. */
  code: string;
  /** Base language used for translation requests. */
  base: string;
  label: string;
}

/**
 * Narration languages. English is the authored source (two accents, no
 * translation); the target set is exactly French, Russian and Hindi.
 */
export const NARRATION_LANGUAGES: LanguageOption[] = [
  { code: 'en-US', base: 'en', label: 'English (US)' },
  { code: 'en-GB', base: 'en', label: 'English (UK)' },
  { code: 'fr-FR', base: 'fr', label: 'French' },
  { code: 'ru-RU', base: 'ru', label: 'Russian' },
  { code: 'hi-IN', base: 'hi', label: 'Hindi' },
];

/** The three target languages, in author-facing order. */
export const TARGET_LANGUAGES = NARRATION_LANGUAGES.filter((l) => l.base !== 'en');

export function languageLabel(code: string): string {
  return NARRATION_LANGUAGES.find((l) => l.code === code)?.label ?? code;
}

export function languageBase(code: string): string {
  return (NARRATION_LANGUAGES.find((l) => l.code === code)?.base ?? code.split('-')[0]).toLowerCase();
}

/** English is the authored language — it is never "translated". */
export function isSourceLanguage(code: string): boolean {
  return languageBase(code) === 'en';
}

/**
 * Stable fingerprint of the English sentence array. Any edit to the script
 * (content or sentence count) changes it, which is how stale translations are
 * detected. Deliberately cheap and synchronous — djb2 over the joined array.
 */
export function fingerprintSentences(sentences: string[]): string {
  const joined = sentences.join('\u0000');
  let h = 5381;
  for (let i = 0; i < joined.length; i++) {
    h = ((h << 5) + h + joined.charCodeAt(i)) >>> 0;
  }
  return `${sentences.length}:${h.toString(36)}`;
}

export type TranslationStatus = 'ready' | 'draft' | 'stale' | 'failed' | 'none';

export interface TopicTranslation {
  id?: string;
  topic_id: string;
  language: string;
  sentences: string[];
  human_edited: boolean[];
  source_fingerprint: string;
  source_sentence_count: number;
  status: 'draft' | 'ready' | 'failed';
  provider?: string | null;
}

/** Derived state for one topic/language pair, given the live English script. */
export function translationState(
  row: TopicTranslation | undefined,
  sourceFingerprint: string,
  sourceCount: number,
): TranslationStatus {
  if (!row) return 'none';
  if (row.source_fingerprint !== sourceFingerprint || row.sentences.length !== sourceCount) {
    // A failed attempt against an older script is still simply "failed" —
    // it needs a retry either way.
    return row.status === 'failed' ? 'failed' : 'stale';
  }
  if (row.status === 'failed') return 'failed';
  if (row.status !== 'ready') return 'draft';
  if (row.sentences.some((s) => !s || !s.trim())) return 'draft';
  return 'ready';
}

/** A translation is playable only when it is complete and matches the script. */
export function isPlayable(
  row: TopicTranslation | undefined,
  sourceFingerprint: string,
  sourceCount: number,
): boolean {
  return translationState(row, sourceFingerprint, sourceCount) === 'ready';
}

/**
 * A translation counts as human-reviewed ONLY when every single line has been
 * edited or confirmed by a person. Editing one line of thirty does not clear
 * the machine-translation label.
 */
export function isHumanReviewed(row: TopicTranslation | undefined): boolean {
  if (!row || row.sentences.length === 0) return false;
  return row.sentences.every((_, i) => !!row.human_edited[i]);
}

/**
 * Align an existing translation to a new English sentence array without losing
 * human work: same-position lines are kept, extra lines are dropped, missing
 * lines become empty strings needing attention.
 */
export function realign(
  row: TopicTranslation | undefined,
  sourceCount: number,
): { sentences: string[]; human_edited: boolean[] } {
  const sentences: string[] = [];
  const human: boolean[] = [];
  for (let i = 0; i < sourceCount; i++) {
    sentences.push(row?.sentences[i] ?? '');
    human.push(!!row?.human_edited[i]);
  }
  return { sentences, human_edited: human };
}

// --- On-device browser translator (Chrome/Edge 138+). Free, author-side only --

/**
 * Mirrors the Translator API availability states.
 * `unsupported` = this browser has no Translator API at all.
 */
export type TranslatorAvailability =
  | 'unsupported'
  | 'unavailable'
  | 'downloadable'
  | 'downloading'
  | 'available';

interface TranslatorLike {
  translate(text: string): Promise<string>;
  destroy?(): void;
}

/** True when this browser exposes the built-in Translator API. */
export function hasBrowserTranslator(): boolean {
  return typeof window !== 'undefined' && 'Translator' in window;
}

function api(): any | null {
  return hasBrowserTranslator() ? (window as any).Translator : null;
}

/**
 * Real availability for en -> target on THIS device. Never guesses and never
 * substitutes another language: an unsupported pair is reported as such.
 */
export async function translatorAvailability(targetBase: string): Promise<TranslatorAvailability> {
  const Api = api();
  if (!Api) return 'unsupported';
  try {
    const state = await Api.availability({ sourceLanguage: 'en', targetLanguage: targetBase });
    if (state === 'available' || state === 'downloadable' || state === 'downloading' || state === 'unavailable') {
      return state;
    }
    // Older shapes returned 'readily' / 'after-download' / 'no'.
    if (state === 'readily') return 'available';
    if (state === 'after-download') return 'downloadable';
    return 'unavailable';
  } catch {
    return 'unsupported';
  }
}

/**
 * Create a translator, reporting language-pack download progress.
 * A download only ever starts from an explicit author action that calls this.
 */
export async function createTranslator(
  targetBase: string,
  onDownload?: (pct: number) => void,
): Promise<TranslatorLike> {
  const Api = api();
  if (!Api) throw new Error('This browser cannot translate on-device. Use Chrome or Edge 138 or newer.');
  return (await Api.create({
    sourceLanguage: 'en',
    targetLanguage: targetBase,
    monitor(m: any) {
      m?.addEventListener?.('downloadprogress', (e: any) => {
        const loaded = typeof e?.loaded === 'number' ? e.loaded : 0;
        // Chrome reports 0..1; guard against a 0..100 shape too.
        onDownload?.(Math.round(loaded > 1 ? loaded : loaded * 100));
      });
    },
  })) as TranslatorLike;
}

export interface TranslateOptions {
  onProgress?: (done: number, total: number) => void;
  onDownload?: (pct: number) => void;
  /** Cancels between sentences. */
  signal?: AbortSignal;
  /** Reuse an already-created translator (backfill runs many topics). */
  translator?: TranslatorLike;
}

/**
 * Translate a sentence array with the browser's own engine: ONE call per
 * sentence, in order. The returned array is always the same length as the
 * input, which is what keeps `sentence_index` valid.
 */
export async function browserTranslate(
  sentences: string[],
  targetBase: string,
  opts: TranslateOptions = {},
): Promise<string[]> {
  const translator = opts.translator ?? (await createTranslator(targetBase, opts.onDownload));
  const out: string[] = [];
  try {
    for (let i = 0; i < sentences.length; i++) {
      if (opts.signal?.aborted) throw new Error('Translation cancelled.');
      out.push((await translator.translate(sentences[i])) || '');
      opts.onProgress?.(i + 1, sentences.length);
    }
  } finally {
    if (!opts.translator) translator.destroy?.();
  }
  if (out.length !== sentences.length) {
    throw new Error('Translation produced a different number of lines — nothing was saved.');
  }
  return out;
}
