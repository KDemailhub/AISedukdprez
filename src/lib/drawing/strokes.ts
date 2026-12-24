/** Shared stroke model used by the drawing canvas, undo/redo and GIF replay. */

export type DrawTool = 'pen' | 'highlighter' | 'eraser' | 'arrow';

export interface Point {
  x: number;
  y: number;
  /** Stylus pressure 0..1 (pen only). Absent = uniform width. */
  p?: number;
}

/** Width multiplier for a pressure reading; 1 when no pressure is known. */
export function pressureScale(p: number | undefined): number {
  if (p == null || !(p > 0)) return 1;
  return 0.45 + Math.min(1, p) * 1.1;
}

/**
 * Strokes are stored in VIEWPORT (CSS pixel) coordinates, anchored to the
 * slide — never to the recording frame. Moving or resizing the frame therefore
 * only re-crops the picture; it can no longer drag existing strokes across the
 * slide (the bug that put annotations on the wrong tooth in saved GIFs).
 * Renderers pass the top-left of the rectangle they are drawing as `origin`.
 */
export interface Origin {
  x: number;
  y: number;
}

export const NO_ORIGIN: Origin = { x: 0, y: 0 };

/** Re-anchor strokes when the slide itself moves or resizes. */
export function remapStrokes(strokes: Stroke[], from: DOMRectLike, to: DOMRectLike): Stroke[] {
  if (!from.width || !from.height || !to.width || !to.height) return strokes;
  const sx = to.width / from.width;
  const sy = to.height / from.height;
  if (Math.abs(sx - 1) < 1e-4 && Math.abs(sy - 1) < 1e-4 && from.left === to.left && from.top === to.top) return strokes;
  return strokes.map((stroke) => ({
    ...stroke,
    size: stroke.size * Math.min(sx, sy),
    points: stroke.points.map((p) => ({
      x: to.left + (p.x - from.left) * sx,
      y: to.top + (p.y - from.top) * sy,
    })),
  }));
}

export interface DOMRectLike { left: number; top: number; width: number; height: number }

export interface Stroke {
  tool: DrawTool;
  color: string;
  size: number;
  points: Point[];
}

/** How many animation "units" a stroke contributes to a replay. */
export function strokeUnits(stroke: Stroke): number {
  if (stroke.tool === 'arrow') return 1;
  return Math.max(1, stroke.points.length - 1);
}

export function totalUnits(strokes: Stroke[]): number {
  return strokes.reduce((sum, s) => sum + strokeUnits(s), 0);
}

function configure(ctx: CanvasRenderingContext2D, stroke: Stroke, scale: number) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (stroke.tool === 'eraser') {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = 'rgba(0,0,0,1)';
    ctx.lineWidth = stroke.size * 2.4 * scale;
    ctx.globalAlpha = 1;
  } else if (stroke.tool === 'highlighter') {
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = stroke.size * 2.2 * scale;
    ctx.globalAlpha = 0.36;
  } else {
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = Math.max(1, stroke.size * scale);
    ctx.globalAlpha = 1;
  }
}

function drawArrow(ctx: CanvasRenderingContext2D, stroke: Stroke, scale: number, progress = 1, origin: Origin = NO_ORIGIN) {
  const from = stroke.points[0];
  const last = stroke.points[stroke.points.length - 1];
  if (!from || !last) return;
  const to = {
    x: from.x + (last.x - from.x) * progress,
    y: from.y + (last.y - from.y) * progress,
  };
  configure(ctx, stroke, scale);
  const fx = (from.x - origin.x) * scale;
  const fy = (from.y - origin.y) * scale;
  const tx = (to.x - origin.x) * scale;
  const ty = (to.y - origin.y) * scale;
  ctx.beginPath();
  ctx.moveTo(fx, fy);
  ctx.lineTo(tx, ty);
  ctx.stroke();
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const head = Math.max(18, stroke.size * 4) * scale;
  ctx.beginPath();
  ctx.moveTo(tx, ty);
  ctx.lineTo(tx - head * Math.cos(angle - Math.PI / 6), ty - head * Math.sin(angle - Math.PI / 6));
  ctx.moveTo(tx, ty);
  ctx.lineTo(tx - head * Math.cos(angle + Math.PI / 6), ty - head * Math.sin(angle + Math.PI / 6));
  ctx.stroke();
}

/** Draw a stroke, optionally only its first `upTo` segments. */
export function drawStroke(
  ctx: CanvasRenderingContext2D,
  stroke: Stroke,
  upTo = Number.POSITIVE_INFINITY,
  scale = 1,
  origin: Origin = NO_ORIGIN,
) {
  if (stroke.tool === 'arrow') {
    drawArrow(ctx, stroke, scale, Math.min(1, Math.max(0, upTo)), origin);
  } else {
    const segments = Math.min(stroke.points.length - 1, Math.floor(upTo));
    configure(ctx, stroke, scale);
    if (segments <= 0 && stroke.points.length === 1) {
      // A single tap: render a dot so it is not lost.
      const p = stroke.points[0];
      ctx.beginPath();
      ctx.arc((p.x - origin.x) * scale, (p.y - origin.y) * scale, Math.max(0.6, (stroke.size * scale) / 2), 0, Math.PI * 2);
      ctx.fillStyle = stroke.color;
      if (stroke.tool !== 'eraser') ctx.fill();
      else ctx.fill();
    }
    for (let i = 0; i < segments; i++) {
      const a = stroke.points[i];
      const b = stroke.points[i + 1];
      if (stroke.tool === 'pen' && (a.p != null || b.p != null)) {
        const ps = pressureScale(((a.p ?? b.p ?? 0) + (b.p ?? a.p ?? 0)) / 2);
        ctx.lineWidth = Math.max(1, stroke.size * scale * ps);
      }
      ctx.beginPath();
      ctx.moveTo((a.x - origin.x) * scale, (a.y - origin.y) * scale);
      ctx.lineTo((b.x - origin.x) * scale, (b.y - origin.y) * scale);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

/**
 * Render strokes onto a context. `units` limits how much of the drawing is
 * shown (used for the animated replay); omit for the finished drawing.
 */
export function renderStrokes(
  ctx: CanvasRenderingContext2D,
  strokes: Stroke[],
  units = Number.POSITIVE_INFINITY,
  scale = 1,
  origin: Origin = NO_ORIGIN,
) {
  let remaining = units;
  for (const stroke of strokes) {
    if (remaining <= 0) break;
    const need = strokeUnits(stroke);
    if (remaining >= need) {
      drawStroke(ctx, stroke, Number.POSITIVE_INFINITY, scale, origin);
      remaining -= need;
    } else {
      drawStroke(ctx, stroke, stroke.tool === 'arrow' ? remaining / need : remaining, scale, origin);
      remaining = 0;
    }
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}
