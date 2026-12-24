import { encodeGif } from './gifEncoder.js';
import { renderStrokes, totalUnits, type Origin, type Stroke } from './strokes';
import {
  cropIntersectsSurface,
  resolveCaptureSurface,
  type CaptureSurface,
  type SurfaceFailure,
} from './captureSurface';
import { fetchMediaDataUrl } from '@/lib/mediaBytes';

export type DrawingFormat = 'png' | 'gif' | 'gif-animated';
export type ReplaySpeed = 'slow' | 'normal' | 'fast';

const SPEED_MS: Record<ReplaySpeed, number> = { slow: 150, normal: 90, fast: 55 };

export interface CropRect { left: number; top: number; width: number; height: number }

// Target selection lives in ./captureSurface — one authority shared with the
// drawing overlay. Re-exported so existing callers keep working.
export { activeCaptureTarget, stageCaptureTarget, resolveCaptureSurface, surfaceFailureMessage } from './captureSurface';
export type { CaptureSurface, SurfaceFailure } from './captureSurface';


/**
 * Screenshot what is on screen behind the drawing overlay, cropped to the
 * recording frame so app chrome never lands in the export. Presenter chrome and
 * the drawing overlay itself are skipped. Returns null when capture is
 * unavailable (never throws).
 */

/** Same-origin data URLs for remote pictures, so the exporter may always
 *  redraw them. Browsers reuse a cached non-CORS response for a later
 *  crossOrigin request, which is why slide pictures silently vanished from
 *  saved drawings; fetching the bytes ourselves side-steps the cache mode
 *  entirely. */
const dataUrlCache = new Map<string, string | null>();

function isRemote(src: string): boolean {
  if (!src || src.startsWith('data:') || src.startsWith('blob:')) return false;
  try {
    return new URL(src, window.location.href).origin !== window.location.origin;
  } catch {
    return false;
  }
}

async function toDataUrl(src: string): Promise<string | null> {
  const hit = dataUrlCache.get(src);
  if (hit) return hit;
  // One shared reader for every "give me the bytes" site in the app.
  // Only successes are remembered: caching a failure used to poison the whole
  // session, which is why a picture that vanished once never came back.
  const result = await fetchMediaDataUrl({ url: src });
  if (result) dataUrlCache.set(src, result);
  return result;
}

/** Resolve every remote picture inside `root` to an inline copy. Returns the
 *  map plus how many pictures could not be fetched, so the UI can be honest. */
async function inlineImages(root: HTMLElement): Promise<{ map: Map<string, string>; unavailable: number }> {
  const imgs = Array.from(root.querySelectorAll('img'));
  if (root instanceof HTMLImageElement) imgs.push(root);
  const sources = [...new Set(imgs.map((i) => i.currentSrc || i.src).filter((s) => isRemote(s)))];
  const map = new Map<string, string>();
  let unavailable = 0;
  await Promise.all(
    sources.map(async (src) => {
      const data = await toDataUrl(src);
      if (data) map.set(src, data);
      else unavailable += 1;
    }),
  );
  return { map, unavailable };
}

/** Wait until pictures/videos inside the target have pixels to paint. */
async function waitForMedia(root: HTMLElement): Promise<void> {
  const els: Array<HTMLImageElement | HTMLVideoElement> = [];
  if (root instanceof HTMLImageElement || root instanceof HTMLVideoElement) els.push(root);
  root.querySelectorAll('img, video').forEach((el) => {
    if (el instanceof HTMLImageElement || el instanceof HTMLVideoElement) els.push(el);
  });
  await Promise.all(
    els.map(
      (el) =>
        new Promise<void>((resolve) => {
          if (el instanceof HTMLImageElement) {
            if (el.complete) return resolve();
            const done = () => resolve();
            el.addEventListener('load', done, { once: true });
            el.addEventListener('error', done, { once: true });
            setTimeout(done, 2500);
          } else {
            if (el.readyState >= 2) return resolve();
            const done = () => resolve();
            el.addEventListener('loadeddata', done, { once: true });
            el.addEventListener('error', done, { once: true });
            setTimeout(done, 2500);
          }
        }),
    ),
  );
}

/** Load an inline copy of a picture so it can be painted without tainting. */
async function safeImage(el: HTMLImageElement): Promise<CanvasImageSource | null> {
  const src = el.currentSrc || el.src;
  if (!isRemote(src)) return el;
  const data = await toDataUrl(src);
  if (!data) return null;
  return await new Promise<CanvasImageSource | null>((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = data;
  });
}

