import { describe, expect, it } from 'vitest';
import { isStageHtml, parseStage, serializeStage } from '@/components/editor/StagePlacementLayer';

/**
 * Switching a topic between flowing text and free placement must never lose
 * or clip content. The old parser stuffed the entire slide into one 60x40
 * box, so anything past that rectangle disappeared off the stage.
 */
const FLOWING = `<h2>Interproximal reduction</h2>` +
  `<p>One line in a treatment plan is an instruction to remove enamel.</p>` +
  `<p><img src="https://cdn.example/ipr.png" alt="chart" /></p>` +
  `<p>Measure twice.</p>`;

describe('flowing text <-> free placement', () => {
  it('keeps every word and picture when switching to free placement', () => {
    const items = parseStage(FLOWING);
    const text = items.filter((i) => i.type === 'text');
    const images = items.filter((i) => i.type === 'image');
    expect(images.map((i) => i.html)).toEqual(['https://cdn.example/ipr.png']);
    const joined = text.map((t) => t.html).join('');
    expect(joined).toContain('Interproximal reduction');
    expect(joined).toContain('Measure twice.');
  });

  it('gives the text block the full stage height so nothing is clipped', () => {
    const [first] = parseStage('<p>Only some words</p>');
    expect(first.h).toBeGreaterThanOrEqual(80);
    expect(first.w).toBeGreaterThanOrEqual(80);
    expect(first.y + first.h).toBeLessThanOrEqual(100);
  });

  it('keeps items inside the stage bounds', () => {
    const many = `<p>Words</p>` + Array.from({ length: 6 }, (_, i) =>
      `<p><img src="https://cdn.example/${i}.png" /></p>`).join('');
    parseStage(many).forEach((i) => {
      expect(i.x).toBeGreaterThanOrEqual(0);
      expect(i.y).toBeGreaterThanOrEqual(0);
      expect(i.y).toBeLessThanOrEqual(100);
    });
  });

  it('round-trips free placement without drift', () => {
    const html = serializeStage(parseStage(FLOWING));
    expect(isStageHtml(html)).toBe(true);
    const again = serializeStage(parseStage(html));
    expect(again).toBe(html);
  });
});

describe('free-layout text size', () => {
  it('round-trips a text size and leaves pictures untouched', async () => {
    const { parseStage, serializeStage } = await import('@/components/editor/StagePlacementLayer');
    const html = serializeStage([
      { id: 'a', type: 'text', html: '<p>Hi</p>', x: 5, y: 5, w: 40, h: 20, z: 1, fs: 1.4 },
      { id: 'b', type: 'image', html: 'pic.png', alt: '', x: 50, y: 5, w: 30, h: 30, z: 2, fs: 1.4 },
    ]);
    expect(html).toContain('font-size:1.40em');
    expect(html.match(/font-size:1\.40em/g)).toHaveLength(1);
    const items = parseStage(html);
    expect(items[0].fs).toBeCloseTo(1.4);
    expect(items[1].fs).toBeUndefined();
  });
});
