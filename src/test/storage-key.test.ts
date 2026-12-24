import { describe, expect, it } from 'vitest';
import { toStorageKeyStem, toStorageKeyFilename } from '@/lib/storageKey';

const KEY_SAFE = /^[\w.-]+$/;

describe('storage object keys', () => {
  it('accepts the exact name that produced a 400 Invalid key', () => {
    const out = toStorageKeyStem('IPR tooth chart report — annotated');
    expect(out).toMatch(KEY_SAFE);
    expect(out).toBe('IPR-tooth-chart-report-annotated');
  });

  it('never emits a character the bucket rejects', () => {
    const nasty = [
      'photo (1)',
      'niño – ortodoncia',
      'a/b\\c',
      'tab\tand\nnewline',
      '  leading and trailing  ',
      '🦷 smile',
      '..',
      '',
      'x'.repeat(300),
    ];
    for (const n of nasty) {
      const out = toStorageKeyStem(n);
      expect(out, n).toMatch(KEY_SAFE);
      expect(out.length).toBeLessThanOrEqual(80);
      expect(out.startsWith('.')).toBe(false);
      expect(out.endsWith('.')).toBe(false);
    }
  });

  it('falls back rather than producing an empty key', () => {
    expect(toStorageKeyStem('///')).toBe('file');
    expect(toStorageKeyStem('', 'drawing')).toBe('drawing');
  });

  it('keeps the extension when a whole filename is sanitised', () => {
    expect(toStorageKeyFilename('IPR chart — final.PNG')).toBe('IPR-chart-final.png');
    expect(toStorageKeyFilename('no extension here')).toBe('no-extension-here');
  });
});
