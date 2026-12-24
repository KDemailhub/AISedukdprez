import { describe, expect, it } from 'vitest';
import { applyStageLayout, EMPTY_STAGE_HTML, snapStageMove, STAGE_LAYOUTS } from '@/lib/stageAuthoring';
import { isStageHtml, parseStage, serializeStage, type StageItem } from '@/components/editor/StagePlacementLayer';

const text: StageItem = { id: 'text', type: 'text', html: '<p>Keep these clinical instructions.</p>', x: 10, y: 10, w: 30, h: 20, z: 1, fs: 1.4 };
const image: StageItem = { id: 'image', type: 'image', html: 'media/chart.png', alt: 'Clinical chart', x: 60, y: 40, w: 20, h: 30, z: 2 };

describe('slide authoring', () => {
  it('starts new slides in an empty free-placement stage', () => {
    expect(isStageHtml(EMPTY_STAGE_HTML)).toBe(true);
    expect(parseStage(EMPTY_STAGE_HTML)).toEqual([]);
  });
  for (const layout of STAGE_LAYOUTS) it(`${layout.label} preserves every item and its content`, () => {
    const items = [text, image, { ...text, id: 'text2' }, { ...image, id: 'image2' }];
    const result = applyStageLayout(items, layout.id);
    expect(result).toHaveLength(items.length);
    result.forEach((item, index) => {
      expect(item.html).toBe(items[index].html);
      expect(item.id).toBe(items[index].id);
      expect(item.fs).toBe(items[index].fs);
      expect(item.x + item.w).toBeLessThanOrEqual(100);
      expect(item.y + item.h).toBeLessThanOrEqual(100);
    });
    expect(serializeStage(parseStage(serializeStage(result)))).toBe(serializeStage(result));
  });
  it('snaps the item centre to slide centre', () => {
    expect(snapStageMove(text, 35.4, 40.4, [], true)).toEqual({ x: 35, y: 40, v: 50, h: 50 });
  });
  for (const layout of STAGE_LAYOUTS.filter(layout => layout.id !== 'blank')) {
    it(`${layout.label} gives two pictures the full slide height without reserving text space`, () => {
      const result = applyStageLayout([image, { ...image, id: 'image2' }], layout.id);
      expect(result.map(item => ({ x: item.x, y: item.y, w: item.w, h: item.h }))).toEqual([
        { x: 6, y: 6, w: 43, h: 88 }, { x: 51, y: 6, w: 43, h: 88 },
      ]);
      expect(result.map(item => item.html)).toEqual([image.html, image.html]);
    });
  }
  it('fills the usable slide with a single picture', () => {
    expect(applyStageLayout([image], 'comparison')[0]).toMatchObject({ x: 6, y: 6, w: 88, h: 88 });
  });
  it('keeps a manually arranged picture-only slide unchanged with Blank canvas', () => {
    const original = [image, { ...image, id: 'image2', x: 2, y: 12 }];
    expect(applyStageLayout(original, 'blank')).toBe(original);
  });
  it('creates three distinct starter columns', () => {
    const items = applyStageLayout([], 'columns');
    expect(items).toHaveLength(3);
    expect(items.map(item => item.x)).toEqual([6, 36, 66]);
  });
  it('reserves the image area in each picture layout before an image is added', () => {
    expect(applyStageLayout([], 'title-image')[0]).toMatchObject({ x: 6, y: 6, w: 88, h: 24 });
    expect(applyStageLayout([], 'side-by-side')[0]).toMatchObject({ x: 6, y: 6, w: 42, h: 88 });
    expect(applyStageLayout([], 'full-image')[0]).toMatchObject({ x: 6, y: 68, w: 88, h: 26 });
    expect(applyStageLayout([], 'comparison')).toHaveLength(2);
  });
  it('places newly added images in the selected layout without dropping the starter text', () => {
    const starter = applyStageLayout([], 'side-by-side');
    const result = applyStageLayout([...starter, image], 'side-by-side');
    expect(result[0].html).toBe(starter[0].html);
    expect(result[1]).toMatchObject({ x: 52, y: 6, w: 42, h: 88, html: image.html });
  });
  it('snaps to another item edge', () => {
    expect(snapStageMove(text, 59.6, 10, [text, image], true).x).toBe(60);
  });
  it('uses half-percent grid away from alignment targets', () => {
    const result = snapStageMove(text, 12.26, 13.24, [], true);
    expect([result.x, result.y]).toEqual([12.5, 13]);
  });
  it('allows unsnapped placement and clamps to the slide', () => {
    expect(snapStageMove(text, 35.4, 40.4, [], false)).toEqual({ x: 35.4, y: 40.4, v: null, h: null });
    expect(snapStageMove(text, 99, -3, [], false)).toEqual({ x: 70, y: 0, v: null, h: null });
  });
});