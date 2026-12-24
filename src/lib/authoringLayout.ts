/**
 * Shared authoring geometry.
 *
 * The course editor writes topic HTML inside a fixed-width content column.
 * Images resized by dragging are stored with pixel widths relative to that
 * column, so every presentation surface must render non-stage topic HTML at
 * the SAME authoring width and then uniformly scale it to the available
 * space — otherwise a 400px-wide image looks half-size on a wide slide.
 *
 * The width is a course-level choice ("slide format"). Free-placement
 * (`.inkd-stage`) content is percentage-based and ignores all of this.
 */

export type SlideFormat = 'comfortable' | 'balanced' | 'dense';

export interface SlideFormatDef {
  id: SlideFormat;
  label: string;
  width: number;
  hint: string;
}

export const SLIDE_FORMATS: SlideFormatDef[] = [
  { id: 'comfortable', label: 'Comfortable', width: 736, hint: 'Big and airy — readable from the back of a room.' },
  { id: 'balanced', label: 'Balanced', width: 960, hint: 'A picture sits beside a paragraph without cramping.' },
  { id: 'dense', label: 'Dense', width: 1200, hint: 'Two columns of text — more per slide.' },
];

/** Legacy default (Comfortable). Kept so untouched call sites behave as before. */
export const AUTHORING_CONTENT_WIDTH = 736;

export function isSlideFormat(value: unknown): value is SlideFormat {
  return value === 'comfortable' || value === 'balanced' || value === 'dense';
}

/** Resolve any stored value (possibly null/legacy) to a usable format id. */
export function resolveSlideFormat(value: unknown): SlideFormat {
  return isSlideFormat(value) ? value : 'comfortable';
}

/** Authoring column width in px for a course's slide format. */
export function slideFormatWidth(value: unknown): number {
  const id = resolveSlideFormat(value);
  return SLIDE_FORMATS.find((f) => f.id === id)!.width;
}

/** Scale factor mapping the authoring column onto `availableWidth` px. */
export function authoringScale(availableWidth: number, authoredWidth: number = AUTHORING_CONTENT_WIDTH): number {
  if (!Number.isFinite(availableWidth) || availableWidth <= 0) return 1;
  if (!Number.isFinite(authoredWidth) || authoredWidth <= 0) return 1;
  return availableWidth / authoredWidth;
}

/**
 * Collect image sources from a rendered slide container, in document order.
 * Used by the click-to-enlarge lightbox on every presentation surface.
 */
export function collectSlideImages(root: HTMLElement | null): { url: string; name: string }[] {
  if (!root) return [];
  return Array.from(root.querySelectorAll('img'))
    .map((img) => ({ url: img.getAttribute('src') || '', name: img.getAttribute('alt') || 'Image' }))
    .filter((i) => !!i.url);
}

/**
 * Presentational-only transform: wrap every `<img>` in sanitized slide HTML
 * with `<span class="inkd-zoomable">` so CSS can draw a magnifier badge.
 * It tells touch users the image can be tapped to enlarge — desktops also get
 * the hover zoom cursor. Never applied to stored content.
 */
export function markZoomableImages(html: string): string {
  if (!html || !html.includes('<img')) return html || '';
  if (typeof DOMParser === 'undefined') return html;
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    doc.querySelectorAll('img').forEach((img) => {
      const parent = img.parentElement;
      if (parent?.classList.contains('inkd-zoomable')) return;
      const wrap = doc.createElement('span');
      wrap.className = 'inkd-zoomable';
      img.replaceWith(wrap);
      wrap.appendChild(img);
    });
    return doc.body.innerHTML;
  } catch {
    return html;
  }
}

/** Device preview presets used by the topic editor's Laptop/Tablet/Phone toggle. */
export type PreviewDevice = 'laptop' | 'tablet' | 'phone-landscape' | 'phone';

export const PREVIEW_DEVICES: { id: PreviewDevice; label: string; width: number; ratio: number }[] = [
  { id: 'laptop', label: 'Laptop', width: 1280, ratio: 16 / 9 },
  { id: 'tablet', label: 'Tablet', width: 900, ratio: 4 / 3 },
  { id: 'phone-landscape', label: 'Phone (sideways)', width: 780, ratio: 20 / 9 },
  { id: 'phone', label: 'Phone', width: 420, ratio: 9 / 20 },
];

/** Aspect ratio every playback surface renders a slide at. */
export const SLIDE_RATIO = 16 / 9;

/** A click on an image badge targets its wrapper, not the image itself. */
export function slideImageFromTarget(target: EventTarget | null): HTMLImageElement | null {
  if (!(target instanceof Element)) return null;
  return target instanceof HTMLImageElement ? target : target.closest('.inkd-zoomable')?.querySelector('img') ?? null;
}
