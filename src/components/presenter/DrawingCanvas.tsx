import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ComponentType } from 'react';
import {
  ArrowUpRight,
  ChevronsLeftRight,
  Crop,
  Frame,
  Maximize,
  RotateCcw,
  Eraser,
  GripVertical,
  MousePointer2,
  Highlighter,
  Pencil,
  Redo2,
  Save,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { MediaItem } from '@/hooks/useMedia';
import { remapStrokes, renderStrokes, type DrawTool, type Point, type Stroke } from '@/lib/drawing/strokes';
import { buildDrawingBlob, captureBackgroundDetailed, captureBackgroundSequence, downloadBlob, type CaptureResult } from '@/lib/drawing/exportDrawing';
import { activeCaptureTarget, stageCaptureTarget } from '@/lib/drawing/captureSurface';

import { DrawingSaveDialog, type DrawingExportChoice } from './DrawingSaveDialog';
import { shouldIgnoreShortcut } from '@/lib/keyboard';

interface DrawingCanvasProps {
  onClose: () => void;
  /** Optional: when provided, the drawing can be saved into the media library. */
  onSave?: (imageBlob: Blob, tags: string[], ext: 'png' | 'gif') => Promise<void>;
  mediaItems?: MediaItem[];
  currentTopic?: { title: string; courseTitle?: string };
  currentMedia?: MediaItem | null;
  /** Legacy prop, kept for compatibility — the dock is now freely movable. */
  toolbarPlacement?: 'top' | 'right-rail';
}

const COLORS = ['#FFFFFF', '#FF3B30', '#FF9500', '#FFCC00', '#34C759', '#0A84FF', '#BF5AF2', '#FF2D55'];
const STROKE_SIZES = [3, 6, 10, 16];
const DOCK_KEY = 'inkd.drawing.dock.pos';
const COLLAPSE_KEY = 'inkd.drawing.dock.collapsed';
const BACKDROP_KEY = 'inkd.drawing.backdrop';

/** Recording frame rectangle in viewport (CSS pixel) coordinates. */
interface Box { left: number; top: number; width: number; height: number }

// Target selection is NOT duplicated here any more. The overlay and the
// exporter must always agree on the surface, so both call the same resolver.
const visibleCaptureTarget = (): HTMLElement | null => activeCaptureTarget();


/** How the slide behind the strokes is treated while annotating. */
type Backdrop = 'clear' | 'dim' | 'black' | 'white';
const BACKDROPS: Array<{ id: Backdrop; label: string; className: string }> = [
  { id: 'clear', label: 'Keep the slide sharp', className: '' },
  { id: 'dim', label: 'Dim the slide', className: 'bg-black/40' },
  { id: 'black', label: 'Black canvas', className: 'bg-black' },
  { id: 'white', label: 'White canvas', className: 'bg-white' },
];

function readStoredPos(): { x: number; y: number } | null {
  try {
    const raw = localStorage.getItem(DOCK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') return parsed;
  } catch { /* ignore */ }
  return null;
}

export function DrawingCanvas({ onClose, onSave, currentTopic, currentMedia }: DrawingCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);

  const drawingRef = useRef(false);
  const activeRef = useRef<Stroke | null>(null);
  const dragRef = useRef<{ dx: number; dy: number } | null>(null);

  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [redoStack, setRedoStack] = useState<Stroke[]>([]);
  const [tool, setTool] = useState<DrawTool>('pen');
  const [color, setColor] = useState('#FFCC00');
  const [strokeSize, setStrokeSize] = useState(6);
  const [saveOpen, setSaveOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  // Pen off: clicks reach the presentation again (tap a picture to enlarge).
  const [interact, setInteract] = useState(false);
  const [altHeld, setAltHeld] = useState(false);
  const passthrough = interact || altHeld;
  const [size, setSize] = useState({ w: 1, h: 1 });
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try { return localStorage.getItem(COLLAPSE_KEY) === '1'; } catch { return false; }
  });
  const [pos, setPos] = useState<{ x: number; y: number } | null>(() => readStoredPos());
  // Default: keep the slide exactly as it is — annotation should never blur
  // the very thing being explained.
  const [backdrop, setBackdrop] = useState<Backdrop>(() => {
    try {
      const v = localStorage.getItem(BACKDROP_KEY) as Backdrop | null;
      return v && BACKDROPS.some((b) => b.id === v) ? v : 'clear';
    } catch { return 'clear'; }
  });

  const cycleBackdrop = useCallback(() => {
    setBackdrop((prev) => {
      const idx = BACKDROPS.findIndex((b) => b.id === prev);
      const next = BACKDROPS[(idx + 1) % BACKDROPS.length].id;
      try { localStorage.setItem(BACKDROP_KEY, next); } catch { /* ignore */ }
      return next;
    });
  }, []);

  /* ---------------------------------------------------------------- canvas */

  // The recording frame: strokes and exports are limited to this area so the
  // app header, side rails and transport never end up in a saved GIF. It
  // defaults to the media on the slide and can be dragged / resized by hand.
  const clampBox = useCallback((b: Box): Box => {
    const w = Math.min(Math.max(120, b.width), window.innerWidth);
    const h = Math.min(Math.max(120, b.height), window.innerHeight);
    return {
      left: Math.round(Math.min(Math.max(0, b.left), window.innerWidth - w)),
      top: Math.round(Math.min(Math.max(0, b.top), window.innerHeight - h)),
      width: Math.round(w),
      height: Math.round(h),
    };
  }, []);

  const measureStageBox = useCallback((): Box => {
    const activeTarget = visibleCaptureTarget();
    if (activeTarget) {
      const r = activeTarget.getBoundingClientRect();
      return clampBox({ left: r.left, top: r.top, width: r.width, height: r.height });
    }
    const stage = stageCaptureTarget();
    if (stage) {
      const r = stage.getBoundingClientRect();
      return clampBox({ left: r.left, top: r.top, width: r.width, height: r.height });
    }
    const pad = 24;
    const availW = Math.max(160, window.innerWidth - pad * 2);
    const availH = Math.max(120, window.innerHeight - pad * 2 - 64);
    const w = Math.min(availW, availH * (16 / 9));
    return clampBox({ left: (window.innerWidth - w) / 2, top: (window.innerHeight - w / (16 / 9)) / 2, width: w, height: w / (16 / 9) });
  }, [clampBox]);

  /** Largest visible media on the stage — the usual thing being annotated. */
  const measureMediaBox = useCallback((): Box | null => {
    const activeTarget = visibleCaptureTarget();
    if (activeTarget) {
      const r = activeTarget.getBoundingClientRect();
      return clampBox({ left: r.left, top: r.top, width: r.width, height: r.height });
    }
    const stage = stageCaptureTarget();
    if (!stage) return null;
    const stageRect = stage.getBoundingClientRect();

    const stageArea = Math.max(1, stageRect.width * stageRect.height);
    let best: { area: number; rect: DOMRect } | null = null;
    Array.from(stage.querySelectorAll('img, video')).forEach((el) => {
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) < 0.1) return;
      const r = el.getBoundingClientRect();
      const area = r.width * r.height;
      if (r.width < 80 || r.height < 80 || area / stageArea < 0.08) return;
      if (!best || area > best.area) best = { area, rect: r };
    });
    if (!best) return null;
    const r = (best as { area: number; rect: DOMRect }).rect;
    const pad = 12;
    return clampBox({ left: r.left - pad, top: r.top - pad, width: r.width + pad * 2, height: r.height + pad * 2 });
  }, [clampBox]);

  // Default recording area = the whole slide stage. Fitting to the picture is
  // still one click away ("Fit to media"), but the audience-visible default is
  // the full slide, which is what people expect to annotate.
  const measureDefault = useCallback((): Box => measureStageBox(), [measureStageBox]);

  // A hand-adjusted frame lasts only for this drawing session. Persisting an
  // absolute viewport rectangle caused a frame from another slide/device to
  // reopen over empty space, producing exports with strokes but no slide.
  // The frame chrome is an authoring tool, not something an audience should
  // see — off by default, toggled with the dock button or the F key.
  const [adjusting, setAdjusting] = useState(true);
  const [customBox, setCustomBox] = useState<Box | null>(null);
  const customRef = useRef<Box | null>(customBox);
  customRef.current = customBox;

  const [box, setBox] = useState<Box>(() =>
    typeof window === 'undefined' ? { left: 0, top: 0, width: 1, height: 1 } : { left: 0, top: 0, width: 1, height: 1 },
  );

  const boxRef = useRef<Box>({ left: 0, top: 0, width: 1, height: 1 });

  const applyBox = useCallback((next: Box) => {
    boxRef.current = next;
    setBox((prev) =>
      prev.left === next.left && prev.top === next.top && prev.width === next.width && prev.height === next.height
        ? prev
        : next,
    );
    const canvas = canvasRef.current;
    const preview = previewRef.current;
    if (!canvas || !preview) return;
    const w = Math.max(1, next.width);
    const h = Math.max(1, next.height);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      preview.width = w;
      preview.height = h;
    }
    setSize({ w, h });
  }, []);

  const resize = useCallback(() => {
    const custom = customRef.current;
    applyBox(custom ? clampBox(custom) : measureDefault());
  }, [applyBox, clampBox, measureDefault]);

  // The slide rectangle the strokes are anchored to. When the slide itself
  // moves or resizes (window resize, rotation, chrome collapsing) the stored
  // strokes are re-anchored so they stay on the same part of the picture.
  const stageRectRef = useRef<Box | null>(null);

  const syncStage = useCallback(() => {
    const next = measureStageBox();
    const prev = stageRectRef.current;
    stageRectRef.current = next;
    if (prev && (prev.left !== next.left || prev.top !== next.top || prev.width !== next.width || prev.height !== next.height)) {
      setStrokes((list) => (list.length ? remapStrokes(list, prev, next) : list));
      setRedoStack((list) => (list.length ? remapStrokes(list, prev, next) : list));
    }
  }, [measureStageBox]);

  useEffect(() => {
    syncStage();
    resize();
    const onChange = () => { syncStage(); resize(); };
    window.addEventListener('resize', onChange);
    window.addEventListener('orientationchange', onChange);
    // Observe the stage instead of polling: no silent frame drift mid-drawing.
    const stage = stageCaptureTarget();
    const ro = stage && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onChange) : null;
    if (stage && ro) ro.observe(stage);
    // Enlarging or closing a picture mounts/unmounts a capture target: re-lock
    // the recording frame onto whatever is now in front, so the export always
    // matches what the audience is looking at.
    let pending = 0;
    const mo = typeof MutationObserver !== 'undefined'
      ? new MutationObserver(() => {
          if (drawingRef.current) return; // never move the frame mid-stroke
          window.clearTimeout(pending);
          pending = window.setTimeout(onChange, 60);
        })
      : null;
    mo?.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-drawing-capture-target', 'style', 'class'] });
    return () => {
      window.clearTimeout(pending);
      mo?.disconnect();
      ro?.disconnect();
      window.removeEventListener('resize', onChange);
      window.removeEventListener('orientationchange', onChange);
    };
  }, [resize, syncStage]);

  /* ---------------------------------------------------- frame move / resize */

  const frameDragRef = useRef<{ mode: string; startX: number; startY: number; base: Box } | null>(null);

  const beginFrame = (mode: string) => (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    frameDragRef.current = { mode, startX: e.clientX, startY: e.clientY, base: box };
  };

  const moveFrame = (e: React.PointerEvent) => {
    const d = frameDragRef.current;
    if (!d) return;
    e.preventDefault();
    e.stopPropagation();
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    const b = { ...d.base };
    if (d.mode === 'move') {
      b.left += dx;
      b.top += dy;
    } else {
      if (d.mode.includes('w')) { b.left += dx; b.width -= dx; }
      if (d.mode.includes('e')) { b.width += dx; }
      if (d.mode.includes('n')) { b.top += dy; b.height -= dy; }
      if (d.mode.includes('s')) { b.height += dy; }
      if (b.width < 120) b.width = 120;
      if (b.height < 120) b.height = 120;
    }
    const next = clampBox(b);
    setCustomBox(next);
    applyBox(next);
  };

  const endFrame = (e: React.PointerEvent) => {
    if (!frameDragRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    frameDragRef.current = null;
  };

  const fitToMedia = useCallback(() => {
    const b = measureMediaBox();
    if (!b) return;
    setCustomBox(b);
    applyBox(b);
  }, [applyBox, measureMediaBox]);

  const fitToStage = useCallback(() => {
    const b = measureStageBox();
    setCustomBox(b);
    applyBox(b);
  }, [applyBox, measureStageBox]);

  const resetFrame = useCallback(() => {
    setCustomBox(null);
    applyBox(measureDefault());
  }, [applyBox, measureDefault]);




  // Committed strokes are the single source of truth — repaint on every change
  // so undo / redo need no snapshot bookkeeping.
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    renderStrokes(ctx, strokes, Number.POSITIVE_INFINITY, 1, { x: box.left, y: box.top });
  }, [strokes, size, box.left, box.top]);

  const undo = useCallback(() => {
    setStrokes((prev) => {
      if (!prev.length) return prev;
      const last = prev[prev.length - 1];
      setRedoStack((r) => [...r, last]);
      return prev.slice(0, -1);
    });
  }, []);

  const redo = useCallback(() => {
    setRedoStack((prev) => {
      if (!prev.length) return prev;
      const next = prev[prev.length - 1];
      setStrokes((s) => [...s, next]);
      return prev.slice(0, -1);
    });
  }, []);

  const clearAll = useCallback(() => {
    setStrokes((prev) => {
      if (prev.length) setRedoStack([]);
      return [];
    });
    const preview = previewRef.current;
    preview?.getContext('2d')?.clearRect(0, 0, preview.width, preview.height);
  }, []);

  // A new slide means the old marks no longer describe anything on screen —
  // keeping them would export strokes over unrelated content.
  const slideKey = `${currentTopic?.title ?? ''}|${currentMedia?.id ?? ''}`;
  const slideKeyRef = useRef(slideKey);
  useEffect(() => {
    if (slideKeyRef.current === slideKey) return;
    slideKeyRef.current = slideKey;
    setStrokes([]);
    setRedoStack([]);
    previewRef.current?.getContext('2d')?.clearRect(0, 0, previewRef.current.width, previewRef.current.height);
  }, [slideKey]);

  /* ------------------------------------------------------------- shortcuts */

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Text fields inside the toolbar and the save dialog always win.
      if (shouldIgnoreShortcut(e)) return;
      if (e.key === 'Escape' && !saveOpen) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        e.stopPropagation();
        setAdjusting((v) => !v);
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        e.stopPropagation();
        if (e.shiftKey) redo(); else undo();
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        e.stopPropagation();
        redo();
      }
    };
    // Hold Alt to reach the presentation underneath (tap a picture to enlarge)
    // without turning the pen off.
    const onAlt = (e: KeyboardEvent) => setAltHeld(e.altKey);
    const onBlur = () => setAltHeld(false);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keydown', onAlt, true);
    window.addEventListener('keyup', onAlt, true);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keydown', onAlt, true);
      window.removeEventListener('keyup', onAlt, true);
      window.removeEventListener('blur', onBlur);
    };
  }, [onClose, undo, redo, saveOpen]);

  /* ----------------------------------------------------------- drawing i/o */

  // Viewport coordinates: strokes are anchored to the slide, not to the
  // recording frame, so moving or resizing the frame re-crops the picture
  // without dragging existing marks across the slide.
  const pointFromEvent = (e: { clientX: number; clientY: number; pointerType?: string; pressure?: number }): Point =>
    e.pointerType === 'pen' && typeof e.pressure === 'number' && e.pressure > 0
      ? { x: e.clientX, y: e.clientY, p: e.pressure }
      : { x: e.clientX, y: e.clientY };

  // Palm rejection: while a stylus is drawing (or was used moments ago),
  // finger/palm contacts are ignored so a resting hand leaves no marks.
  const penActiveRef = useRef<number | null>(null);
  const lastPenAtRef = useRef(0);
  const isPalm = (e: React.PointerEvent) =>
    e.pointerType === 'touch' && (penActiveRef.current != null || Date.now() - lastPenAtRef.current < 600);

  const paintPreview = useCallback((stroke: Stroke | null) => {
    const preview = previewRef.current;
    const ctx = preview?.getContext('2d');
    if (!preview || !ctx) return;
    ctx.clearRect(0, 0, preview.width, preview.height);
    if (stroke) renderStrokes(ctx, [stroke], Number.POSITIVE_INFINITY, 1, { x: boxRef.current.left, y: boxRef.current.top });
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (isPalm(e)) return;
    if (drawingRef.current) return; // a second contact never starts a new stroke
    if (e.pointerType === 'pen') { penActiveRef.current = e.pointerId; lastPenAtRef.current = Date.now(); }
    e.currentTarget.setPointerCapture(e.pointerId);
    const point = pointFromEvent(e);
    drawingRef.current = true;
    // Stylus barrel button / eraser end erases without switching tools.
    const penErase = e.pointerType === 'pen' && (e.buttons & 32) === 32;
    activeRef.current = { tool: penErase ? 'eraser' : tool, color, size: strokeSize, points: [point] };
    strokePointerRef.current = e.pointerId;
    paintPreview(activeRef.current);
  };

  const strokePointerRef = useRef<number | null>(null);

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !activeRef.current) return;
    if (strokePointerRef.current !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.pointerType === 'pen') lastPenAtRef.current = Date.now();
    const stroke = activeRef.current;
    if (stroke.tool === 'arrow') {
      stroke.points = [stroke.points[0], pointFromEvent(e)];
    } else {
      // A stylus reports far more positions than the screen refreshes;
      // keep every one so fast handwriting stays smooth.
      const native = e.nativeEvent as PointerEvent;
      const samples = typeof native.getCoalescedEvents === 'function' ? native.getCoalescedEvents() : [];
      if (samples.length) samples.forEach((s) => stroke.points.push(pointFromEvent(s)));
      else stroke.points.push(pointFromEvent(e));
    }
    paintPreview(stroke);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'pen' && penActiveRef.current === e.pointerId) {
      penActiveRef.current = null;
      lastPenAtRef.current = Date.now();
    }
    if (!drawingRef.current || strokePointerRef.current !== e.pointerId) return;
    strokePointerRef.current = null;
    e.preventDefault();
    e.stopPropagation();
    const stroke = activeRef.current;
    drawingRef.current = false;
    activeRef.current = null;
    paintPreview(null);
    if (stroke && stroke.points.length) {
      setStrokes((prev) => [...prev, stroke]);
      setRedoStack([]);
    }
  };

  /* ------------------------------------------------------------ dock drag */

  const clampPos = useCallback((x: number, y: number) => {
    const el = dockRef.current;
    const w = el?.offsetWidth ?? 64;
    const h = el?.offsetHeight ?? 260;
    return {
      x: Math.min(Math.max(8, x), Math.max(8, window.innerWidth - w - 8)),
      y: Math.min(Math.max(8, y), Math.max(8, window.innerHeight - h - 8)),
    };
  }, []);

  // Default position: bottom-left, clear of the presenter rail and transport.
  useEffect(() => {
    const place = () => {
      setPos((prev) => {
        const el = dockRef.current;
        const h = el?.offsetHeight ?? 300;
        if (!prev) return clampPos(16, window.innerHeight - h - 96);
        return clampPos(prev.x, prev.y);
      });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('orientationchange', place);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('orientationchange', place);
    };
  }, [clampPos, collapsed]);

  const startDrag = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const el = dockRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    dragRef.current = { dx: e.clientX - rect.left, dy: e.clientY - rect.top };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const moveDrag = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    setPos(clampPos(e.clientX - dragRef.current.dx, e.clientY - dragRef.current.dy));
  };

  const endDrag = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    dragRef.current = null;
    setPos((p) => {
      if (p) { try { localStorage.setItem(DOCK_KEY, JSON.stringify(p)); } catch { /* ignore */ } }
      return p;
    });
  };

  const toggleCollapsed = () => {
    setCollapsed((c) => {
      const next = !c;
      try { localStorage.setItem(COLLAPSE_KEY, next ? '1' : '0'); } catch { /* ignore */ }
      return next;
    });
  };

  /* --------------------------------------------------------------- export */

  const tags = useMemo(
    () =>
      [...new Set(
        [currentTopic?.title, currentTopic?.courseTitle, currentMedia?.display_name]
          .filter(Boolean)
          .map((v) => String(v).toLowerCase().trim()),
      )],
    [currentTopic?.title, currentTopic?.courseTitle, currentMedia?.display_name],
  );

  // The slide capture is shared between the save preview and the export, so
  // what the preview shows is exactly what gets written to the file.
  const captureRef = useRef<{ key: string; result: CaptureResult } | null>(null);
  const opaqueBackdrop = backdrop === 'black' || backdrop === 'white';

  const getCapture = useCallback(async (): Promise<CaptureResult> => {
    if (opaqueBackdrop) return { canvas: null, unavailableImages: 0 };
    const b = boxRef.current;
    const key = `${b.left}|${b.top}|${b.width}|${b.height}`;
    if (captureRef.current?.key === key) return captureRef.current.result;
    const result = await captureBackgroundDetailed(b);
    captureRef.current = { key, result };
    return result;
  }, [opaqueBackdrop]);

  // A new frame or a new slide invalidates the cached screenshot.
  useEffect(() => { captureRef.current = null; }, [box.left, box.top, box.width, box.height, slideKey, backdrop]);

  const handleExport = async (choice: DrawingExportChoice) => {
    if (!strokes.length || !choice.formats.length) return;
    setIsSaving(true);
    try {
      // Capture the slide once and reuse it for every requested format.
      // A black/white working canvas means the slide is intentionally hidden.
      const background =
        choice.includeBackground && !opaqueBackdrop ? (await getCapture()).canvas : null;

      // Optional moving background for the replay GIF. Off unless asked for:
      // each frame is a fresh screenshot, so it costs time and file size.
      const backgrounds =
        choice.animateBackground && background && choice.formats.includes('gif-animated')
          ? await captureBackgroundSequence(boxRef.current)
          : null;

      // Letterbox colour around the captured media: light for the normal
      // "keep the slide sharp" mode so exports never read as a dark box.
      const fallbackColor =
        backdrop === 'black' ? '#000000' : backdrop === 'dim' ? '#0b0d18' : '#ffffff';
      for (const format of choice.formats) {
        const { blob, ext } = await buildDrawingBlob({
          strokes,
          width: size.w,
          height: size.h,
          format,
          origin: { x: box.left, y: box.top },
          speed: choice.speed,
          background,
          backgrounds: format === 'gif-animated' ? backgrounds : null,
          fallbackColor,
        });
        const suffix =
          choice.formats.length > 1 && format === 'gif-animated' ? '-replay' : '';
        if (choice.destinations.includes('library') && onSave) {
          await onSave(blob, tags, ext);
        }
        if (choice.destinations.includes('download')) {
          downloadBlob(blob, `${choice.filename}${suffix}.${ext}`);
        }
      }
      setSaveOpen(false);
    } catch (err) {
      console.error('Drawing export failed', err);
    } finally {
      setIsSaving(false);
    }
  };

  /* ----------------------------------------------------------------- view */

  const stopControlEvent = (e: React.PointerEvent | React.MouseEvent | React.WheelEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const runControl = (e: React.PointerEvent, action: () => void | Promise<void>) => {
    stopControlEvent(e);
    void action();
  };

  const tools: Array<{ id: DrawTool; icon: ComponentType<{ className?: string }>; title: string }> = [
    { id: 'pen', icon: Pencil, title: 'Pen' },
    { id: 'highlighter', icon: Highlighter, title: 'Highlighter' },
    { id: 'arrow', icon: ArrowUpRight, title: 'Arrow / callout' },
    { id: 'eraser', icon: Eraser, title: 'Eraser' },
  ];

  const dockStyle = pos ? { left: pos.x, top: pos.y } : { left: 16, bottom: 96 };

  const overlay = (
    <div ref={wrapRef} data-presenter-chrome="1" className="fixed inset-0 z-[10020] pointer-events-none">
      {/* Everything drawable lives inside the recording frame. */}
      <div
        className="absolute"
        style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
      >
        {backdrop !== 'clear' && (
          <div
            aria-hidden
            className={cn(
              'absolute inset-0 pointer-events-none transition-colors',
              BACKDROPS.find((b) => b.id === backdrop)?.className,
            )}
          />
        )}

        {/* Dashed frame so it is obvious what will be captured — draggable by
            its label, resizable from the corner handles. */}
        <div
          className={cn(
            'absolute inset-0 z-30 pointer-events-none rounded-lg transition-opacity',
            adjusting ? 'border border-dashed border-primary/60 opacity-100' : 'opacity-0',
          )}
          data-drawing-toolbar="1"
          aria-hidden={!adjusting}
        >
          <button
            tabIndex={adjusting ? 0 : -1}
            type="button"
            aria-label="Drag to move the recording area"
            title="Drag to move the recording area"
            onPointerDown={beginFrame('move')}
            onPointerMove={moveFrame}
            onPointerUp={endFrame}
            onPointerCancel={endFrame}
            className={cn(
              'absolute -top-3.5 left-1/2 -translate-x-1/2 flex h-6 w-9 items-center justify-center cursor-move touch-none rounded-full bg-primary/80 text-primary-foreground shadow',
              adjusting ? 'pointer-events-auto' : 'pointer-events-none',
            )}
          >
            <GripVertical className="h-3.5 w-3.5 rotate-90" />
          </button>
          {([
            ['nw', '-top-1.5 -left-1.5 cursor-nwse-resize'],
            ['ne', '-top-1.5 -right-1.5 cursor-nesw-resize'],
            ['sw', '-bottom-1.5 -left-1.5 cursor-nesw-resize'],
            ['se', '-bottom-1.5 -right-1.5 cursor-nwse-resize'],
          ] as const).map(([mode, cls]) => (
            <button
              key={mode}
              type="button"
              aria-label={`Resize recording area (${mode})`}
              onPointerDown={beginFrame(mode)}
              onPointerMove={moveFrame}
              onPointerUp={endFrame}
              onPointerCancel={endFrame}
              tabIndex={adjusting ? 0 : -1}
              className={cn(
                'absolute h-4 w-4 touch-none rounded-sm border border-primary bg-background/90 shadow',
                adjusting ? 'pointer-events-auto' : 'pointer-events-none',
                cls,
              )}
            />
          ))}
        </div>


        {!adjusting && (
          <div aria-hidden data-drawing-toolbar="1" className="pointer-events-none absolute inset-0 z-30">
            {['left-0 top-0 border-l border-t', 'right-0 top-0 border-r border-t', 'left-0 bottom-0 border-l border-b', 'right-0 bottom-0 border-r border-b'].map((cls) => (
              <span key={cls} className={cn('absolute h-5 w-5 border-primary/25', cls)} />
            ))}
          </div>
        )}

        <canvas
          ref={canvasRef}
          data-drawing-surface="1"
          className={cn(
            'absolute inset-0 z-10 h-full w-full touch-none select-none overscroll-none cursor-crosshair [-webkit-touch-callout:none]',
            // While the save dialog is open — or while the pen is parked — the
            // overlay must not swallow clicks meant for the presentation.
            saveOpen || passthrough ? 'pointer-events-none' : 'pointer-events-auto',
          )}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        />
        <canvas
          ref={previewRef}
          data-drawing-surface="1"
          className="absolute inset-0 z-20 h-full w-full pointer-events-none"
        />
      </div>


      {/* Movable dock — defaults to the lower left so it never hides behind the
          presenter rail; drag the handle to park it anywhere. */}
      <div
        ref={dockRef}
        data-presenter-chrome="1"
        data-drawing-toolbar="1"
        style={dockStyle}
        className={cn(
          'absolute z-40 pointer-events-auto glass-panel-elevated shadow-2xl select-none',
          'flex flex-col items-center gap-2 rounded-2xl px-1.5 py-2',
          collapsed ? 'w-12' : 'w-[64px] max-h-[calc(100vh-32px)] overflow-y-auto',
        )}
        onPointerUp={stopControlEvent}
        onClick={stopControlEvent}
        onDoubleClick={stopControlEvent}
        onWheel={(e) => e.stopPropagation()}
      >
        <div className="flex w-full items-center justify-between gap-1">
          <button
            type="button"
            title="Drag to move the tools"
            aria-label="Drag to move the drawing tools"
            onPointerDown={startDrag}
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            className="flex h-8 flex-1 cursor-grab items-center justify-center rounded-md text-muted-foreground hover:bg-muted active:cursor-grabbing touch-none"
          >
            <GripVertical className="h-4 w-4" />
          </button>
          <button
            type="button"
            onPointerDown={(e) => runControl(e, toggleCollapsed)}
            className="flex h-8 w-8 items-center justify-center rounded-md hover:bg-muted"
            title={collapsed ? 'Show drawing tools' : 'Collapse drawing tools'}
            aria-label={collapsed ? 'Show drawing tools' : 'Collapse drawing tools'}
          >
            <ChevronsLeftRight className={cn('h-4 w-4 transition-transform', collapsed && 'rotate-90')} />
          </button>
        </div>

        {collapsed ? (
          <button
            type="button"
            onPointerDown={(e) => runControl(e, toggleCollapsed)}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-primary text-primary-foreground"
            title="Drawing tools"
            aria-label="Open drawing tools"
          >
            <Pencil className="h-4 w-4" />
          </button>
        ) : (
          <>
            {/* Park the pen: taps go back to the presentation, so a picture can
                still be enlarged without closing the drawing tools. Hold Alt
                for the same effect momentarily. */}
            <button
              type="button"
              onPointerDown={(e) => runControl(e, () => setInteract((v) => !v))}
              className={cn(
                'flex min-h-[36px] w-full items-center justify-center rounded-md',
                passthrough ? 'bg-primary text-primary-foreground' : 'hover:bg-muted',
              )}
              title={passthrough ? 'Pen parked — tap to draw again' : 'Park the pen (or hold Alt) to tap the slide'}
              aria-label="Park the pen"
              aria-pressed={passthrough}
            >
              <MousePointer2 className="h-4 w-4" />
            </button>

            {/* Backdrop: keep the slide sharp (default), dim it, or wipe to a
                black / white canvas. */}
            <button
              type="button"
              onPointerDown={(e) => runControl(e, cycleBackdrop)}
              className="flex min-h-[36px] w-full items-center justify-center rounded-md hover:bg-muted"
              title={`Background: ${BACKDROPS.find((b) => b.id === backdrop)?.label} — click to change`}
              aria-label="Change drawing background"
            >
              <span
                className={cn(
                  'h-5 w-5 rounded-md border',
                  backdrop === 'clear' && 'border-primary bg-transparent',
                  backdrop === 'dim' && 'border-border bg-black/40',
                  backdrop === 'black' && 'border-border bg-black',
                  backdrop === 'white' && 'border-border bg-white',
                )}
              />
            </button>

            {/* Recording frame helpers — hidden behind an explicit toggle so
                the audience never sees an editing frame over the slide. */}
            <button
              type="button"
              onPointerDown={(e) => runControl(e, () => setAdjusting((v) => !v))}
              className={cn(
                'flex min-h-[36px] w-full items-center justify-center rounded-md',
                adjusting ? 'bg-primary text-primary-foreground' : 'hover:bg-muted',
              )}
              title="Adjust recording area (F)"
              aria-label="Adjust recording area"
              aria-pressed={adjusting}
            >
              <Frame className="h-4 w-4" />
            </button>

            {adjusting && (
            <div className="grid w-full grid-cols-3 gap-1 rounded-lg bg-muted/50 p-1">
              <button
                type="button"
                onPointerDown={(e) => runControl(e, fitToMedia)}
                className="flex min-h-[32px] items-center justify-center rounded-md hover:bg-muted"
                title="Fit recording area to the image"
                aria-label="Fit recording area to the image"
              >
                <Crop className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onPointerDown={(e) => runControl(e, fitToStage)}
                className="flex min-h-[32px] items-center justify-center rounded-md hover:bg-muted"
                title="Fit recording area to the whole slide"
                aria-label="Fit recording area to the whole slide"
              >
                <Maximize className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onPointerDown={(e) => runControl(e, resetFrame)}
                className="flex min-h-[32px] items-center justify-center rounded-md hover:bg-muted"
                title="Reset recording area"
                aria-label="Reset recording area"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>
            )}



            <div className="grid w-full grid-cols-1 gap-1 rounded-lg bg-muted/50 p-1">
              {tools.map(({ id, icon: Icon, title }) => (
                <button
                  key={id}
                  type="button"
                  onPointerDown={(e) => runControl(e, () => setTool(id))}
                  className={cn(
                    'flex min-h-[40px] items-center justify-center rounded-md transition-colors',
                    tool === id ? 'bg-primary text-primary-foreground' : 'hover:bg-muted',
                  )}
                  title={title}
                  aria-label={title}
                  aria-pressed={tool === id}
                >
                  <Icon className="h-4 w-4" />
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-1">
              {COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onPointerDown={(e) => runControl(e, () => setColor(c))}
                  className={cn(
                    'h-6 w-6 rounded-full border-2 transition-transform hover:scale-110',
                    color === c ? 'border-primary ring-2 ring-primary/40' : 'border-border',
                  )}
                  style={{ backgroundColor: c }}
                  title={c}
                  aria-label={`Use ${c}`}
                />
              ))}
            </div>

            <div className="grid w-full grid-cols-2 gap-1 rounded-lg bg-muted/50 p-1">
              {STROKE_SIZES.map((s) => (
                <button
                  key={s}
                  type="button"
                  onPointerDown={(e) => runControl(e, () => setStrokeSize(s))}
                  className={cn(
                    'flex min-h-[32px] items-center justify-center rounded-md',
                    strokeSize === s ? 'bg-primary text-primary-foreground' : 'hover:bg-muted',
                  )}
                  title={`${s}px`}
                  aria-label={`${s}px stroke`}
                >
                  <span className="rounded-full bg-current" style={{ width: s + 2, height: s + 2 }} />
                </button>
              ))}
            </div>

            <div className="grid w-full grid-cols-2 gap-1">
              <button
                type="button"
                onPointerDown={(e) => runControl(e, undo)}
                disabled={!strokes.length}
                className="flex min-h-[36px] items-center justify-center rounded-md hover:bg-muted disabled:opacity-40"
                title="Undo (Ctrl+Z)"
                aria-label="Undo"
              >
                <Undo2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onPointerDown={(e) => runControl(e, redo)}
                disabled={!redoStack.length}
                className="flex min-h-[36px] items-center justify-center rounded-md hover:bg-muted disabled:opacity-40"
                title="Redo (Ctrl+Shift+Z)"
                aria-label="Redo"
              >
                <Redo2 className="h-4 w-4" />
              </button>
            </div>

            <button
              type="button"
              onPointerDown={(e) => runControl(e, clearAll)}
              className="flex min-h-[36px] w-full items-center justify-center rounded-md hover:bg-muted"
              title="Clear annotation"
              aria-label="Clear annotation"
            >
              <Trash2 className="h-4 w-4" />
            </button>

            <button
              type="button"
              onPointerDown={(e) => runControl(e, () => setSaveOpen(true))}
              disabled={!strokes.length}
              className="flex min-h-[40px] w-full items-center justify-center rounded-md bg-primary text-primary-foreground disabled:opacity-40"
              title="Save as image or GIF"
              aria-label="Save as image or GIF"
            >
              <Save className="h-4 w-4" />
            </button>

            <button
              type="button"
              onPointerDown={(e) => runControl(e, onClose)}
              className="flex min-h-[36px] w-full items-center justify-center rounded-md hover:bg-muted"
              title="Close drawing (Esc)"
              aria-label="Close drawing"
            >
              <X className="h-4 w-4" />
            </button>
          </>
        )}
      </div>

      <DrawingSaveDialog
        open={saveOpen}
        onOpenChange={setSaveOpen}
        canSaveToLibrary={!!onSave}
        busy={isSaving}
        strokes={strokes}
        width={size.w}
        height={size.h}
        origin={{ x: box.left, y: box.top }}
        getBackground={getCapture}
        backgroundAvailable={!opaqueBackdrop}
        fallbackColor={backdrop === 'black' ? '#000000' : backdrop === 'dim' ? '#0b0d18' : '#ffffff'}
        defaultName={`drawing-${(currentTopic?.title || 'slide').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${Date.now()}`}
        onExport={handleExport}
      />
    </div>
  );

  // Transformed ancestors (framer-motion stages, scaled canvases) turn a
  // `fixed` child into a transform-relative one, which shifted every stroke
  // away from the cursor. Rendering into <body> keeps viewport coordinates true.
  return typeof document === 'undefined' ? overlay : createPortal(overlay, document.body);
}
