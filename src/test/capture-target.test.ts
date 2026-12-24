import { describe, expect, it, beforeEach } from 'vitest';
import { activeCaptureTarget } from '@/lib/drawing/exportDrawing';

/**
 * Pins the single failure mode that produces a backdrop-only capture: the
 * exporter must resolve [data-drawing-capture-target="active"] when present,
 * and only fall back to [data-drawing-stage] when no active marker exists.
 */

function el(html: string) {
  document.body.innerHTML = html;
}

/** jsdom gives every element a 0x0 rect; give the ones we care about a size. */
function size(node: Element, w: number, h: number) {
  (node as HTMLElement).getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: w, height: h, right: w, bottom: h, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
}

describe('drawing capture target', () => {
  beforeEach(() => { document.body.innerHTML = ''; });

  it('returns null when there is no active marker (caller falls back to the stage)', () => {
    el('<div data-drawing-stage id="stage"></div>');
    size(document.getElementById('stage')!, 800, 450);
    expect(activeCaptureTarget()).toBeNull();
  });

  it('picks the active marker over the stage', () => {
    el('<div data-drawing-stage id="stage"></div><div data-drawing-capture-target="active" id="lightbox" style="opacity:1"></div>');
    size(document.getElementById('stage')!, 800, 450);
    size(document.getElementById('lightbox')!, 600, 400);
    expect(activeCaptureTarget()?.id).toBe('lightbox');
  });

  it('ignores an active marker that is hidden or too small', () => {
    el('<div data-drawing-capture-target="active" id="tiny" style="opacity:1"></div>');
    size(document.getElementById('tiny')!, 10, 10);
    expect(activeCaptureTarget()).toBeNull();

    el('<div data-drawing-capture-target="active" id="hidden" style="display:none"></div>');
    size(document.getElementById('hidden')!, 600, 400);
    expect(activeCaptureTarget()).toBeNull();
  });

  it('prefers the last (topmost) valid active marker when several exist', () => {
    el('<div data-drawing-capture-target="active" id="under" style="opacity:1"></div><div data-drawing-capture-target="active" id="over" style="opacity:1"></div>');
    size(document.getElementById('under')!, 600, 400);
    size(document.getElementById('over')!, 500, 300);
    expect(activeCaptureTarget()?.id).toBe('over');
  });
});
