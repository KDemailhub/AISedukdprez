import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { render, cleanup } from '@testing-library/react';
import {
  resolveCaptureSurface,
  activeCaptureTarget,
  stageCaptureTarget,
  cropIntersectsSurface,
} from '@/lib/drawing/captureSurface';
import { DrawingCanvas } from '@/components/presenter/DrawingCanvas';

/**
 * The drawing/capture defect class (cursor offset, black preview, ink-only
 * export) has regressed four times. These tests are the permanent guard and
 * must run on every test pass, not just the turn that added them.
 *
 * They cover three things a manual proof cannot:
 *   1. Every surface x content-type combination resolves exactly one
 *      non-trivial capture target (and NEVER document.body).
 *   2. Every component that mounts DrawingCanvas also declares a stage marker.
 *   3. The drawing surface has no transformed ancestor, which is what made
 *      strokes land away from the cursor.
 */

/** jsdom has no layout: give the elements we care about a real rectangle. */
function sized(node: Element, left: number, top: number, w: number, h: number) {
  (node as HTMLElement).getBoundingClientRect = () =>
    ({ left, top, width: w, height: h, right: left + w, bottom: top + h, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
}

function layout(html: string, rects: Array<[string, number, number, number, number]>) {
  document.body.innerHTML = html;
  rects.forEach(([id, l, t, w, h]) => {
    const el = document.getElementById(id);
    if (!el) throw new Error(`fixture missing #${id}`);
    sized(el, l, t, w, h);
  });
}

const FLOWING_CONTENT = `
  <p><strong>0.3 mm · stage 7</strong></p>
  <p>One line in a treatment plan is an instruction to remove enamel.</p>
  <span class="img-resize-wrap"><img id="content-img" src="https://cdn.example/ipr.png" alt="chart" /></span>`;

/**
 * Every drawable surface x content type. Adding a new drawable surface without
 * adding it here (and marking it in the DOM) fails this suite.
 */
const SURFACES: Array<{
  name: string;
  html: string;
  rects: Array<[string, number, number, number, number]>;
  expectId: string;
  expectKind: 'stage' | 'active';
}> = [
  {
    name: 'Presenter — flowing rich text with an embedded picture',
    html: `<div id="stage" data-drawing-stage="1">${FLOWING_CONTENT}</div>`,
    rects: [['stage', 224, 80, 1056, 1720], ['content-img', 256, 360, 744, 220]],
    expectId: 'stage',
    expectKind: 'stage',
  },
  {
    name: 'Presenter — fixed 16:9 slide',
    html: '<div id="stage" data-drawing-stage="1"><div id="slide">Slide</div></div>',
    rects: [['stage', 224, 80, 1056, 594], ['slide', 224, 80, 1056, 594]],
    expectId: 'stage',
    expectKind: 'stage',
  },
  {
    name: 'Presenter — enlarged embedded picture',
    html: `<div id="stage" data-drawing-stage="1">${FLOWING_CONTENT}</div>
           <img id="zoom" data-drawing-capture-target="active" data-capture-media="1" src="https://cdn.example/ipr.png" style="opacity:1" />`,
    rects: [['stage', 224, 80, 1056, 1720], ['zoom', 300, 200, 900, 600]],
    expectId: 'zoom',
    expectKind: 'active',
  },
  {
    name: 'Presenter — enlarged linked media lightbox',
    html: `<div id="stage" data-drawing-stage="1">${FLOWING_CONTENT}</div>
           <div id="lightbox" data-drawing-capture-target="active" style="opacity:1"><img src="https://cdn.example/x.png" /></div>`,
    rects: [['stage', 224, 80, 1056, 1720], ['lightbox', 120, 60, 1000, 700]],
    expectId: 'lightbox',
    expectKind: 'active',
  },
  {
    name: 'Canvas Presenter — topic frame',
    html: '<div id="stage" data-drawing-stage="1"><div id="frame">Frame</div></div>',
    rects: [['stage', 0, 0, 1280, 800], ['frame', 100, 100, 930, 540]],
    expectId: 'stage',
    expectKind: 'stage',
  },
  {
    name: 'Canvas Presenter — enlarged video frame',
    html: `<div id="stage" data-drawing-stage="1"></div>
           <div id="videobox" data-drawing-capture-target="active" style="opacity:1"><video id="vid" data-capture-media="1"></video></div>`,
    rects: [['stage', 0, 0, 1280, 800], ['videobox', 140, 90, 1000, 620], ['vid', 140, 90, 1000, 620]],
    expectId: 'videobox',
    expectKind: 'active',
  },
  {
    name: 'Podcast Canvas — media stage frame',
    html: '<div id="outer" data-drawing-stage="1"><div id="stageframe" data-drawing-capture-target="stage"><img id="m" src="https://cdn.example/y.png" /></div></div>',
    rects: [['outer', 0, 0, 1280, 800], ['stageframe', 40, 40, 1200, 680], ['m', 60, 60, 1160, 640]],
    expectId: 'outer',
    expectKind: 'stage',
  },
  {
    name: 'Offline canvas viewer — enlarged media',
    html: '<div id="stage" data-drawing-stage="1"></div><div id="zoomBody" data-drawing-capture-target="active" style="opacity:1"><img src="a.png" /></div>',
    rects: [['stage', 0, 0, 1280, 800], ['zoomBody', 80, 80, 1120, 640]],
    expectId: 'zoomBody',
    expectKind: 'active',
  },
  {
    // Fourth enlarged-media surface. The picture must be the capture target,
    // not the dim backdrop it sits on — that paint-order defect has bitten
    // three times already.
    name: 'Media Library viewer — enlarged picture being annotated',
    html: `<div id="backdrop" style="opacity:1">
             <div id="viewerStage" data-drawing-stage="1" data-drawing-capture-target="active" style="opacity:1">
               <img id="viewerImg" src="https://cdn.example/tooth.png" />
             </div>
           </div>`,
    rects: [['backdrop', 0, 0, 1280, 1800], ['viewerStage', 100, 90, 1080, 760], ['viewerImg', 100, 90, 1080, 760]],
    expectId: 'viewerStage',
    expectKind: 'active',
  },
  {
    // A 3D model annotated in place. The wrapper is the capture target — the
    // WebGL canvas inside it is read back separately, since a live drawing
    // buffer rasterises as black through the normal path.
    name: '3D viewer — model with annotation',
    html: `<div id="stage" data-drawing-stage="1"></div>
           <div id="modelStage" data-drawing-capture-target="active" style="opacity:1">
             <canvas id="glcanvas" data-webgl-capture="1"></canvas>
           </div>`,
    rects: [['stage', 0, 0, 1280, 800], ['modelStage', 120, 70, 1040, 700], ['glcanvas', 120, 70, 1040, 700]],
    expectId: 'modelStage',
    expectKind: 'active',
  },
  {
    // A playing clip annotated in the library. The wrapper is the capture
    // target and the <video> carries the capture-media marker, so the
    // exporter paints real frames instead of falling back to a flat colour.
    name: 'Media Library viewer — video being annotated',
    html: `<div id="backdrop" style="opacity:1">
             <div id="videoStage" data-drawing-stage="1" data-drawing-capture-target="active" style="opacity:1">
               <video id="viewerVideo" data-capture-media="1" src="https://cdn.example/clip.mp4"></video>
             </div>
           </div>`,
    rects: [['backdrop', 0, 0, 1280, 1800], ['videoStage', 100, 90, 1080, 760], ['viewerVideo', 100, 90, 1080, 760]],
    expectId: 'videoStage',
    expectKind: 'active',
  },

];


describe('drawing capture surface matrix', () => {
  beforeEach(() => { document.body.innerHTML = ''; });

  SURFACES.forEach(({ name, html, rects, expectId, expectKind }) => {
    it(`resolves one non-trivial target: ${name}`, () => {
      layout(html, rects);
      const { surface, reason } = resolveCaptureSurface();
      expect(reason).toBeNull();
      expect(surface).not.toBeNull();
      expect(surface!.element.id).toBe(expectId);
      expect(surface!.kind).toBe(expectKind);
      // Non-trivial and on screen.
      expect(surface!.rect.width).toBeGreaterThan(80);
      expect(surface!.rect.height).toBeGreaterThan(80);
      expect(surface!.element).not.toBe(document.body);
      // The recording frame over that surface must overlap it.
      expect(cropIntersectsSurface(surface!.rect, surface!.rect)).toBe(true);
    });
  });

  it('never falls back to document.body — a missing surface is reported', () => {
    document.body.innerHTML = '<div id="editor">Course Editor authoring pane</div>';
    const { surface, reason } = resolveCaptureSurface();
    expect(surface).toBeNull();
    expect(reason).toBe('no-target');
  });

  it('reports a hidden or trivially small surface instead of capturing it', () => {
    layout('<div id="stage" data-drawing-stage="1"></div>', [['stage', 0, 0, 10, 10]]);
    expect(resolveCaptureSurface().reason).toBe('too-small');

    layout('<div id="stage" data-drawing-stage="1" style="display:none"></div>', [['stage', 0, 0, 900, 600]]);
    expect(resolveCaptureSurface().reason).toBe('hidden');
  });

  it('an enlarged foreground always wins over the base stage', () => {
    layout(
      '<div id="stage" data-drawing-stage="1"></div><div id="under" data-drawing-capture-target="active" style="opacity:1"></div><div id="over" data-drawing-capture-target="active" style="opacity:1"></div>',
      [['stage', 0, 0, 1280, 800], ['under', 0, 0, 600, 400], ['over', 40, 40, 500, 300]],
    );
    expect(activeCaptureTarget()?.id).toBe('over');
    expect(stageCaptureTarget()?.id).toBe('stage');
    expect(resolveCaptureSurface().surface?.element.id).toBe('over');
  });

  it('rejects a recording frame that does not overlap the surface', () => {
    const rect = { left: 200, top: 100, width: 800, height: 600 };
    expect(cropIntersectsSurface({ left: 220, top: 120, width: 400, height: 300 }, rect)).toBe(true);
    expect(cropIntersectsSurface({ left: 1400, top: 900, width: 300, height: 200 }, rect)).toBe(false);
    expect(cropIntersectsSurface({ left: 220, top: 120, width: 1, height: 1 }, rect)).toBe(false);
  });
});

/* --------------------------------------------------- host marker contract */

function tsxFiles(dir: string, out: string[] = []): string[] {
  readdirSync(dir).forEach((entry) => {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) tsxFiles(full, out);
    else if (full.endsWith('.tsx')) out.push(full);
  });
  return out;
}

describe('drawing host marker contract', () => {
  const files = tsxFiles('src/components');

  it('every component that mounts DrawingCanvas declares a capture surface', () => {
    const hosts = files.filter((f) => {
      const src = readFileSync(f, 'utf8');
      return /<DrawingCanvas\b/.test(src);
    });
    // If this is empty the search broke, not the app.
    expect(hosts.length).toBeGreaterThan(0);
    const missing = hosts.filter((f) => !/data-drawing-stage/.test(readFileSync(f, 'utf8')));
    expect(missing, `these mount DrawingCanvas without a stage marker: ${missing.join(', ')}`).toEqual([]);
  });

  it('only the exact string "active" or "stage" is used as a capture-target value', () => {
    const bad: string[] = [];
    files.concat(['public/canvas-viewer-template.html']).forEach((f) => {
      const src = readFileSync(f, 'utf8');
      const re = /data-drawing-capture-target(?:"|')?\s*(?:=|:)\s*(?:{\s*)?["']([a-z-]+)["']/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(src))) if (m[1] !== 'active' && m[1] !== 'stage') bad.push(`${f}: ${m[1]}`);
    });
    expect(bad, `unrecognised capture-target values: ${bad.join(', ')}`).toEqual([]);
  });

  it('the offline viewer marks and unmarks its enlarged media', () => {
    const src = readFileSync('public/canvas-viewer-template.html', 'utf8');
    expect(src).toMatch(/setAttribute\("data-drawing-capture-target",\s*"active"\)/);
    expect(src).toMatch(/removeAttribute\("data-drawing-capture-target"\)/);
  });

  it('Course Editor authoring and preview are not drawable surfaces', () => {
    ['src/components/CourseEditorView.tsx', 'src/components/TopicEditor.tsx', 'src/components/editor/LivePlaybackPreview.tsx']
      .forEach((f) => expect(readFileSync(f, 'utf8')).not.toMatch(/<DrawingCanvas\b/));
  });

  it('neither the overlay nor the exporter keeps a private target selector', () => {
    const overlay = readFileSync('src/components/presenter/DrawingCanvas.tsx', 'utf8');
    const exporter = readFileSync('src/lib/drawing/exportDrawing.ts', 'utf8');
    [overlay, exporter].forEach((src) => {
      expect(src).not.toMatch(/querySelectorAll?\([^)]*data-drawing-capture-target/);
      expect(src).not.toMatch(/querySelector\([^)]*data-drawing-stage/);
      expect(src).not.toMatch(/\?\?\s*document\.body/);
    });
  });
});