/** Try to paint the media element inside the stage directly onto a canvas,
 *  avoiding page rasterisation entirely (blend-mode overlays in the stage
 *  otherwise darken the export). Returns null when not applicable. */
async function captureStageMediaDirect(crop: CropRect, stage: HTMLElement, minCoverage = 0.7): Promise<HTMLCanvasElement | null> {
  const cropArea = Math.max(1, crop.width * crop.height);
  const usable = (el: Element): el is HTMLImageElement | HTMLVideoElement => {
    if (!(el instanceof HTMLImageElement || el instanceof HTMLVideoElement)) return false;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) < 0.1) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 24 && r.height >= 24;
  };
  // Pick the largest visible image/video that meaningfully overlaps the
  // recording frame — that is what the presenter is annotating.
  let media: HTMLImageElement | HTMLVideoElement | null = null;
  let mediaRect: DOMRect | null = null;

  // An explicit enlarged foreground always wins. Hit-testing through the
  // drawing canvas is unreliable because the canvas is intentionally on top.
  const explicitMedia = stage.matches('img, video')
    ? stage
    : stage.querySelector('[data-capture-media="1"], img, video');
  if (explicitMedia && usable(explicitMedia)) {
    media = explicitMedia;
    mediaRect = explicitMedia.getBoundingClientRect();
  }

  let best = 0;
  const preferred = media ? [] : Array.from(stage.querySelectorAll<HTMLElement>('[data-capture-media="1"]'));
  const candidates: Element[] = media
    ? []
    : (preferred.length ? preferred : Array.from(stage.querySelectorAll<HTMLElement>('img, video')));
  candidates.forEach((el) => {

    if (!usable(el)) return;
    const r = el.getBoundingClientRect();
    const ox = Math.max(0, Math.min(r.right, crop.left + crop.width) - Math.max(r.left, crop.left));
    const oy = Math.max(0, Math.min(r.bottom, crop.top + crop.height) - Math.max(r.top, crop.top));
    const overlap = ox * oy;
    if (overlap / cropArea < 0.12) return; // thumbnails / filmstrip
    if (overlap > best) {
      best = overlap;
      media = el;
      mediaRect = r;
    }
  });
  if (!media || !mediaRect) return null;
  const rect = mediaRect as DOMRect;
  const el = media as HTMLImageElement | HTMLVideoElement;

  // Only take the direct path when the media really is the whole frame. A
  // picture embedded in a text slide must go through the composed capture so
  // the words around it survive.
  const coverage = (Math.min(rect.width, crop.width) * Math.min(rect.height, crop.height)) / cropArea;
  if (coverage < minCoverage) return null;

  const scale = 1; // logical pixels; the export scales down later
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(crop.width * scale));
  out.height = Math.max(1, Math.round(crop.height * scale));
  const ctx = out.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  try {
    if (el instanceof HTMLImageElement && (!el.complete || !el.naturalWidth)) return null;
    if (el instanceof HTMLVideoElement && el.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return null;
    const source: CanvasImageSource | null = el instanceof HTMLImageElement ? await safeImage(el) : el;
    if (!source) return null;
    const dx = (rect.left - crop.left) * scale;
    const dy = (rect.top - crop.top) * scale;
    ctx.drawImage(source, dx, dy, rect.width * scale, rect.height * scale);
    // Validate the part where the media was actually painted. The previous
    // top-left probe inspected the letterbox margin, incorrectly rejected a
    // valid centred image, then fell back to the unreliable page screenshot.
    const px = Math.max(0, Math.floor(dx));
    const py = Math.max(0, Math.floor(dy));
    const pw = Math.max(1, Math.min(out.width - px, Math.ceil(rect.width * scale)));
    const ph = Math.max(1, Math.min(out.height - py, Math.ceil(rect.height * scale)));
    if (pw <= 1 || ph <= 1) return null;
    const probe = ctx.getImageData(px, py, Math.min(pw, 64), Math.min(ph, 64)).data;
    let visible = 0;
    for (let i = 3; i < probe.length; i += 4) if (probe[i] > 8) visible += 1;
    if (visible < Math.max(1, probe.length / 32)) return null;
    // Some browsers report a video as ready before its first decoded frame is
    // available. The canvas is then opaque but black, so alpha alone cannot
    // prove that the visible video was captured.
    if (el instanceof HTMLVideoElement && isTooDark(out)) return null;
  } catch {
    return null; // tainted canvas (cross-origin media) — fall through to raster
  }
  return out;
}

