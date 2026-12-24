/**
 * The single authority on "what am I drawing on?".
 *
 * This module exists because the same defect class regressed four times: the
 * drawing overlay and the exporter each had their own copy of the target
 * selection rules, and both quietly fell back to `document.body` when no
 * marker was found. A wrong element silently produced a wrong crop, a black
 * preview, or an ink-only file. Nothing ever said "capture unavailable".
 *
 * Rules, in one place:
 *   1. An enlarged foreground wins: [data-drawing-capture-target="active"].
 *   2. Otherwise the slide stage: [data-drawing-stage] or
 *      [data-drawing-capture-target="stage"].
 *   3. Otherwise NOTHING. There is no document.body fallback. A missing
 *      surface is reported, never guessed.
 *
 * Every drawable host must therefore mark its stage. The surface matrix test
 * (src/test/drawing-surfaces.test.tsx) fails the build if one stops doing so.
 */

export const ACTIVE_SELECTOR = '[data-drawing-capture-target="active"]';
export const STAGE_SELECTOR = '[data-drawing-stage], [data-drawing-capture-target="stage"]';

/** Smallest rectangle we are willing to call a drawing surface. */
export const MIN_ACTIVE_SIZE = 24;
export const MIN_STAGE_SIZE = 80;

export type SurfaceKind = 'active' | 'stage';

export interface CaptureSurface {
  element: HTMLElement;
  kind: SurfaceKind;
  /** Viewport (CSS pixel) rectangle of the surface. */
  rect: { left: number; top: number; width: number; height: number };
}

/** Why no surface could be resolved — surfaced to the user, never swallowed. */
export type SurfaceFailure = 'no-target' | 'too-small' | 'hidden';

export interface SurfaceResolution {
  surface: CaptureSurface | null;
  reason: SurfaceFailure | null;
}

function isPaintable(el: HTMLElement): boolean {
  const style = getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  return Number(style.opacity || '1') > 0.1;
}

function rectOf(el: HTMLElement) {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

/**
 * Candidate list. For an enlarged foreground the last valid element in DOM
 * order is the topmost one; for the base stage the largest valid element wins,
 * because stage markers nest (a podcast media frame inside the slide stage)
 * and the whole slide is what the audience sees.
 */
function pick(
  selector: string,
  min: number,
  strategy: 'topmost' | 'largest',
): { el: HTMLElement | null; reason: SurfaceFailure | null } {
  const nodes = Array.from(document.querySelectorAll<HTMLElement>(selector));
  if (!nodes.length) return { el: null, reason: 'no-target' };
  let reason: SurfaceFailure = 'no-target';
  let best: { el: HTMLElement; area: number } | null = null;
  for (let i = nodes.length - 1; i >= 0; i -= 1) {
    const el = nodes[i];
    if (!isPaintable(el)) { reason = 'hidden'; continue; }
    const r = rectOf(el);
    if (r.width <= min || r.height <= min) { reason = 'too-small'; continue; }
    if (strategy === 'topmost') return { el, reason: null };
    const area = r.width * r.height;
    if (!best || area > best.area) best = { el, area };
  }
  return best ? { el: best.el, reason: null } : { el: null, reason };
}


/**
 * The enlarged foreground, when one is open and actually visible.
 * Kept as a named export because it is the historically fragile decision.
 */
export function activeCaptureTarget(): HTMLElement | null {
  return pick(ACTIVE_SELECTOR, MIN_ACTIVE_SIZE, 'topmost').el;
}

/** The base slide stage of the current presentation surface. */
export function stageCaptureTarget(): HTMLElement | null {
  return pick(STAGE_SELECTOR, MIN_STAGE_SIZE, 'largest').el;
}

/**
 * Resolve the one element that drawing and export must both use.
 * Never returns document.body; a missing surface is an explicit failure.
 */
export function resolveCaptureSurface(): SurfaceResolution {
  const active = pick(ACTIVE_SELECTOR, MIN_ACTIVE_SIZE, 'topmost');
  if (active.el) return { surface: { element: active.el, kind: 'active', rect: rectOf(active.el) }, reason: null };

  const stage = pick(STAGE_SELECTOR, MIN_STAGE_SIZE, 'largest');
  if (stage.el) return { surface: { element: stage.el, kind: 'stage', rect: rectOf(stage.el) }, reason: null };

  // Prefer the more informative of the two failures.
  const reason: SurfaceFailure = stage.reason && stage.reason !== 'no-target'
    ? stage.reason
    : active.reason && active.reason !== 'no-target'
      ? active.reason
      : 'no-target';
  return { surface: null, reason };
}

/** Plain-language explanation for the save dialog. */
export function surfaceFailureMessage(reason: SurfaceFailure): string {
  switch (reason) {
    case 'too-small':
      return 'The slide area is too small to photograph — only your marks will be saved.';
    case 'hidden':
      return 'The slide is hidden right now, so it cannot be photographed — only your marks will be saved.';
    default:
      return 'This view has no slide area to photograph — only your marks will be saved.';
  }
}

/**
 * A crop must overlap the surface, otherwise the capture would be an empty or
 * black rectangle. Used before rasterising anything.
 */
export function cropIntersectsSurface(
  crop: { left: number; top: number; width: number; height: number },
  rect: { left: number; top: number; width: number; height: number },
): boolean {
  if (crop.width < 2 || crop.height < 2) return false;
  const ox = Math.min(crop.left + crop.width, rect.left + rect.width) - Math.max(crop.left, rect.left);
  const oy = Math.min(crop.top + crop.height, rect.top + rect.height) - Math.max(crop.top, rect.top);
  return ox > 1 && oy > 1;
}