/* ------------------------------------------- pointer geometry / transforms */

describe('drawing overlay geometry under a transformed ancestor', () => {
  // jsdom has no 2d context; the overlay only needs it to paint.
  beforeEach(() => {
    (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ({
      clearRect() {}, save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
      fillRect() {}, drawImage() {}, setLineDash() {}, arc() {}, fill() {}, closePath() {},
      scale() {}, translate() {}, getImageData: () => ({ data: new Uint8ClampedArray(4) }),
    });
  });
  afterEach(() => { cleanup(); document.body.innerHTML = ''; });

  it('the drawing surface has no transformed ancestor, so strokes track the cursor', () => {
    // Reproduces the presentation stage: a scaled wrapper around the slide.
    const host = document.createElement('div');
    host.style.transform = 'scale(0.62)';
    host.innerHTML = '<div id="stage" data-drawing-stage="1"></div>';
    document.body.appendChild(host);
    sized(document.getElementById('stage')!, 224, 80, 1056, 720);

    render(<DrawingCanvas onClose={() => {}} />, { container: document.createElement('div') });

    const canvas = document.querySelector('canvas[data-drawing-surface="1"]') as HTMLCanvasElement | null;
    expect(canvas, 'drawing surface did not mount').not.toBeNull();

    const transformed: string[] = [];
    let node: HTMLElement | null = canvas!.parentElement;
    while (node && node !== document.body) {
      const t = node.style.transform || getComputedStyle(node).transform;
      if (t && t !== 'none' && t !== '') transformed.push(`${node.tagName}.${node.className}`);
      node = node.parentElement;
    }
    // Viewport pointer coordinates are mapped with the frame rectangle, which
    // is only valid while the surface itself is untransformed.
    expect(transformed, `transformed ancestors would offset every stroke: ${transformed.join(' > ')}`).toEqual([]);
    expect(canvas!.closest('[style*="scale"]')).toBeNull();
  });

  it('the recording frame locks onto the resolved surface, not the page', () => {
    const host = document.createElement('div');
    host.innerHTML = '<div id="stage" data-drawing-stage="1"></div>';
    document.body.appendChild(host);
    sized(document.getElementById('stage')!, 224, 80, 1056, 720);
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1280);
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(1800);

    render(<DrawingCanvas onClose={() => {}} />, { container: document.createElement('div') });

    const canvas = document.querySelector('canvas[data-drawing-surface="1"]') as HTMLCanvasElement;
    // Canvas bitmap matches the resolved stage box exactly: a stroke at
    // clientX/clientY maps to (clientX - 224, clientY - 80) with no scaling.
    expect(canvas.width).toBe(1056);
    expect(canvas.height).toBe(720);
    vi.restoreAllMocks();
  });
});