/** True when the rasteriser produced an almost entirely transparent frame —
 *  the signature of a picture that failed to paint into the clone. */
function isMostlyEmpty(canvas: HTMLCanvasElement): boolean {
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return false;
    const { width, height } = canvas;
    const step = Math.max(1, Math.floor(Math.min(width, height) / 32));
    const data = ctx.getImageData(0, 0, width, height).data;
    let opaque = 0, count = 0;
    for (let y = 0; y < height; y += step) {
      for (let x = 0; x < width; x += step) {
        if (data[(y * width + x) * 4 + 3] > 12) opaque += 1;
        count += 1;
      }
    }
    return count > 0 && opaque / count < 0.05;
  } catch {
    return false;
  }
}

/** Rough brightness check so a pathological capture never ships as a near-black frame. */
function isTooDark(canvas: HTMLCanvasElement): boolean {
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return false;
    const { width, height } = canvas;
    const step = Math.max(1, Math.floor(Math.min(width, height) / 24));
    const data = ctx.getImageData(0, 0, width, height).data;
    let sum = 0, count = 0;
    for (let y = 0; y < height; y += step) {
      for (let x = 0; x < width; x += step) {
        const i = (y * width + x) * 4;
        sum += (data[i] + data[i + 1] + data[i + 2]) / 3;
        count += 1;
      }
    }
    return count > 0 && sum / count < 30;
  } catch {
    return false;
  }
}

/**
 * WebGL surfaces (the 3D model viewer) cannot be copied by the rasteriser:
 * html2canvas calls `toDataURL()` on the canvas, and a WebGL context that has
 * already presented returns an all-black image. The viewer therefore keeps its
 * drawing buffer and tags its canvas `data-webgl-capture`; here we read each
 * one back ourselves, right before rasterising, and hand the still to the
 * cloned document. A readback that fails or comes back blank is reported, not
 * quietly saved as a black rectangle.
 */
export function snapshotWebglCanvases(target: HTMLElement): { map: Map<HTMLCanvasElement, string>; failed: number } {
  const map = new Map<HTMLCanvasElement, string>();
  let failed = 0;
  const nodes = Array.from(target.querySelectorAll<HTMLCanvasElement>('canvas[data-webgl-capture]'));
  nodes.forEach((c) => {
    try {
      const url = c.toDataURL('image/png');
      // A 1x1 or empty data URL means the buffer was discarded.
      if (!url || url.length < 512) { failed += 1; return; }
      map.set(c, url);
    } catch {
      failed += 1;
    }
  });
  return { map, failed };
}


export interface CaptureResult {
  canvas: HTMLCanvasElement | null;
  /** How many pictures inside the frame could not be re-drawn. */
  unavailableImages: number;
  /** Set when no usable surface existed — the UI must say so, not guess. */
  failure?: SurfaceFailure | 'crop-outside-surface' | 'render-failed';
  /** Which element was captured, for tests and diagnostics. */
  surface?: CaptureSurface | null;
}

