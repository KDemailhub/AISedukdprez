import type { StageItem } from '@/components/editor/StagePlacementLayer';

export const EMPTY_STAGE_HTML = '<div class="inkd-stage"></div>';
export const STAGE_LAYOUTS = [
  { id: 'title-image', label: 'Title & image' },
  { id: 'side-by-side', label: 'Text & image' },
  { id: 'comparison', label: 'Clinical comparison' },
  { id: 'columns', label: 'Three columns' },
  { id: 'full-image', label: 'Image & callout' },
  { id: 'blank', label: 'Blank canvas' },
] as const;
export type StageLayout = typeof STAGE_LAYOUTS[number]['id'];
type Box = Pick<StageItem, 'x' | 'y' | 'w' | 'h'>;
const clamp = (v: number, max: number) => Math.max(0, Math.min(max, v));

/** Arrange, never replace or remove, existing content. Blank keeps it untouched. */
export function applyStageLayout(items: StageItem[], layout: StageLayout): StageItem[] {
  if (layout === 'blank') return items;
  if (!items.length) {
    const starter = (id: string, html: string, box: Box, z: number): StageItem => ({ id, type: 'text', html, ...box, z });
    if (layout === 'columns') return ['First point', 'Second point', 'Third point'].map((title, index) =>
      starter(`layout-${index}`, `<h3>${title}</h3><p>Add your content here.</p>`, { x: 6 + index * 30, y: 6, w: 28, h: 88 }, index + 1));
    if (layout === 'comparison') return ['Before', 'After'].map((title, index) =>
      starter(`layout-${index}`, `<h3>${title}</h3>`, { x: 6 + index * 45, y: 6, w: 43, h: 24 }, index + 1));
    const box = layout === 'title-image' ? { x: 6, y: 6, w: 88, h: 24 }
      : layout === 'full-image' ? { x: 6, y: 68, w: 88, h: 26 }
      : { x: 6, y: 6, w: 42, h: 88 };
    return [starter('layout-title', '<h2>Slide title</h2><p>Add your content here.</p>', box, 1)];
  }
  const source = items;
  const texts = source.filter(i => i.type === 'text');
  const images = source.filter(i => i.type === 'image');
  const grid = (index: number, count: number, area: Box, columns: number): Box => {
    const cols = Math.min(columns, Math.max(1, count));
    const rows = Math.ceil(count / cols);
    const w = (area.w - (cols - 1) * 2) / cols;
    const h = (area.h - (rows - 1) * 2) / rows;
    return { x: area.x + (index % cols) * (w + 2), y: area.y + Math.floor(index / cols) * (h + 2), w, h };
  };
  // No text means no reserved title/callout space. Keep all pictures within
  // the landscape slide; object-fit:contain preserves their natural shape.
  if (!texts.length) {
    const columns = layout === 'columns' ? 3 : Math.min(2, images.length);
    return source.map((item, index) => ({
      ...item, ...grid(index, images.length, { x: 6, y: 6, w: 88, h: 88 }, columns),
    }));
  }
  return source.map(item => {
    const index = (item.type === 'image' ? images : texts).indexOf(item);
    const count = item.type === 'image' ? images.length : texts.length;
    let area: Box = { x: 6, y: 6, w: 88, h: 88 };
    let columns = layout === 'columns' ? 3 : 1;
    if (layout === 'columns') return { ...item, ...grid(source.indexOf(item), source.length, area, 3) };
    if (layout === 'title-image' || layout === 'comparison') area = item.type === 'text'
        ? { x: 6, y: 6, w: 88, h: 24 } : { x: 6, y: 34, w: 88, h: 60 };
    else if (layout === 'full-image') area = item.type === 'text'
        ? { x: 6, y: 68, w: 88, h: 26 } : { x: 6, y: 6, w: 88, h: 58 };
    else area = item.type === 'text'
        ? { x: 6, y: 6, w: 42, h: 88 } : { x: 52, y: 6, w: 42, h: 88 };
    if (layout === 'comparison') columns = 2;
    return { ...item, ...grid(index, count, area, columns) };
  });
}

/** Snap edges and centres to the slide and sibling boxes before the 0.5% grid. */
export function snapStageMove(item: StageItem, x: number, y: number, siblings: StageItem[], enabled: boolean) {
  const axis = (value: number, size: number, targets: number[]) => {
    const bounded = clamp(value, Math.max(0, 100 - size));
    if (!enabled) return { value: bounded, guide: null as number | null };
    let best = 0.8;
    let result = Math.round(bounded * 2) / 2;
    let guide: number | null = null;
    for (const target of targets) for (const offset of [0, size / 2, size]) {
      const next = target - offset;
      const distance = Math.abs(next - bounded);
      if (next >= 0 && next <= 100 - size && distance < best) {
        best = distance; result = next; guide = target;
      }
    }
    return { value: clamp(result, Math.max(0, 100 - size)), guide };
  };
  const others = siblings.filter(i => i.id !== item.id);
  const horizontal = axis(x, item.w, [0, 50, 100, ...others.flatMap(i => [i.x, i.x + i.w / 2, i.x + i.w])]);
  const vertical = axis(y, item.h, [0, 50, 100, ...others.flatMap(i => [i.y, i.y + i.h / 2, i.y + i.h])]);
  return { x: horizontal.value, y: vertical.value, v: horizontal.guide, h: vertical.guide };
}