/**
 * Storage object keys are NOT display names.
 *
 * The bucket rejects keys containing spaces, em dashes, accents and other
 * non-ASCII characters with a 400 "Invalid key" — which is how an annotated
 * picture called "IPR tooth chart report — annotated" failed to save. Keys go
 * through here; the pretty name is kept separately on the library row.
 */
export function toStorageKeyStem(stem: string, fallback = 'file'): string {
  const cleaned = (stem || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // strip combining accents
    .replace(/[^\w.-]+/g, '-')       // spaces, dashes, punctuation, emoji
    .replace(/-{2,}/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 80)
    .replace(/[-.]+$/, '');
  return cleaned || fallback;
}

/** Same rules, applied to a whole filename so the extension survives. */
export function toStorageKeyFilename(name: string, fallback = 'file'): string {
  const match = /^(.*?)(\.[A-Za-z0-9]{1,8})?$/.exec(name || '');
  const stem = match?.[1] ?? name ?? '';
  const ext = (match?.[2] ?? '').toLowerCase();
  return `${toStorageKeyStem(stem, fallback)}${ext.replace(/[^\w.]/g, '')}`;
}