/** Full capture with an honest report of what could not be included. */
export async function captureBackgroundDetailed(crop?: CropRect): Promise<CaptureResult> {
  // One authoritative surface, resolved once and reused for every step below,
  // so the preview and the exported file can never disagree.
  const { surface, reason } = resolveCaptureSurface();
  if (!surface) return { canvas: null, unavailableImages: 0, failure: reason ?? 'no-target', surface: null };
  if (crop && !cropIntersectsSurface(crop, surface.rect)) {
    return { canvas: null, unavailableImages: 0, failure: 'crop-outside-surface', surface };
  }
  const target = surface.element;
  await waitForMedia(target);

  // Fast path: the frame is a single picture/video — paint it directly at full
  // brightness rather than rasterising the page.
  if (crop && crop.width >= 2 && crop.height >= 2) {
    const direct = await captureStageMediaDirect(crop, target);
    if (direct) return { canvas: direct, unavailableImages: 0, surface };
  }


  try {
    const { default: html2canvas } = await import('html2canvas');
    const scale = Math.min(1.5, window.devicePixelRatio || 1);
    const stage = target;
    const stageRect = stage.getBoundingClientRect();
    const { map, unavailable } = await inlineImages(stage);
    // 3D surfaces are read back here, while their buffer is still intact.
    const gl = snapshotWebglCanvases(stage);
    if (gl.failed > 0 && gl.map.size === 0) {
      return { canvas: null, unavailableImages: unavailable, failure: 'render-failed', surface };
    }
    const glOrder = Array.from(stage.querySelectorAll<HTMLCanvasElement>('canvas[data-webgl-capture]'));
    const full = await html2canvas(stage, {
      backgroundColor: null,
      logging: false,
      useCORS: true,
      allowTaint: false,
      scale,
      ignoreElements: (el) =>
        el instanceof HTMLElement &&
        (el.dataset?.presenterChrome === '1' ||
          el.dataset?.drawingToolbar === '1' ||
          el.dataset?.captureIgnore === '1' ||
          el.tagName === 'CANVAS' && el.dataset?.drawingSurface === '1'),
      onclone: (doc) => {
        // Swap every remote picture for its inline copy so the rasteriser can
        // actually paint it (this is what used to come out blank).
        doc.querySelectorAll('img').forEach((img) => {
          const src = img.getAttribute('src') || '';
          const inline = map.get(src) ?? map.get(img.currentSrc || '') ?? null;
          if (inline) {
            img.setAttribute('src', inline);
            img.removeAttribute('srcset');
            img.removeAttribute('loading');
          }
        });
        // Replace each 3D canvas with the still we just read back.
        const clones = Array.from(doc.querySelectorAll<HTMLCanvasElement>('canvas[data-webgl-capture]'));
        clones.forEach((clone, i) => {
          const still = gl.map.get(glOrder[i]);
          if (!still) return;
          const img = doc.createElement('img');
          img.src = still;
          img.style.cssText = clone.getAttribute('style') || '';
          img.style.width = `${clone.clientWidth || clone.width}px`;
          img.style.height = `${clone.clientHeight || clone.height}px`;
          clone.replaceWith(img);
        });
      },
    });
    if (!crop || crop.width < 2 || crop.height < 2) return { canvas: full, unavailableImages: unavailable, surface };
    const out = document.createElement('canvas');
    out.width = Math.max(1, Math.round(crop.width * scale));
    out.height = Math.max(1, Math.round(crop.height * scale));
    const ctx = out.getContext('2d');
    if (!ctx) return { canvas: full, unavailableImages: unavailable, surface };
    ctx.drawImage(
      full,
      Math.round((crop.left - stageRect.left) * scale),
      Math.round((crop.top - stageRect.top) * scale),
      out.width,
      out.height,
      0, 0, out.width, out.height,
    );
    // Safety net: if the rasterised slide came out nearly black (blend-mode
    // overlays the engine can't handle), try the direct media capture again
    // or hand back a neutral frame rather than a black box.
    if (isTooDark(out) || isMostlyEmpty(out)) {
      // Relaxed coverage: at this point the page screenshot is known bad, so a
      // partly-covering picture is still far better than a black/empty box.
      const direct = await captureStageMediaDirect(crop, target, 0.35);
      if (direct) return { canvas: direct, unavailableImages: unavailable, surface };
      if (isMostlyEmpty(out) || (target.querySelector('video[data-capture-media="1"]') && isTooDark(out))) {
        return { canvas: null, unavailableImages: unavailable, failure: 'render-failed', surface };
      }
    }
    return { canvas: out, unavailableImages: unavailable, surface };
  } catch (err) {
    console.warn('Background capture unavailable', err);
    return { canvas: null, unavailableImages: 0, failure: 'render-failed', surface };
  }
}


export async function captureBackground(crop?: CropRect): Promise<HTMLCanvasElement | null> {
  return (await captureBackgroundDetailed(crop)).canvas;
}

/**
 * Several screenshots of the slide over a short window, so a replay GIF can
 * keep a moving background (a playing video, an animated slide) instead of one
 * frozen still.
 *
 * Deliberately off by default: each frame is a full rasterisation, so this is
 * both slow and 2-4x the file size. Returns whatever it managed to capture;
 * an empty array means the caller should fall back to the single still.
 */
export async function captureBackgroundSequence(
  crop?: CropRect,
  frames = 6,
  intervalMs = 180,
): Promise<HTMLCanvasElement[]> {
  const out: HTMLCanvasElement[] = [];
  const count = Math.max(2, Math.min(12, frames));
  for (let i = 0; i < count; i++) {
    const shot = await captureBackgroundDetailed(crop);
    if (shot.canvas) out.push(shot.canvas);
    else break; // capture is unavailable; no point retrying nine more times
    if (i < count - 1) await new Promise((r) => setTimeout(r, intervalMs));
  }
  return out;
}



