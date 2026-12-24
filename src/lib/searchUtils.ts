// Search mode types
export type SearchMode = 'flexible' | 'partial' | 'exact';

export interface SearchOptions {
  mode: SearchMode;
  fields: string[]; // Values to search against
}

/** Shared, case-insensitive matching. Fields stay separate for exact phrases. */
export function matchesSearch(query: string, { mode, fields }: SearchOptions): boolean {
  const normalize = (value: string) => value.normalize('NFKC').toLowerCase().trim().replace(/\s+/gu, ' ');
  const q = normalize(query);
  if (!q) return true;
  const values = fields.filter(Boolean).map(normalize);
  if (mode === 'exact') {
    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const phrase = new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, 'u');
    return values.some(value => phrase.test(value));
  }
  const words = values.flatMap(value => value.match(/[\p{L}\p{N}]+/gu) || []);
  const queryWords = q.match(/[\p{L}\p{N}]+/gu) || [];
  if (!queryWords.length) return values.some(value => value.includes(q));
  return queryWords.every(term => words.some(word => {
    if (mode === 'partial') return word.includes(term);
    // Short terms must be a real word/prefix, not a fuzzy letter coincidence.
    if (word.startsWith(term)) return true;
    const limit = term.length >= 8 ? 2 : term.length >= 4 ? 1 : 0;
    return limit > 0 && Math.abs(word.length - term.length) <= limit && editDistance(term, word) <= limit;
  }));
}

function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(row[j - 1] + 1, previous[j] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = row;
  }
  return previous[b.length];
}

/**
 * Get the next search mode in the cycle
 */
export function getNextSearchMode(current: SearchMode): SearchMode {
  const modes: SearchMode[] = ['flexible', 'partial', 'exact'];
  const currentIndex = modes.indexOf(current);
  return modes[(currentIndex + 1) % modes.length];
}

/**
 * Get display label for search mode
 */
export function getSearchModeLabel(mode: SearchMode): string {
  switch (mode) {
    case 'exact':
      return 'Exact';
    case 'partial':
      return 'Partial';
    case 'flexible':
      return 'Flexible';
  }
}

/**
 * Get description for search mode tooltip
 */
export function getSearchModeDescription(mode: SearchMode): string {
  switch (mode) {
    case 'exact':
      return 'Match whole words or an exact phrase';
    case 'partial':
      return 'Match every word fragment (any order)';
    case 'flexible':
      return 'Match word prefixes or small spelling errors';
  }
}
