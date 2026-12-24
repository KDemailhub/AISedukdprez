import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Course, Topic } from '@/hooks/useCourses';
import { useCourseCanvas } from '@/hooks/useCourseCanvas';
import { useTopicFrames, type TopicFrame } from '@/hooks/useTopicFrames';
import { useTopicSubframes } from '@/hooks/useTopicSubframes';
import { useFreeFrames } from '@/hooks/useFreeFrames';
import { usePresentationSteps } from '@/hooks/usePresentationSteps';
import { ResizeHandles } from './ResizeHandles';
import { useMedia } from '@/hooks/useMedia';
import { useSignedUrls } from '@/hooks/useSignedMediaUrl';
import { canonicalMediaUrl } from '@/lib/mediaUrl';
import { Sparkles, HelpCircle, ZoomIn, ZoomOut, Maximize2, Play, Image as ImageIcon, Upload, Settings2, Eye, EyeOff, Crosshair, Trash2, Plus, GripVertical, PictureInPicture2, Hand, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToastContext } from '@/hooks/useToast.tsx';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { supabase } from '@/integrations/supabase/client';
import { getAdminName, getLicenseFromSession } from '@/lib/license';
import { exportCanvasBundle } from '@/lib/canvasExport';
import { OfflineExportDialog } from './OfflineExportDialog';
import { shouldIgnoreShortcut } from '@/lib/keyboard';

const BG_SWATCHES = ['#0a0a0a', '#111827', '#1e1b4b', '#0f172a', '#450a0a', '#052e16', '#3f3f46', '#ffffff'];
const FRAME_BG_SWATCHES = ['transparent', '#ffffff', '#0a0a0a', '#1e293b', '#7c3aed', '#0f766e', '#b91c1c', '#f59e0b'];

/**
 * Always-visible pan dots (center + 4 edges). Dragging any of them starts a
 * pan gesture immediately — no need to toggle the hand tool first. Rendered
 * as an overlay inside the viewport so pointer events stay attached to the
 * canvas element that handles pan math.
 */
function PanHandles({ onPanStart }: { onPanStart: (e: React.PointerEvent) => void }) {
  const start = (e: React.PointerEvent) => {
    e.stopPropagation();
    onPanStart(e);
  };
  const dot = 'h-4 w-4 rounded-full bg-primary/70 hover:bg-primary ring-2 ring-background shadow-lg pointer-events-auto';
  const wrap = 'absolute z-10 flex items-center justify-center';
  const cursor = { cursor: 'grab', touchAction: 'none' as const };
  return (
    <div className="absolute inset-0 pointer-events-none z-10">
      <div className={`${wrap} top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2`}>
        <button onPointerDown={start} className={`${dot} h-5 w-5`} style={cursor} title="Drag to pan the canvas" aria-label="Pan canvas" />
      </div>
      <div className={`${wrap} top-3 left-1/2 -translate-x-1/2`}>
        <button onPointerDown={start} className={dot} style={cursor} title="Drag to pan" aria-label="Pan canvas" />
      </div>
      <div className={`${wrap} bottom-3 left-1/2 -translate-x-1/2`}>
        <button onPointerDown={start} className={dot} style={cursor} title="Drag to pan" aria-label="Pan canvas" />
      </div>
      <div className={`${wrap} left-3 top-1/2 -translate-y-1/2`}>
        <button onPointerDown={start} className={dot} style={cursor} title="Drag to pan" aria-label="Pan canvas" />
      </div>
      <div className={`${wrap} right-3 top-1/2 -translate-y-1/2`}>
        <button onPointerDown={start} className={dot} style={cursor} title="Drag to pan" aria-label="Pan canvas" />
      </div>
    </div>
  );
}

interface CanvasEditorProps {
  course: Course;
  onPresent?: () => void;
}

/**
 * Prezi-style canvas editor. Renders every topic in the course as a "frame"
 * card positioned on an infinite virtual canvas. Editors can pan (space+drag),
 * zoom (wheel/pinch), and drag frames to reposition. The path panel on the
 * right shows presentation order.
 */