function makeCanvas(width: number, height: number) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(width));
  c.height = Math.max(1, Math.round(height));
  return c;
}

function paintBackground(
  ctx: CanvasRenderingContext2D,
  background: HTMLCanvasElement | null,
  width: number,
  height: number,
  fallback: string,
) {
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = fallback;
  ctx.fillRect(0, 0, width, height);
  if (background) {
    try {
      ctx.drawImage(background, 0, 0, width, height);
    } catch {
      /* keep the flat fallback */
    }
  }
  ctx.restore();
}

export interface BuildDrawingOptions {
  strokes: Stroke[];
  /** Logical (CSS pixel) size of the drawing surface. */
  width: number;
  height: number;
  format: DrawingFormat;
  speed?: ReplaySpeed;
  background?: HTMLCanvasElement | null;
  /**
   * Optional moving background for `gif-animated`: the captured frames are
   * cycled across the replay. Ignored for stills. Empty/absent = use
   * `background` for every frame (the default, smaller file).
   */
  backgrounds?: HTMLCanvasElement[] | null;
  /** Flat colour used when no background capture is available. */
  fallbackColor?: string;
  /** Max output width, keeps GIFs a sane size. */
  maxWidth?: number;
  /**
   * Top-left of the exported rectangle in viewport coordinates. Strokes are
   * stored slide-anchored, so without this they would be painted relative to
   * the page instead of the crop.
   */
  origin?: Origin;
}

export async function buildDrawingBlob(
  opts: BuildDrawingOptions,
): Promise<{ blob: Blob; ext: 'png' | 'gif' }> {
  const {
    strokes,
    format,
    speed = 'normal',
    background = null,
    backgrounds = null,
    fallbackColor = '#0b0d18',
    origin = { x: 0, y: 0 },
  } = opts;

  const maxWidth = opts.maxWidth ?? (format === 'gif-animated' ? 900 : 1600);
  const scale = Math.min(1, maxWidth / Math.max(1, opts.width));
  const width = Math.round(opts.width * scale);
  const height = Math.round(opts.height * scale);

  if (format === 'png') {
    const canvas = makeCanvas(width, height);
    const ctx = canvas.getContext('2d')!;
    paintBackground(ctx, background, width, height, fallbackColor);
    renderStrokes(ctx, strokes, Number.POSITIVE_INFINITY, scale, origin);
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
    if (!blob) throw new Error('Could not render the drawing');
    return { blob, ext: 'png' };
  }

  const canvas = makeCanvas(width, height);
  const ctx = canvas.getContext('2d')!;
  const frames: Array<{ data: Uint8ClampedArray; delay: number }> = [];

  if (format === 'gif') {
    paintBackground(ctx, background, width, height, fallbackColor);
    renderStrokes(ctx, strokes, Number.POSITIVE_INFINITY, scale, origin);
    frames.push({ data: ctx.getImageData(0, 0, width, height).data, delay: 1000 });
  } else {
    const units = totalUnits(strokes);
    const frameCount = Math.max(2, Math.min(48, Math.ceil(units / 6) + 2));
    const delay = SPEED_MS[speed];
    const bgFrames = backgrounds && backgrounds.length ? backgrounds : null;
    for (let i = 1; i <= frameCount; i++) {
      ctx.clearRect(0, 0, width, height);
      // Moving background when one was captured, otherwise the single still.
      const frameBg = bgFrames
        ? bgFrames[Math.min(bgFrames.length - 1, Math.floor(((i - 1) / frameCount) * bgFrames.length))]
        : background;
      paintBackground(ctx, frameBg, width, height, fallbackColor);
      renderStrokes(ctx, strokes, (units * i) / frameCount, scale, origin);
      frames.push({
        data: ctx.getImageData(0, 0, width, height).data,
        delay: i === frameCount ? 1400 : delay,
      });
      // Yield so the UI stays responsive on long drawings.
      if (i % 6 === 0) await new Promise((r) => setTimeout(r, 0));
    }
  }

  const bytes = encodeGif({ width, height, frames, loop: format === 'gif-animated' });
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return { blob: new Blob([buffer], { type: 'image/gif' }), ext: 'gif' };
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
