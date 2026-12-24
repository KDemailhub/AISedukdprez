import { describe, expect, it } from 'vitest';
import { remapStrokes, type Stroke } from '@/lib/drawing/strokes';

const stroke = (points: Array<{ x: number; y: number }>): Stroke => ({
  tool: 'pen', color: '#fff', size: 6, points,
});

describe('stroke anchoring', () => {
  it('keeps a point on the same part of the slide when the slide is scaled', () => {
    const from = { left: 100, top: 50, width: 800, height: 450 };
    const to = { left: 0, top: 0, width: 400, height: 225 };
    const [s] = remapStrokes([stroke([{ x: 500, y: 275 }])], from, to);
    // Centre of the slide stays the centre of the slide.
    expect(s.points[0]).toEqual({ x: 200, y: 112.5 });
    expect(s.size).toBeCloseTo(3);
  });

  it('is a no-op when the slide did not move', () => {
    const rect = { left: 10, top: 10, width: 100, height: 100 };
    const input = [stroke([{ x: 20, y: 20 }])];
    expect(remapStrokes(input, rect, rect)).toBe(input);
  });
});