export function CanvasEditor({ course, onPresent }: CanvasEditorProps) {
  const { addToast } = useToastContext();
  const { canvas, loading: canvasLoading, enableCanvas, updateCanvas } = useCourseCanvas(course.id);
  const topicIds = useMemo(() => (course.topics || []).map((t) => t.id), [course.topics]);
  const { frames, ensureFrames, updateFrame, DEFAULT_CANVAS_W, DEFAULT_CANVAS_H } =
    useTopicFrames(course.id, topicIds);
  const { addSubframe, updateSubframe, deleteSubframe, forTopic: subframesForTopic } = useTopicSubframes(course.id);
  const { freeFrames, addFreeFrame, updateFreeFrame, deleteFreeFrame } = useFreeFrames(course.id);
  const { steps, loading: stepsLoading, addStep, updateStep, deleteStep, deleteStepsByRef, reorderSteps, seedFromTopicFrames } = usePresentationSteps(course.id);
  const { mediaItems, getMediaForTopic } = useMedia();
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<{ loaded: number; total: number; message?: string } | null>(null);

  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const handleOfflineExport = useCallback(async (includeWatermark: boolean) => {
    if (exporting) return;
    setExporting(true);
    setExportProgress({ loaded: 0, total: 1, message: 'Starting…' });
    try {
      await exportCanvasBundle({
        course,
        allMedia: mediaItems,
        getMediaForTopic,
        includeWatermark,
        onProgress: (p) => setExportProgress({ loaded: p.loaded, total: p.total, message: p.message }),
      });
      addToast('Offline bundle ready — unzip and open index.html', 'success');
    } catch (err: any) {
      console.error('[CanvasEditor] offline export failed', err);
      addToast(`Export failed: ${err?.message || 'Could not build offline bundle'}`, 'error');
    } finally {
      setExporting(false);
      setExportProgress(null);
    }
  }, [exporting, course, mediaItems, getMediaForTopic, addToast]);
  const imageLibrary = useMemo(
    () => mediaItems.filter((m) => m.type === 'image').slice(0, 60),
    [mediaItems]
  );
  const [bgTarget, setBgTarget] = useState<null | { kind: 'canvas' } | { kind: 'frame'; frameId: string }>(null);
  const [bgOpen, setBgOpen] = useState(false);
  const [customColor, setCustomColor] = useState('#0a0a0a');
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [transparentCards, setTransparentCards] = useState<boolean>(() => {
    try { return localStorage.getItem('inkd-canvas-transparent') === '1'; } catch { return false; }
  });

  const viewportRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ scale: 0.2, tx: 0, ty: 0 });
  const [panMode, setPanMode] = useState(false);
  const [canvasViewRotation, setCanvasViewRotation] = useState<number>(() => {
    try { return Number(localStorage.getItem(`inkd-canvas-rotation-${course.id}`) || 0); } catch { return 0; }
  });
  const [dragging, setDragging] = useState<null | { frameId: string; startX: number; startY: number; origX: number; origY: number }>(null);
  const [panning, setPanning] = useState<null | { startX: number; startY: number; origTx: number; origTy: number }>(null);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [frameSettingsOpen, setFrameSettingsOpen] = useState<string | null>(null);
  const [selectedFrameId, setSelectedFrameId] = useState<string | null>(null);
  const [selectedFrameIds, setSelectedFrameIds] = useState<Set<string>>(new Set());
  const [selectedSubframeId, setSelectedSubframeId] = useState<string | null>(null);
  const [selectedFreeFrameId, setSelectedFreeFrameId] = useState<string | null>(null);
  const [dragStep, setDragStep] = useState<number | null>(null);
  const [canvasBgNatural, setCanvasBgNatural] = useState<number | null>(null);

  // Auto-create canvas + frames once initial load settles without a row
  useEffect(() => {
    if (canvasLoading || canvas) return;
    void enableCanvas();
  }, [canvasLoading, canvas, enableCanvas]);

  useEffect(() => {
    if (canvas) {
      ensureFrames();
    }
  }, [canvas, topicIds.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // Seed the cinematic path from existing topic frames on first load.
  // `!stepsLoading` matters: steps is [] while the first fetch is in flight,
  // and seeding on that empty array is what created duplicate paths before.
  useEffect(() => {
    if (canvas && !stepsLoading && frames.length > 0 && steps.length === 0) {
      seedFromTopicFrames(frames);
    }
  }, [canvas, stepsLoading, frames, steps.length, seedFromTopicFrames]);


  useEffect(() => {
    try { localStorage.setItem(`inkd-canvas-rotation-${course.id}`, String(canvasViewRotation)); } catch {}
  }, [canvasViewRotation, course.id]);

  // Space bar toggles pan mode
  useEffect(() => {
    const dn = (e: KeyboardEvent) => {
      if (shouldIgnoreShortcut(e)) return;
      if (e.code === 'Space' && !e.repeat) setSpaceHeld(true);
      if ((e.key === '0' || e.code === 'Digit0') && (e.shiftKey)) {
        e.preventDefault();
        fitAll();
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpaceHeld(false);
    };
    window.addEventListener('keydown', dn);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', dn);
      window.removeEventListener('keyup', up);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const canvasW = canvas?.width ?? DEFAULT_CANVAS_W;
  const canvasH = canvas?.height ?? DEFAULT_CANVAS_H;
  const canvasBgTile = useMemo(() => {
    const density = Math.max(1, Math.sqrt(Math.max(1, frames.length)));
    const base = Math.sqrt(canvasW * canvasH) / (density * 0.64);
    if (canvasBgNatural) return Math.round(Math.max(320, Math.min(canvasBgNatural, base, 2600)));
    return Math.round(Math.max(640, Math.min(2600, base)));
  }, [canvasW, canvasH, frames.length, canvasBgNatural]);

  // Stored backgrounds live in the private bucket; sign them for display.
  const bgAddresses = useMemo(
    () => [canvas?.background_url, ...frames.map((f) => f.background_url)],
    [canvas?.background_url, frames],
  );
  const resolveBg = useSignedUrls(bgAddresses);
  const canvasBg = resolveBg(canvas?.background_url);

  useEffect(() => {
    const url = canvasBg;
    setCanvasBgNatural(null);
    if (!url) return;
    const img = new Image();
    img.onload = () => setCanvasBgNatural(Math.max(img.naturalWidth || 0, img.naturalHeight || 0) || null);
    img.src = url;
  }, [canvasBg]);

  const framesByTopic = useMemo(() => {
    const m = new Map<string, TopicFrame>();
    frames.forEach((f) => m.set(f.topic_id, f));
    return m;
  }, [frames]);

  // Presentation path items resolved to their targets (topic frame / subframe / free frame)
  const resolvedPath = useMemo(() => {
    const topics = course.topics || [];
    return steps
      .slice()
      .sort((a, b) => a.step_index - b.step_index)
      .map((s) => {
        if (s.kind === 'topic') {
          const frame = frames.find((f) => f.id === s.ref_id);
          if (!frame) return null;
          const topic = topics.find((t) => t.id === frame.topic_id);
          return { step: s, label: s.label || topic?.title || 'Topic' };
        }
        if (s.kind === 'subframe') {
          const sf = subframesForTopic('').concat(); // eslint-disable-line
          // We can't easily look up by id here; walk all topic ids:
          for (const t of topics) {
            const found = subframesForTopic(t.id).find((x) => x.id === s.ref_id);
            if (found) return { step: s, label: s.label || found.label || `${t.title} — sub-frame` };
          }
          return null;
        }
        const ff = freeFrames.find((f) => f.id === s.ref_id);
        if (!ff) return null;
        return { step: s, label: s.label || ff.label || 'Free frame' };
      })
      .filter(Boolean) as { step: typeof steps[number]; label: string }[];
  }, [steps, frames, freeFrames, course.topics, subframesForTopic]);

  const zoom = useCallback((delta: number, cx?: number, cy?: number) => {
    setView((v) => {
      const newScale = Math.max(0.05, Math.min(2, v.scale * (1 + delta)));
      if (cx == null || cy == null) return { ...v, scale: newScale };
      // zoom toward pointer
      const factor = newScale / v.scale;
      return {
        scale: newScale,
        tx: cx - (cx - v.tx) * factor,
        ty: cy - (cy - v.ty) * factor,
      };
    });
  }, []);

  const onWheel = useCallback(
    (e: React.WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const rect = viewportRef.current?.getBoundingClientRect();
        const cx = e.clientX - (rect?.left ?? 0);
        const cy = e.clientY - (rect?.top ?? 0);
        zoom(-e.deltaY * 0.002, cx, cy);
      } else {
        setView((v) => ({ ...v, tx: v.tx - e.deltaX, ty: v.ty - e.deltaY }));
      }
    },
    [zoom]
  );

  /**
   * Pointer (mouse + touch + pen) driven pan/drag.
   *
   * These were mouse-only, which meant nothing on the canvas could be moved
   * with a finger. Pointer events cover mouse identically, so desktop
   * behaviour is unchanged, while touch now works. Two-finger gestures are
   * tracked separately for pinch-zoom / pan.
   */
  const activePointers = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<null | { dist: number; cx: number; cy: number }>(null);

  const pointersCenterDist = () => {
    const pts = [...activePointers.current.values()];
    if (pts.length < 2) return null;
    const [a, b] = pts;
    return {
      dist: Math.hypot(a.x - b.x, a.y - b.y),
      cx: (a.x + b.x) / 2,
      cy: (a.y + b.y) / 2,
    };
  };

  const onCanvasPointerDown = (e: React.PointerEvent) => {
    activePointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePointers.current.size === 2) {
      // Second finger down: switch from drag/pan to pinch.
      setDragging(null);
      setPanning(null);
      pinchRef.current = pointersCenterDist();
      return;
    }
    // A finger on empty canvas pans; a stylus is kept for precise selecting
    // and moving, so pen and hand can work together on an iPad.
    const touchPan = e.pointerType === 'touch';
    if (panMode || spaceHeld || e.button === 1 || touchPan) {
      setPanning({ startX: e.clientX, startY: e.clientY, origTx: view.tx, origTy: view.ty });
    }
  };

  const onCanvasPointerMove = (e: React.PointerEvent) => {
    if (activePointers.current.has(e.pointerId)) {
      activePointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    if (activePointers.current.size >= 2) {
      const now = pointersCenterDist();
      const prev = pinchRef.current;
      if (now && prev && prev.dist > 0) {
        const rect = viewportRef.current?.getBoundingClientRect();
        const cx = now.cx - (rect?.left ?? 0);
        const cy = now.cy - (rect?.top ?? 0);
        zoom(now.dist / prev.dist - 1, cx, cy);
        pinchRef.current = now;
      }
      return;
    }
    if (panning) {
      setView((v) => ({
        ...v,
        tx: panning.origTx + (e.clientX - panning.startX),
        ty: panning.origTy + (e.clientY - panning.startY),
      }));
    } else if (dragging) {
      const dx = (e.clientX - dragging.startX) / view.scale;
      const dy = (e.clientY - dragging.startY) / view.scale;
      // Live update local frame position (optimistic; write on pointer up)
      const f = frames.find((x) => x.id === dragging.frameId);
      if (f) {
        f.x = dragging.origX + dx;
        f.y = dragging.origY + dy;
      }
      // trigger a re-render
      setView((v) => ({ ...v }));
    }
  };

  const onCanvasPointerUp = async (e?: React.PointerEvent) => {
    if (e) activePointers.current.delete(e.pointerId);
    if (activePointers.current.size < 2) pinchRef.current = null;
    if (dragging) {
      const f = frames.find((x) => x.id === dragging.frameId);
      if (f) {
        await updateFrame(f.id, { x: f.x, y: f.y });
        // Auto-nest disabled — accidental overlaps were silently stacking
        // duplicate topic cards in Cinematic. Nesting is authored explicitly
        // via the Cinematic Path sidebar tree instead.
      }
    }
    if (panning) {
      await updateCanvas({ editor_pan_x: view.tx, editor_pan_y: view.ty, editor_zoom: view.scale, editor_rotation: canvasViewRotation });
    }
    setDragging(null);
    setPanning(null);
  };


  const fitAll = (persist = true) => {
    if (!viewportRef.current || frames.length === 0) return;
    const rect = viewportRef.current.getBoundingClientRect();
    const scale = Math.min(rect.width / canvasW, rect.height / canvasH) * 0.9;
    const next = {
      scale,
      tx: rect.width / 2 - (canvasW / 2) * scale,
      ty: rect.height / 2 - (canvasH / 2) * scale,
    };
    setView(next);
    if (persist) updateCanvas({ editor_pan_x: next.tx, editor_pan_y: next.ty, editor_zoom: next.scale, editor_rotation: canvasViewRotation });
  };

  useEffect(() => {
    if (!canvas) return;
    if (typeof canvas.editor_zoom === 'number') {
      setView({
        scale: canvas.editor_zoom || 0.2,
        tx: canvas.editor_pan_x ?? 0,
        ty: canvas.editor_pan_y ?? 0,
      });
      setCanvasViewRotation(canvas.editor_rotation ?? 0);
      return;
    }
    fitAll(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvas?.id, canvasW, canvasH]);

  // Canvas-level rotation removed — rotation is now per-frame.
  // The saved `editor_rotation` on `course_canvases` is still honored on load
  // for backwards-compat but is no longer editable from the toolbar.
  void setCanvasViewRotation;

  const movePathStep = (fromIdx: number, toIdx: number) => {
    if (fromIdx < 0 || toIdx < 0 || fromIdx >= resolvedPath.length || toIdx >= resolvedPath.length) return;
    const next = resolvedPath.map((p) => p.step.id);
    const [item] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, item);
    reorderSteps(next);
  };

  const addTopicStep = async (frameId: string) => {
    await addStep('topic', frameId);
    addToast('Topic added to path', 'success');
  };
  const addSubframeStep = async (subId: string, label?: string) => {
    await addStep('subframe', subId, { label });
  };
  const addFreeFrameStep = async () => {
    if (!viewportRef.current) return;
    const rect = viewportRef.current.getBoundingClientRect();
    const centerX = (rect.width / 2 - view.tx) / view.scale;
    const centerY = (rect.height / 2 - view.ty) / view.scale;
    const w = 1600, h = 900;
    const ff = await addFreeFrame({ x: centerX - w / 2, y: centerY - h / 2, width: w, height: h });
    if (ff) {
      await addStep('free', ff.id, { label: 'Free frame' });
      setSelectedFreeFrameId(ff.id);
      addToast('Free frame added — drag on canvas to reposition', 'success');
    }
  };

  const openCanvasBg = () => { setBgTarget({ kind: 'canvas' }); setBgOpen(true); };
  const openFrameBg = (frameId: string) => { setBgTarget({ kind: 'frame', frameId }); setBgOpen(true); };
  const applyBgImage = async (rawUrl: string | null) => {
    if (!bgTarget) return;
    // Store the stable address, never an expiring signed link.
    const url = canonicalMediaUrl(rawUrl);
    if (bgTarget.kind === 'canvas') {
      await updateCanvas({ background_url: url, background_color: url ? null : canvas?.background_color ?? null });
      addToast(url ? 'Canvas background updated' : 'Canvas background cleared', 'success');
    } else {
      await updateFrame(bgTarget.frameId, { background_url: url });
      addToast(url ? 'Frame background updated' : 'Frame background cleared', 'success');
    }
    setBgOpen(false);
  };
  const applyBgColor = async (color: string) => {
    if (!bgTarget) return;
    if (bgTarget.kind === 'canvas') {
      await updateCanvas({ background_url: null, background_color: color });
      addToast('Canvas background updated', 'success');
    } else {
      await updateFrame(bgTarget.frameId, { background_url: null, background_color: color });
      addToast('Slide background updated', 'success');
    }
    setBgOpen(false);
  };

  const selectedFrames = useMemo(
    () => frames.filter((frame) => selectedFrameIds.has(frame.id)),
    [frames, selectedFrameIds],
  );

  const toggleFrameSelection = (frameId: string) => {
    setSelectedFrameIds(prev => {
      const next = new Set(prev);
      next.has(frameId) ? next.delete(frameId) : next.add(frameId);
      return next;
    });
  };

  const applyFrameStyleTo = async (source: TopicFrame, target: 'selected' | 'all') => {
    const targets = target === 'all'
      ? frames.filter((frame) => frame.id !== source.id)
      : selectedFrames.filter((frame) => frame.id !== source.id);
    if (targets.length === 0) {
      addToast(target === 'all' ? 'No other slides to update' : 'Select other slides first', 'info');
      return;
    }
    const updates = {
      background_url: source.background_url ?? null,
      background_color: source.background_color ?? null,
      opacity: typeof source.opacity === 'number' ? source.opacity : 1,
      transparent_card: !!source.transparent_card,
    };
    await Promise.all(targets.map((frame) => updateFrame(frame.id, updates)));
    addToast(`Slide settings applied to ${targets.length} slide${targets.length === 1 ? '' : 's'}`, 'success');
  };

  const applyBulkFrameOpacity = async (opacity: number) => {
    if (selectedFrames.length === 0) return;
    await Promise.all(selectedFrames.map((frame) => updateFrame(frame.id, { opacity })));
    addToast(`Opacity applied to ${selectedFrames.length} slide${selectedFrames.length === 1 ? '' : 's'}`, 'success');
  };

  const stopPanelPointer = (e: React.MouseEvent | React.PointerEvent) => {
    e.stopPropagation();
  };

  /** Capture the current viewport center + zoom as a sub-frame for `topicId`. */
  const captureSubframe = useCallback(async (topicId: string) => {
    if (!viewportRef.current) return;
    const rect = viewportRef.current.getBoundingClientRect();
    const centerX = (rect.width / 2 - view.tx) / view.scale;
    const centerY = (rect.height / 2 - view.ty) / view.scale;
    const w = 1200, h = 700;
    const x = centerX - w / 2;
    const y = centerY - h / 2;
    const sf = await addSubframe(topicId, { x, y, width: w, height: h, zoom: 1 });
    if (sf) {
      await addStep('subframe', sf.id);
      setSelectedSubframeId(sf.id);
      addToast('Sub-frame captured — drag/resize on canvas', 'success');
    }
  }, [view, addSubframe, addStep, addToast]);

  const toggleTransparent = () => {
    setTransparentCards((v) => {
      const nv = !v;
      try { localStorage.setItem('inkd-canvas-transparent', nv ? '1' : '0'); } catch {}
      return nv;
    });
  };

  const handleUpload = async (file: File) => {
    if (!file) return;
    setUploading(true);
    try {
      const { optimizeUploadFile } = await import('@/lib/mediaOptimize');
      const { file: prepared } = await optimizeUploadFile(file, {
        maxDimension: 2560,
        quality: 0.86,
        minBytesToOptimize: 450_000,
      });
      const tenant = getAdminName(getLicenseFromSession()) || 'inkd';
      const { data: userRes } = await supabase.auth.getUser();
      const uid = userRes.user?.id || 'anon';
      const ext = prepared.name.split('.').pop() || 'jpg';
      const path = `${tenant}/${uid}/canvas-bg/${Date.now()}.${ext}`;
      const { data: upData, error: upErr } = await supabase.storage
        .from('media')
        .upload(path, prepared, { upsert: true, contentType: prepared.type || undefined });
      if (upErr) throw upErr;
      if ((upData as any)?.signedUrl) {
        const { primeSignedMediaUrl } = await import('@/lib/mediaUrl');
        primeSignedMediaUrl(path, (upData as any).signedUrl);
      }
      const { data: pub } = supabase.storage.from('media').getPublicUrl(path);
      await applyBgImage(pub.publicUrl);
    } catch (err: any) {
      console.error('[CanvasEditor] upload failed', err);
      addToast('Upload failed: ' + (err?.message || 'unknown error'), 'error');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="flex-1 flex overflow-hidden">
      {/* Canvas viewport */}
      <div
        ref={viewportRef}
        className="relative flex-1 overflow-hidden bg-[hsl(var(--muted))] select-none"
        style={{
          cursor: panning ? 'grabbing' : (panMode || spaceHeld) ? 'grab' : 'default',
          // The canvas owns every gesture inside it (pan / pinch / frame drag),
          // so the browser must not steal them for page scroll on touch.
          touchAction: 'none',
          backgroundImage:
            'radial-gradient(circle, hsl(var(--border)) 1px, transparent 1px)',
          backgroundSize: '24px 24px',
        }}

        onWheel={onWheel}
        onPointerDown={onCanvasPointerDown}
        onPointerMove={onCanvasPointerMove}
        onPointerUp={onCanvasPointerUp}
        onPointerCancel={onCanvasPointerUp}
      >
        {selectedFrames.length > 0 && (
          <div className="absolute left-4 top-16 z-20 flex flex-wrap items-center gap-2 rounded-lg border border-border/60 bg-background/90 px-3 py-2 text-xs shadow-lg backdrop-blur">
            <span className="font-medium">{selectedFrames.length} slide{selectedFrames.length === 1 ? '' : 's'} selected</span>
            <button onClick={() => applyBulkFrameOpacity(1)} className="rounded bg-muted px-2 py-1 hover:bg-muted/80">100%</button>
            <button onClick={() => applyBulkFrameOpacity(0.8)} className="rounded bg-muted px-2 py-1 hover:bg-muted/80">80%</button>
            <button onClick={() => applyBulkFrameOpacity(0.6)} className="rounded bg-muted px-2 py-1 hover:bg-muted/80">60%</button>
            <button onClick={() => setSelectedFrameIds(new Set())} className="text-muted-foreground hover:text-foreground">Clear</button>
          </div>
        )}
        {/* World */}
        <div
          className="absolute origin-top-left"
          style={{
            width: canvasW,
            height: canvasH,
            transform: `translate(${view.tx}px, ${view.ty}px) rotate(${canvasViewRotation}deg) scale(${view.scale})`,
            transformOrigin: '0 0',
            background: canvas?.background_color || '#0a0a0a',
            imageRendering: 'auto' as any,
          }}
        >
          {canvasBg && (
            <div
              aria-hidden
              className="absolute inset-0 pointer-events-none"
              style={{
                backgroundImage: `url(${canvasBg})`,
                backgroundRepeat: 'repeat',
                backgroundPosition: 'center',
                backgroundSize: `${canvasBgTile}px auto`,
                filter: 'saturate(1.08) brightness(0.82)',
                opacity: 0.92,
              }}
            />
          )}
          {/* Grain + vignette overlay to mask pixelation when the canvas
              background is zoomed far out. The actual image is tiled at a
              bounded texture size instead of stretched across the full world. */}
          {canvas?.background_url && (
            <div
              aria-hidden
              className="absolute inset-0 pointer-events-none"
              style={{
                backgroundImage:
                  "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='220' height='220'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/></filter><rect width='100%' height='100%' filter='url(%23n)' opacity='0.55'/></svg>\"), radial-gradient(ellipse at center, transparent 0%, transparent 55%, rgba(0,0,0,0.45) 100%)",
                backgroundSize: '220px 220px, cover',
                mixBlendMode: 'overlay',
                opacity: 0.35,
              }}
            />
          )}
          {/* Frames */}
          {(course.topics || []).map((topic) => {
            const frame = framesByTopic.get(topic.id);
            if (!frame) return null;
            const w = (frame.width || 1600) * frame.zoom;
            const h = (frame.height || 900) * frame.zoom;
            const pathIndex = resolvedPath.findIndex((p) => p.step.kind === 'topic' && p.step.ref_id === frame.id) + 1;
            const topicMedia = getMediaForTopic(topic.id).slice(0, 6);
            const frameOpacity = typeof frame.opacity === 'number' ? frame.opacity : 1;
            const isTransparent = frame.transparent_card || frame.background_color === 'transparent';
            const controlScale = Math.min(8, Math.max(0.75, 1 / Math.max(view.scale, 0.01)));
            const frameBgUrl = resolveBg(frame.background_url);
            const frameBg = frameBgUrl
              ? `center/cover no-repeat url(${frameBgUrl})`
              : isTransparent
                ? 'transparent'
                : (frame.background_color || (transparentCards ? 'hsl(var(--background) / 0.15)' : 'hsl(var(--background) / 0.95)'));
            return (
              <div
                key={topic.id}
                className={`absolute rounded-2xl shadow-2xl group ${selectedFrameId === frame.id || frameSettingsOpen === frame.id ? 'ring-4 ring-primary/70' : 'ring-2 ring-primary/45'}`}
                style={{
                  left: frame.x,
                  top: frame.y,
                  width: w,
                  height: h,
                  transform: `rotate(${frame.rotation}deg)`,
                  transformOrigin: 'center',
                  opacity: frame.hidden ? 0.45 : 1,
                  zIndex: selectedFrameId === frame.id || frameSettingsOpen === frame.id ? 20 : 1,
                }}
                onPointerDown={(e) => { e.stopPropagation(); setSelectedFrameId(frame.id); }}
              >
                {selectedFrameId === frame.id && (
                  <ResizeHandles
                    worldPerScreen={1 / Math.max(view.scale, 0.001)}
                    x={frame.x} y={frame.y} width={w} height={h}
                    minWidth={400} minHeight={240}
                    onResize={(next) => {
                      // Live update: mutate frame directly and force render
                      frame.x = next.x; frame.y = next.y;
                      frame.width = Math.round(next.width / frame.zoom);
                      frame.height = Math.round(next.height / frame.zoom);
                      setView((v) => ({ ...v }));
                    }}
                    onCommit={(final) => {
                      updateFrame(frame.id, {
                        x: final.x, y: final.y,
                        width: Math.round(final.width / frame.zoom),
                        height: Math.round(final.height / frame.zoom),
                      });
                    }}
                    rotation={frame.rotation}
                    onRotate={(deg) => { frame.rotation = deg; setView((v) => ({ ...v })); }}
                    onRotateCommit={(deg) => updateFrame(frame.id, { rotation: deg })}
                  />
                )}
                <div className="absolute inset-0 rounded-2xl overflow-hidden">
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{
                      background: frameBg,
                      opacity: frameOpacity,
                      backdropFilter: (isTransparent || transparentCards) && !frame.background_url ? 'blur(4px)' : undefined,
                    }}
                  />
                  {/* Semi-transparent veil only for explicit slide image backgrounds; content remains opaque. */}
                  {frame.background_url && <div className="absolute inset-0 bg-background/35 pointer-events-none" />}
                  {/* Prezi viewport scaler: author at 1600×900, scale to frame */}
                  {(() => {
                    const baseW = 1600, baseH = 900;
                    const s = Math.min(w / baseW, h / baseH);
                    return (
                  <div
                    className="absolute top-0 left-0 origin-top-left"
                    style={{ width: baseW, height: baseH, transform: `scale(${s})` }}
                  >
                  {/* Safe-area guides: dotted rectangles marking the exact area
                      that will be visible during Presenter / Podcast playback.
                      Outer rect = 16:9 laptop stage (matches the full 1600x900
                      author viewport). Inner rect = 9:16 mobile portrait crop,
                      centered. Rendered inside the scaler so it stays pixel-
                      accurate at any canvas zoom level. */}
                  <div aria-hidden className="pointer-events-none absolute inset-0 z-[2]">
                    <div
                      className="absolute inset-0 rounded-lg"
                      style={{ border: '3px dashed rgba(59,130,246,0.55)' }}
                      title="Laptop 16:9 safe area"
                    />
                    {(() => {
                      // 9:16 mobile crop centered horizontally, full height
                      const mobileW = Math.round((baseH * 9) / 16);
                      const left = Math.round((baseW - mobileW) / 2);
                      return (
                        <div
                          className="absolute rounded-lg"
                          style={{
                            left,
                            top: 0,
                            width: mobileW,
                            height: baseH,
                            border: '3px dashed rgba(236,72,153,0.55)',
                          }}
                          title="Mobile 9:16 safe area"
                        />
                      );
                    })()}
                    <div className="absolute top-2 left-2 flex gap-2 text-[11px] font-semibold">
                      <span className="px-2 py-0.5 rounded bg-blue-500/20 text-blue-200 border border-blue-400/40">Laptop 16:9</span>
                      <span className="px-2 py-0.5 rounded bg-pink-500/20 text-pink-200 border border-pink-400/40">Mobile 9:16</span>
                    </div>
                  </div>
                  <div
                    className="relative flex items-center justify-between px-8 py-6 bg-primary/10 border-b border-primary/30 cursor-move"
                    onPointerDown={(e) => {
                      if (spaceHeld || panMode) return;
                      e.stopPropagation();
                      setSelectedFrameId(frame.id);
                      setDragging({
                        frameId: frame.id,
                        startX: e.clientX,
                        startY: e.clientY,
                        origX: frame.x,
                        origY: frame.y,
                      });
                    }}
                  >
                    <div className="flex items-center gap-4">
                      <input
                        type="checkbox"
                        checked={selectedFrameIds.has(frame.id)}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() => toggleFrameSelection(frame.id)}
                        className="h-7 w-7 accent-primary"
                        aria-label={`Select slide ${topic.title}`}
                      />
                      <span className="text-6xl font-bold text-primary">{pathIndex || '·'}</span>
                      <span className="text-4xl font-semibold truncate">{topic.title}</span>
                    </div>
                    <div className="flex items-center gap-2">
                    <Popover open={frameSettingsOpen === frame.id} onOpenChange={(o) => setFrameSettingsOpen(o ? frame.id : null)}>
                      <PopoverTrigger asChild>
                        <button
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => { e.stopPropagation(); setSelectedFrameId(frame.id); }}
                          className="flex min-h-[44px] items-center gap-3 px-4 py-2 bg-background/90 hover:bg-background rounded-lg border border-border text-xl shadow-lg"
                          style={{ transform: `scale(${controlScale})`, transformOrigin: 'right center' }}
                          title="Slide background & opacity"
                        >
                          <Settings2 className="h-6 w-6 text-primary" />
                          <span className="text-base font-semibold">Slide settings</span>
                        </button>
                      </PopoverTrigger>
                      <PopoverContent side="bottom" align="end" className="w-72 p-3 space-y-3" onPointerDown={stopPanelPointer}>
                        <div>
                          <p className="text-xs font-semibold mb-1.5">Background</p>
                          <div className="flex flex-wrap gap-1.5">
                            {FRAME_BG_SWATCHES.map((c) => (
                              <button
                                key={c}
                                onPointerDown={(e) => e.stopPropagation()}
                                onClick={(e) => { e.stopPropagation(); updateFrame(frame.id, { background_color: c, background_url: null }); }}
                                className={`w-7 h-7 rounded border ${frame.background_color === c ? 'ring-2 ring-primary' : 'border-border'} ${c === 'transparent' ? 'bg-[conic-gradient(from_0deg,#ccc_25%,#fff_25%_50%,#ccc_50%_75%,#fff_75%)] bg-[length:8px_8px]' : ''}`}
                                style={c === 'transparent' ? {} : { background: c }}
                                title={c}
                              />
                            ))}
                          </div>
                        </div>
                        <div>
                          <p className="text-xs font-semibold mb-1.5">Image</p>
                          <Button size="sm" variant="outline" className="w-full gap-2" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); openFrameBg(frame.id); }}>
                            <ImageIcon className="h-4 w-4" /> Pick / upload image
                          </Button>
                          {frame.background_url && (
                            <button onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); updateFrame(frame.id, { background_url: null }); }} className="mt-1 text-xs text-muted-foreground hover:text-foreground">Clear image</button>
                          )}
                        </div>
                        <div>
                          <p className="text-xs font-semibold mb-1.5">Card opacity: {Math.round(frameOpacity * 100)}%</p>
                          <input
                            type="range" min={0.1} max={1} step={0.05} value={frameOpacity}
                            onPointerDown={(e) => e.stopPropagation()}

                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => updateFrame(frame.id, { opacity: parseFloat(e.target.value) })}
                            className="w-full"
                          />
                        </div>
                        <label className="flex items-center gap-2 text-xs cursor-pointer" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={!!frame.transparent_card}
                            onChange={(e) => updateFrame(frame.id, { transparent_card: e.target.checked })}
                          />
                          <span>Transparent card (float over canvas)</span>
                        </label>
                        <div className="border-t border-border pt-2 space-y-1.5">
                          <p className="text-xs font-semibold">Apply these slide settings</p>
                          <div className="grid grid-cols-2 gap-1.5">
                            <Button size="sm" variant="outline" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); applyFrameStyleTo(frame, 'selected'); }}>
                              Selected
                            </Button>
                            <Button size="sm" variant="outline" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); applyFrameStyleTo(frame, 'all'); }}>
                              All slides
                            </Button>
                          </div>
                        </div>
                        <div className="border-t border-border pt-2 space-y-2">
                          <p className="text-xs font-semibold">Cinematic sub-frames</p>
                          <p className="text-[10px] text-muted-foreground leading-snug">
                            Extra Prezi-style zoom stops inside this topic. Pan/zoom the canvas to the region you want, then capture.
                          </p>
                          <Button
                            size="sm" variant="outline" className="w-full gap-2"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => { e.stopPropagation(); captureSubframe(topic.id); }}
                          >
                            <Crosshair className="h-3.5 w-3.5" /> Add sub-frame from current view
                          </Button>
                          {subframesForTopic(topic.id).length > 0 && (
                            <ul className="space-y-1 max-h-40 overflow-y-auto scrollbar-thin">
                              {subframesForTopic(topic.id).map((sf, i) => (
                                <li key={sf.id} className="flex items-center gap-2 text-[11px] bg-muted/50 rounded px-2 py-1">
                                  <span className="w-4 h-4 rounded-full bg-primary text-primary-foreground text-[10px] flex items-center justify-center font-bold">{i + 1}</span>
                                  <span className="flex-1 truncate">{sf.label || `Sub-frame ${i + 1}`}</span>
                                  <button
                                    onPointerDown={(e) => e.stopPropagation()}
                                    onClick={(e) => { e.stopPropagation(); deleteStepsByRef('subframe', sf.id); deleteSubframe(sf.id); }}
                                    className="text-muted-foreground hover:text-destructive"
                                    title="Delete sub-frame"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                        <button
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => { e.stopPropagation(); updateFrame(frame.id, { hidden: !frame.hidden }); }}
                          className="w-full text-xs flex items-center justify-center gap-1 py-1.5 rounded border border-border hover:bg-muted"
                        >
                          {frame.hidden ? <><Eye className="h-3 w-3" /> Show in presentation</> : <><EyeOff className="h-3 w-3" /> Hide from presentation</>}
                        </button>
                      </PopoverContent>
                    </Popover>
                    </div>
                  </div>
                  <div
                    className="relative p-8 pb-48 text-3xl text-foreground/90 overflow-y-auto scrollbar-thin"
                    style={{ maxHeight: baseH - 120 }}
                    dangerouslySetInnerHTML={{ __html: (topic.content || '').slice(0, 800) }}
                  />
                  {topicMedia.length > 0 && (
                    <div className="soft-strip absolute bottom-0 left-0 right-0 p-6 flex gap-3 overflow-x-auto scrollbar-thin bg-gradient-to-t from-background/95 to-transparent">
                      {topicMedia.map((m) => (
                        <div key={m.id} className="w-40 h-40 rounded-xl overflow-hidden border-2 border-border/70 bg-muted flex-shrink-0">
                          {m.type === 'image' ? (
                            <img src={m.url} alt={m.display_name} className="w-full h-full object-cover" />
                          ) : m.type === 'video' ? (
                            <video src={m.url} className="w-full h-full object-cover" muted />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-6xl">📄</div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  </div>
                    );
                  })()}
                </div>
              </div>
            );
          })}

          {/* Sub-frame rectangles for the selected topic — draggable + resizable */}
          {selectedFrameId && (() => {
            const selFrame = frames.find((f) => f.id === selectedFrameId);
            if (!selFrame) return null;
            const list = subframesForTopic(selFrame.topic_id);
            if (list.length === 0) return null;
            const pinScale = Math.min(6, Math.max(1, 1 / Math.max(view.scale, 0.05)));
            return (
              <>
                {list.map((sf, i) => {
                  const w = (sf.width || 1200) * sf.zoom;
                  const h = (sf.height || 700) * sf.zoom;
                  const isSel = selectedSubframeId === sf.id;
                  const startDrag = (e: React.PointerEvent) => {
                    e.stopPropagation();
                    setSelectedSubframeId(sf.id);
                    const startX = e.clientX, startY = e.clientY;
                    const origX = sf.x, origY = sf.y;
                    let latest = { x: origX, y: origY };
                    const move = (ev: PointerEvent) => {
                      const dx = (ev.clientX - startX) / view.scale;
                      const dy = (ev.clientY - startY) / view.scale;
                      latest = { x: origX + dx, y: origY + dy };
                      sf.x = latest.x; sf.y = latest.y;
                      setView((v) => ({ ...v }));
                    };
                    const up = () => {
                      window.removeEventListener('pointermove', move);
                      window.removeEventListener('pointerup', up);
                      updateSubframe(sf.id, latest);
                    };
                    window.addEventListener('pointermove', move);
                    window.addEventListener('pointerup', up);
                  };
                  return (
                    <div
                      key={sf.id}
                      className="absolute"
                      style={{ left: sf.x, top: sf.y, width: w, height: h, transform: `rotate(${sf.rotation}deg)`, transformOrigin: 'center' }}
                      onPointerDown={startDrag}
                    >
                      <div className={`w-full h-full rounded-2xl border-4 border-dashed cursor-move ${isSel ? 'border-amber-400 bg-amber-400/10' : 'border-primary/70'}`} />
                      <div
                        className="absolute -top-6 -left-6 rounded-full bg-primary text-primary-foreground font-bold shadow-lg flex items-center justify-center pointer-events-none"
                        style={{ width: 48 * pinScale, height: 48 * pinScale, fontSize: 24 * pinScale }}
                      >{i + 1}</div>
                      {isSel && (
                        <ResizeHandles
                          worldPerScreen={1 / Math.max(view.scale, 0.001)}
                          x={sf.x} y={sf.y} width={w} height={h}
                          minWidth={300} minHeight={180}
                          onResize={(next) => {
                            sf.x = next.x; sf.y = next.y;
                            sf.width = Math.round(next.width / sf.zoom);
                            sf.height = Math.round(next.height / sf.zoom);
                            setView((v) => ({ ...v }));
                          }}
                          onCommit={(final) => updateSubframe(sf.id, {
                            x: final.x, y: final.y,
                            width: Math.round(final.width / sf.zoom),
                            height: Math.round(final.height / sf.zoom),
                          })}
                          rotation={sf.rotation}
                          onRotate={(deg) => { sf.rotation = deg; setView((v) => ({ ...v })); }}
                          onRotateCommit={(deg) => updateSubframe(sf.id, { rotation: deg })}
                        />
                      )}
                    </div>
                  );
                })}
              </>
            );
          })()}

          {/* Free frames — standalone cinematic viewports */}
          {freeFrames.map((ff) => {
            const w = ff.width * ff.zoom;
            const h = ff.height * ff.zoom;
            const isSel = selectedFreeFrameId === ff.id;
            const stepIdx = resolvedPath.findIndex((p) => p.step.kind === 'free' && p.step.ref_id === ff.id) + 1;
            const startDrag = (e: React.PointerEvent) => {
              e.stopPropagation();
              setSelectedFreeFrameId(ff.id);
              const startX = e.clientX, startY = e.clientY;
              const origX = ff.x, origY = ff.y;
              let latest = { x: origX, y: origY };
              const move = (ev: PointerEvent) => {
                const dx = (ev.clientX - startX) / view.scale;
                const dy = (ev.clientY - startY) / view.scale;
                latest = { x: origX + dx, y: origY + dy };
                ff.x = latest.x; ff.y = latest.y;
                setView((v) => ({ ...v }));
              };
              const up = () => {
                window.removeEventListener('pointermove', move);
                window.removeEventListener('pointerup', up);
                updateFreeFrame(ff.id, latest);
              };
              window.addEventListener('pointermove', move);
              window.addEventListener('pointerup', up);
            };
            return (
              <div
                key={ff.id}
                className="absolute"
                style={{ left: ff.x, top: ff.y, width: w, height: h, transform: `rotate(${ff.rotation}deg)` }}
                onPointerDown={startDrag}
              >
                <div className={`w-full h-full rounded-2xl border-4 border-dashed cursor-move ${isSel ? 'border-emerald-400 bg-emerald-400/10' : 'border-emerald-500/50 bg-emerald-500/5'}`}>
                  <div className="p-4 text-emerald-200 text-sm font-medium truncate">{ff.label || `Free frame${stepIdx ? ` · #${stepIdx}` : ''}`}</div>
                </div>
                {isSel && (
                  <>
                    <ResizeHandles
                      worldPerScreen={1 / Math.max(view.scale, 0.001)}
                      x={ff.x} y={ff.y} width={w} height={h}
                      minWidth={300} minHeight={180}
                      onResize={(next) => {
                        ff.x = next.x; ff.y = next.y;
                        ff.width = Math.round(next.width / ff.zoom);
                        ff.height = Math.round(next.height / ff.zoom);
                        setView((v) => ({ ...v }));
                      }}
                      onCommit={(final) => updateFreeFrame(ff.id, {
                        x: final.x, y: final.y,
                        width: Math.round(final.width / ff.zoom),
                        height: Math.round(final.height / ff.zoom),
                      })}
                      rotation={ff.rotation}
                      onRotate={(deg) => { ff.rotation = deg; setView((v) => ({ ...v })); }}
                      onRotateCommit={(deg) => updateFreeFrame(ff.id, { rotation: deg })}
                    />
                    <button
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => { e.stopPropagation(); deleteStepsByRef('free', ff.id); deleteFreeFrame(ff.id); setSelectedFreeFrameId(null); }}
                      className="absolute -top-4 -right-4 bg-destructive text-destructive-foreground rounded-full p-2 shadow-lg"
                      style={{ transform: `scale(${Math.min(6, Math.max(1, 1 / Math.max(view.scale, 0.05)))})`, transformOrigin: 'top right' }}
                      title="Delete free frame"
                    ><Trash2 className="h-4 w-4" /></button>
                  </>
                )}
              </div>
            );
          })}
        </div>

        {/* Floating chrome */}
        <div className="absolute top-4 left-4 flex items-center gap-2 bg-background/90 backdrop-blur rounded-lg border border-border/60 shadow-lg p-1 z-10">
          <Button variant="ghost" size="icon" onClick={() => zoom(-0.15)} title="Zoom out">
            <ZoomOut className="h-4 w-4" />
          </Button>
          <span className="text-xs w-12 text-center tabular-nums">{Math.round(view.scale * 100)}%</span>
          <Button variant="ghost" size="icon" onClick={() => zoom(0.15)} title="Zoom in">
            <ZoomIn className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="icon" onClick={() => fitAll()} title="Fit all">
            <Maximize2 className="h-4 w-4" />
          </Button>
          <div className="w-px h-5 bg-border" />
          <Button variant={panMode ? 'secondary' : 'ghost'} size="icon" onClick={() => setPanMode((v) => !v)} title="Pan mode: drag the canvas">
            <Hand className="h-4 w-4" />
          </Button>
          <div className="w-px h-5 bg-border" />
          <CanvasSizeControl
            width={canvasW}
            height={canvasH}
            onCommit={(w, h) => { updateCanvas({ width: w, height: h }); }}
          />
          <div className="w-px h-5 bg-border" />
          <Popover open={bgOpen} onOpenChange={(o) => { setBgOpen(o); if (o && !bgTarget) setBgTarget({ kind: 'canvas' }); }}>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="icon" onClick={openCanvasBg} title="Canvas background">
                <ImageIcon className="h-4 w-4" />
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-80 p-3" align="start">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-semibold">
                    {bgTarget?.kind === 'frame' ? 'Frame background' : 'Canvas background'}
                  </p>
                  <button onClick={() => applyBgImage(null)} className="text-xs text-muted-foreground hover:text-foreground">
                    Clear
                  </button>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground mb-1.5">Upload image</p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => { const f = e.target.files?.[0]; if (f) handleUpload(f); e.currentTarget.value = ''; }}
                  />
                  <Button
                    variant="outline" size="sm" className="w-full gap-2"
                    disabled={uploading}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload className="h-4 w-4" />
                    {uploading ? 'Uploading…' : 'Upload background image'}
                  </Button>
                </div>
                {bgTarget?.kind !== 'frame' && (
                  <div>
                    <p className="text-xs text-muted-foreground mb-1.5">Solid color</p>
                    <div className="flex flex-wrap gap-1.5">
                      {BG_SWATCHES.map((c) => (
                        <button
                          key={c}
                          onClick={() => applyBgColor(c)}
                          className="w-7 h-7 rounded border border-border hover:ring-2 hover:ring-primary"
                          style={{ background: c }}
                          title={c}
                        />
                      ))}
                      <input
                        type="color"
                        value={customColor}
                        onChange={(e) => setCustomColor(e.target.value)}
                        onBlur={() => applyBgColor(customColor)}
                        className="w-7 h-7 rounded border border-border cursor-pointer p-0"
                        title="Custom color"
                      />
                    </div>
                  </div>
                )}
                <div>
                  <p className="text-xs text-muted-foreground mb-1.5">Pick from library</p>
                  {imageLibrary.length === 0 ? (
                    <p className="text-xs text-muted-foreground italic">No images in library yet.</p>
                  ) : (
                    <div className="grid grid-cols-4 gap-1.5 max-h-56 overflow-y-auto scrollbar-thin">
                      {imageLibrary.map((m) => (
                        <button
                          key={m.id}
                          onClick={() => applyBgImage(m.url ?? null)}
                          className="aspect-square rounded overflow-hidden border border-border hover:border-primary"
                          title={m.display_name}
                        >
                          <img src={m.url} alt={m.display_name} className="w-full h-full object-cover" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <div className="pt-2 border-t border-border/50">
                  <label className="flex items-center gap-2 text-xs cursor-pointer">
                    <input type="checkbox" checked={transparentCards} onChange={toggleTransparent} />
                    <span>Transparent topic cards (float over backdrop)</span>
                  </label>
                </div>
              </div>
            </PopoverContent>
          </Popover>
        </div>

        <div className="absolute top-4 right-4 flex items-center gap-2 z-20">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setExportDialogOpen(true)}
            disabled={exporting}
            className="gap-1"
            title="Export this canvas as a self-contained offline bundle"
          >
            <Download className="h-4 w-4" />
            {exporting
              ? (exportProgress
                  ? `Exporting… ${exportProgress.total > 0 ? Math.round((exportProgress.loaded / exportProgress.total) * 100) : 0}%`
                  : 'Exporting…')
              : 'Export offline'}
          </Button>
          <OfflineExportDialog
            open={exportDialogOpen}
            onOpenChange={setExportDialogOpen}
            onConfirm={({ includeWatermark }) => handleOfflineExport(includeWatermark)}
          />
          {onPresent && (
            <Button size="sm" onClick={onPresent} className="gap-1.5 tap-press">
              <Play className="h-4 w-4 optical-play" />
              Present Cinematic
            </Button>
          )}
        </div>

        {/* Help hint (bottom-right, out of the way) */}
        <div className="absolute bottom-4 right-4 z-20">
          <Popover>
            <PopoverTrigger asChild>
              <Button size="icon" variant="secondary" className="rounded-full shadow-lg" title="Canvas controls help">
                <HelpCircle className="h-4 w-4" />
              </Button>
            </PopoverTrigger>
            <PopoverContent side="top" align="end" className="w-72 text-xs space-y-1.5">
              <p className="font-semibold text-sm">Canvas controls</p>
              <p>Use <Hand className="h-3 w-3 inline" /> to keep drag-to-pan on</p>
              <p>Hold <kbd className="px-1 rounded bg-muted">Space</kbd> and drag to pan</p>
              <p>Select a frame → rotation handle above it (per-card rotation; the presenter will keep the frame upright and tilt the world behind it)</p>
              <p><kbd className="px-1 rounded bg-muted">Ctrl</kbd> + scroll to zoom</p>
              <p>Drag a frame to move it; select it for resize + rotation handles</p>
              <p>Hover a frame → <ImageIcon className="h-3 w-3 inline" /> for its background</p>
              <p>Top-left <ImageIcon className="h-3 w-3 inline" /> sets the canvas backdrop</p>
            </PopoverContent>
          </Popover>
        </div>

        {frames.length === 0 && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="text-center text-muted-foreground">
              <Sparkles className="h-12 w-12 mx-auto mb-2 opacity-50" />
              <p>Add topics to see them appear on the canvas</p>
            </div>
          </div>
        )}

        {/* Always-on pan handles — 5 grabbable dots (center + 4 edges).
            Drag any of them to pan the canvas without toggling pan mode. */}
        <PanHandles
          onPanStart={(e) =>
            setPanning({ startX: e.clientX, startY: e.clientY, origTx: view.tx, origTy: view.ty })
          }
        />
      </div>

      {/* Path panel — cinematic step order (topic / sub-frame / free frame). Drag to reorder. */}
      <aside className="w-72 border-l border-border/60 bg-background/50 backdrop-blur flex flex-col">
        <div className="p-3 border-b border-border/60 space-y-2">
          <div>
            <h3 className="text-sm font-semibold">Cinematic Path</h3>
            <p className="text-xs text-muted-foreground">Drag to reorder · independent of topic order</p>
          </div>
          <div className="flex gap-1">
            <Popover>
              <PopoverTrigger asChild>
                <Button size="sm" variant="outline" className="flex-1 gap-1 text-xs">
                  <Plus className="h-3 w-3" /> Topic
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-64 p-2" align="start">
                <p className="text-xs text-muted-foreground mb-1.5">Add a topic step</p>
                <ul className="max-h-64 overflow-y-auto space-y-0.5">
                  {(course.topics || []).map((t) => {
                    const f = framesByTopic.get(t.id);
                    if (!f) return null;
                    return (
                      <li key={t.id}>
                        <button
                          onClick={() => addTopicStep(f.id)}
                          className="w-full text-left text-xs px-2 py-1.5 rounded hover:bg-muted truncate"
                        >{t.title}</button>
                      </li>
                    );
                  })}
                </ul>
              </PopoverContent>
            </Popover>
            <Button size="sm" variant="outline" className="flex-1 gap-1 text-xs" onClick={addFreeFrameStep} title="Add a free-standing viewport at the current view">
              <PictureInPicture2 className="h-3 w-3" /> Free
            </Button>
          </div>
        </div>
        <div className="flex-1 overflow-auto p-2 space-y-1">
          {resolvedPath.length === 0 && (
            <p className="text-xs text-muted-foreground italic px-2 py-4 text-center">No steps yet. Topics are added automatically; use the buttons above to insert extra stops.</p>
          )}
          {resolvedPath.map((p, i) => (
            <div
              key={p.step.id}
              draggable
              onDragStart={(e) => { setDragStep(i); e.dataTransfer.setData('text/plain', String(i)); }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const from = parseInt(e.dataTransfer.getData('text/plain'), 10);
                movePathStep(from, i);
                setDragStep(null);
              }}
              className={`flex items-center gap-2 px-2 py-1.5 rounded text-sm cursor-grab ${dragStep === i ? 'opacity-50' : 'hover:bg-muted'}`}
              onClick={() => {
                if (p.step.kind === 'topic') { const fr = frames.find((f) => f.id === p.step.ref_id); if (fr) setSelectedFrameId(fr.id); }
                if (p.step.kind === 'free') setSelectedFreeFrameId(p.step.ref_id);
                if (p.step.kind === 'subframe') setSelectedSubframeId(p.step.ref_id);
              }}
            >
              <GripVertical className="h-3 w-3 text-muted-foreground shrink-0" />
              <span className="w-6 text-xs text-primary font-bold shrink-0">{i + 1}</span>
              <span className={`shrink-0 text-[10px] uppercase tracking-wide font-semibold ${p.step.kind === 'topic' ? 'text-primary' : p.step.kind === 'subframe' ? 'text-amber-500' : 'text-emerald-500'}`}>{p.step.kind === 'subframe' ? 'sub' : p.step.kind}</span>
              <span className="truncate flex-1">{p.label}</span>
              <button
                onClick={(e) => { e.stopPropagation(); deleteStep(p.step.id); }}
                className="text-muted-foreground hover:text-destructive shrink-0"
                title="Remove from path"
              ><Trash2 className="h-3 w-3" /></button>
            </div>
          ))}
        </div>
      </aside>
    </div>
  );
}

/**
 * Compact canvas dimension editor — sits in the toolbar. Editing commits on
 * blur / Enter so the DB isn't spammed while typing. Clamps to safe bounds.
 */
function CanvasSizeControl({
  width, height, onCommit,
}: { width: number; height: number; onCommit: (w: number, h: number) => void }) {
  const [w, setW] = useState(String(width));
  const [h, setH] = useState(String(height));
  useEffect(() => { setW(String(width)); }, [width]);
  useEffect(() => { setH(String(height)); }, [height]);

  const commit = () => {
    const nw = Math.max(800, Math.min(20000, parseInt(w, 10) || width));
    const nh = Math.max(600, Math.min(20000, parseInt(h, 10) || height));
    setW(String(nw)); setH(String(nh));
    if (nw !== width || nh !== height) onCommit(nw, nh);
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" className="h-8 px-2 text-xs tabular-nums" title="Canvas size">
          {width}×{height}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-3" align="start">
        <p className="text-sm font-semibold mb-2">Canvas size</p>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs text-muted-foreground">
            Width
            <input
              type="number" min={800} max={20000} step={100}
              value={w}
              onChange={(e) => setW(e.target.value)}
              onBlur={commit}
              onKeyDown={(e) => { if (e.key === 'Enter') { commit(); (e.target as HTMLInputElement).blur(); } }}
              className="mt-0.5 w-full px-2 py-1 rounded bg-background border border-border/60 text-sm"
            />
          </label>
          <label className="text-xs text-muted-foreground">
            Height
            <input
              type="number" min={600} max={20000} step={100}
              value={h}
              onChange={(e) => setH(e.target.value)}
              onBlur={commit}
              onKeyDown={(e) => { if (e.key === 'Enter') { commit(); (e.target as HTMLInputElement).blur(); } }}
              className="mt-0.5 w-full px-2 py-1 rounded bg-background border border-border/60 text-sm"
            />
          </label>
        </div>
        <div className="flex flex-wrap gap-1 mt-3">
          {[
            ['16:9 HD', 1920, 1080],
            ['16:9 4K', 3840, 2160],
            ['Wide', 4800, 2700],
            ['XL', 8000, 4500],
          ].map(([label, ww, hh]) => (
            <button
              key={label as string}
              onClick={() => { setW(String(ww)); setH(String(hh)); onCommit(ww as number, hh as number); }}
              className="px-2 py-1 rounded text-[11px] bg-muted hover:bg-muted/70"
            >{label}</button>
          ))}
        </div>
        <p className="text-[11px] text-muted-foreground mt-2">Frames stay put; resize expands the working area.</p>
      </PopoverContent>
    </Popover>
  );
}
