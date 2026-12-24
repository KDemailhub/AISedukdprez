/**
 * Canonical podcast sentence splitting.
 *
 * IMPORTANT — behaviour freeze.
 * `parseSentences` is a byte-identical move of the splitter that used to live
 * inside `useTTS`. Existing `sentence_media_links` rows store a *positional*
 * `sentence_index` produced by exactly this logic, so ANY change to the output
 * (entity decoding, different punctuation set, abbreviation handling, …)
 * silently re-indexes every stored link. Do not "improve" it here. Improvements
 * must be proposed separately, measured against the live links, and applied as
 * an explicit editorial migration.
 */
/**
 * Locale-specific sentence terminators. `default` is the frozen English rule and
 * MUST NOT change. Additional locales exist so that pasted translations can be
 * split by the SAME function rather than a second implementation; they never
 * affect English output.
 */
const TERMINATORS: Record<string, RegExp> = {
  // Frozen: exactly the original expression.
  default: /(?<=[.!?])\s+/,
  // Hindi adds the danda (।) and double danda (॥) to the English set.
  hi: /(?<=[.!?।॥])\s+/,
};

export function parseSentences(text: string, locale = 'default'): string[] {
  // Remove HTML tags
  const plainText = text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

  // Split on sentence-ending punctuation
  const sentences = plainText
    .split(TERMINATORS[locale] ?? TERMINATORS.default)
    .map(s => s.trim())
    .filter(s => s.length > 0);

  return sentences;
}

/** Comparison-only normalisation. Never stored, never used for splitting. */
export function normalizeForCompare(s: string): string {
  return s
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/[.!?,;:'"“”‘’)\]]+$/g, '');
}

export type DriftState = 'ok' | 'moved' | 'changed' | 'orphaned';

export interface LinkDrift {
  /** Index the link is stored against. */
  index: number;
  state: DriftState;
  /** Snapshot text stored on the row. */
  storedText: string;
  /** Sentence currently occupying `index`, if any. */
  currentText: string | null;
  /**
   * For `moved`: the single best candidate index (occurrence nearest the
   * stored index). Null when there is no exact match anywhere.
   */
  suggestedIndex: number | null;
  /** All exact-match candidate indices, nearest-first. More than one = ambiguous. */
  candidateIndices: number[];
  /** True when the same text occurs more than once in the script. */
  ambiguous: boolean;
}

/**
 * Pure, in-memory drift classification. No queries, no writes, no repair.
 * O(sentences + links): one Map of normalised sentence -> indices.
 */
export function classifyDrift(
  sentences: string[],
  links: { sentence_index: number; sentence_text: string }[],
): LinkDrift[] {
  const byText = new Map<string, number[]>();
  sentences.forEach((s, i) => {
    const key = normalizeForCompare(s);
    const list = byText.get(key);
    if (list) list.push(i); else byText.set(key, [i]);
  });

  return links.map((link) => {
    const index = link.sentence_index;
    const storedText = link.sentence_text ?? '';
    const current = index >= 0 && index < sentences.length ? sentences[index] : null;
    const storedKey = normalizeForCompare(storedText);

    if (current !== null && normalizeForCompare(current) === storedKey) {
      return { index, state: 'ok' as const, storedText, currentText: current, suggestedIndex: null, candidateIndices: [], ambiguous: false };
    }

    // Candidates: exact (normalised) matches elsewhere, ordered by distance from
    // the stored index so a repeated line like "Step one." prefers the nearest
    // occurrence instead of the first one in the script.
    const candidates = [...(byText.get(storedKey) ?? [])].sort(
      (a, b) => Math.abs(a - index) - Math.abs(b - index) || a - b,
    );

    if (current === null) {
      return {
        index,
        state: 'orphaned' as const,
        storedText,
        currentText: null,
        suggestedIndex: candidates[0] ?? null,
        candidateIndices: candidates,
        ambiguous: candidates.length > 1,
      };
    }

    if (candidates.length > 0) {
      return {
        index,
        state: 'moved' as const,
        storedText,
        currentText: current,
        suggestedIndex: candidates[0],
        candidateIndices: candidates,
        ambiguous: candidates.length > 1,
      };
    }

    return { index, state: 'changed' as const, storedText, currentText: current, suggestedIndex: null, candidateIndices: [], ambiguous: false };
  });
}
