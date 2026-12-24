import { describe, it, expect } from 'vitest';
import { pressureScale } from '@/lib/drawing/strokes';

describe('stylus pressure', () => {
  it('no pressure keeps the normal width', () => {
    expect(pressureScale(undefined)).toBe(1);
    expect(pressureScale(0)).toBe(1);
  });
  it('light press is thinner, firm press is thicker', () => {
    expect(pressureScale(0.1)).toBeLessThan(1);
    expect(pressureScale(1)).toBeGreaterThan(1);
  });
});
