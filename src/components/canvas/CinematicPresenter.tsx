import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { motion, useAnimation, AnimatePresence } from 'framer-motion';
import type { Course, Topic } from '@/hooks/useCourses';
import { useCourseCanvas } from '@/hooks/useCourseCanvas';
import { useTopicFrames } from '@/hooks/useTopicFrames';
import { useTopicSubframes } from '@/hooks/useTopicSubframes';
import { useFreeFrames } from '@/hooks/useFreeFrames';
import { usePresentationSteps } from '@/hooks/usePresentationSteps';
import { useMedia } from '@/hooks/useMedia';
import { useSignedUrls, useHtmlMediaResolver } from '@/hooks/useSignedMediaUrl';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, X, Maximize, Minimize, Plus, Minus, ChevronsRight, ChevronsLeft, Image as ImageIcon, Pencil, MousePointer2, Eye, Pin, PinOff, Play, Pause, Presentation, SkipBack, SkipForward, LayoutGrid } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DrawingCanvas } from '@/components/presenter/DrawingCanvas';
import { ModelViewer } from '@/components/media/ModelViewer';
import { ResilientMediaImage } from '@/components/media/ResilientMediaImage';
import { PresenterOverlays } from '@/components/presenter/PresenterOverlays';
import { supabase } from '@/integrations/supabase/client';
import { getAdminName, getLicenseFromSession } from '@/lib/license';
import { useLicense } from '@/contexts/LicenseContext';
import { sanitizeHtml } from '@/lib/sanitizeHtml';
import { isStageHtml } from '@/components/editor/StagePlacementLayer';
import { TextTemplateStyle } from '@/components/presentation/TextTemplateStyle';
import { authoringScale, slideFormatWidth, markZoomableImages } from '@/lib/authoringLayout';
import { useEdgeNudge } from '@/components/presentation/EdgeNudge';
import { shouldIgnoreShortcut } from '@/lib/keyboard';




/**
 * The world is hidden ONLY while an external driver (Podcast Canvas) asked for
 * a topic the camera has not reached yet. Hand-driven decks (Presenter
 * Cinematic) must never hide — that is what made the stage go black when the
 * presenter pressed the arrow keys.
 */
export function isCameraPending(
  controlledTopicId: string | null | undefined,
  activeStep: { kind?: string; topicId?: string } | null | undefined,
): boolean {
  if (!controlledTopicId) return false;
  return activeStep?.kind !== 'topic' || activeStep?.topicId !== controlledTopicId;
}

interface CinematicPresenterProps {
  course: Course;
  onExit: () => void;
  onSwitchToRegular?: () => void;
  /** External driver — when set, index is locked to the topic frame for that topic id. */
  controlledTopicId?: string | null;
  /** Seed only: open the deck on this topic, then let the presenter navigate
   *  freely. Unlike `controlledTopicId` this never locks or hides the world. */
  initialTopicId?: string | null;
  /** Reports the topic the deck moved to (hand-driven navigation). */
  onTopicChange?: (topicId: string) => void;
  /** External driver — when set, opens the media zoom overlay to the given media. */
  controlledMedia?: { url: string; type: string; name: string } | null;
  /** Hides the right-rail, step badge and bottom hint. Keyboard nav (except Esc) is disabled. */
  hideChrome?: boolean;
  /** Override the outermost container class (default fullscreen fixed overlay). */
  containerClassName?: string;
  /** Optional strict media scope for podcast canvas: only these media ids render/open. */
  allowedMediaIds?: string[] | null;
  /** Hide the in-card media strip rendered inside every topic frame. Used by
   *  Podcast Canvas so the bottom "Linked media · click to enlarge" carousel
   *  is the single source of truth for thumbnails. */
  hideFrameMedia?: boolean;
  /** Bump to force the zoom overlay to re-sync to `controlledMedia` even when
   *  the URL/type/name are identical to the previous value. Needed for podcast
   *  replays where the same sentence-linked media should re-enlarge. */
  mediaSyncKey?: number;
}

/**
 * Cinematic (Prezi-style) presenter. Renders the entire canvas world and
 * animates transform between the current frame and the next. Left/right
 * arrows and space walk the path.
 */
export function CinematicPresenter({ course, onExit, onSwitchToRegular, controlledTopicId, initialTopicId, onTopicChange, controlledMedia, hideChrome, containerClassName, allowedMediaIds, hideFrameMedia, mediaSyncKey }: CinematicPresenterProps) {
  const { canvas, updateCanvas } = useCourseCanvas(course.id);
  // End-of-media cue for ←/→ (works in Presenter Cinematic and Podcast Canvas).
  const edgeNudge = useEdgeNudge();
  const edgeNudgeRef = useRef(edgeNudge.nudge);
  useEffect(() => { edgeNudgeRef.current = edgeNudge.nudge; }, [edgeNudge.nudge]);

  /** Authoring column width for this course's slide format (see authoringLayout). */
  const authoredWidth = slideFormatWidth((course as any).slide_format);
  const { canEdit } = useLicense();
  const topicIds = useMemo(() => (course.topics || []).map((t) => t.id), [course.topics]);
  const { frames: storedFrames } = useTopicFrames(course.id, topicIds);
  const { subframes } = useTopicSubframes(course.id);
  const { freeFrames } = useFreeFrames(course.id);
  const { steps } = usePresentationSteps(course.id);
  const { getMediaForTopic } = useMedia();
  /**
   * A topic only gets a `topic_frames` row once someone opens it in the editor
   * or the canvas editor. Presenting must never depend on that: synthesise an
   * in-memory frame (same auto-layout grid the editor uses) for every topic
   * without one, so no topic can silently vanish from Cinematic / Podcast Canvas.
   */
  const frames = useMemo(() => {
    const placed = new Set(storedFrames.map((f) => f.topic_id));
    const missing = (course.topics || []).filter((t) => !placed.has(t.id));
    if (missing.length === 0) return storedFrames;
    const start = storedFrames.length;
    const virtual = missing.map((t, i) => {
      const n = start + i;
      return {
        id: `virtual-frame-${t.id}`,
        topic_id: t.id,
        course_id: course.id,
        admin_name: null,
        x: (n % 4) * 1800 + 400,
        y: Math.floor(n / 4) * 1100 + 400,
        zoom: 1,
        rotation: 0,
        width: 1600,
        height: 900,
        order_index: n,
        enter_transition: 'zoom' as const,
        hold_ms: 0,
        hidden: false,
        background_url: null,
        background_color: null,
      };
    });
    return [...storedFrames, ...virtual] as typeof storedFrames;
  }, [storedFrames, course.topics, course.id]);

  const seedTopicId = controlledTopicId ?? initialTopicId ?? null;
  const [index, setIndex] = useState(() => {
    if (!seedTopicId) return 0;
    const initialFrame = frames.find((frame) => frame.topic_id === seedTopicId && !(frame as any).parent_frame_id && !frame.hidden);
    if (!initialFrame) return 0;
    if (steps.length > 0) {
      const ordered = steps.filter((step) => !step.hidden).sort((a, b) => a.step_index - b.step_index);
      const stepIndex = ordered.findIndex((step) => step.kind === 'topic' && step.ref_id === initialFrame.id);
      return stepIndex >= 0 ? stepIndex + 1 : 0;
    }
    const orderedFrames = frames.filter((frame) => !(frame as any).parent_frame_id && !frame.hidden).sort((a, b) => a.order_index - b.order_index);
    const frameIndex = orderedFrames.findIndex((frame) => frame.id === initialFrame.id);
    return frameIndex >= 0 ? frameIndex + 1 : 0;
  });
  const controls = useAnimation();
  const viewportRef = useRef<HTMLDivElement>(null);
  // 0×0 means "not measured yet" — the camera must never animate from a
  // guessed window size, that is what made the first slide render tiny.
  const [viewportSize, setViewportSize] = useState({ w: 0, h: 0 });
  const cameraPlacedRef = useRef(false);
  const [zoomMedia, setZoomMedia] = useState<{ url: string; type: string; name: string; fileName?: string; posterUrl?: string | null; list: { url: string; type: string; name: string }[]; idx: number; manual?: boolean } | null>(null);
  /** Latest narration-driven media instruction received while a manual zoom
   *  was open (`value: null` = "the current sentence has no linked media"). */
  const pendingControlledRef = useRef<{ value: { url: string; type: string; name: string; list: { url: string; type: string; name: string }[]; idx: number } | null } | null>(null);
  /** One-per-session "tap any image to enlarge" hint. */
  const [zoomHint, setZoomHint] = useState(false);

  const [isFs, setIsFs] = useState(false);
  const [chromeHidden, setChromeHidden] = useState(false);
  const idleTimer = useRef<number | null>(null);
  const [zoomBoost, setZoomBoost] = useState(1);
  const [railOpen, setRailOpen] = useState(true);
  const [drawing, setDrawing] = useState(false);

  const [pinned, setPinned] = useState<boolean>(() => {
    try { return localStorage.getItem('inkd.presenter.rail.pinned') === '1'; } catch { return false; }
  });
  const [autoAdvance, setAutoAdvance] = useState(false);
  const [autoSecs, setAutoSecs] = useState(6);
  const [bgOpen, setBgOpen] = useState(false);
  const [topicNavOpen, setTopicNavOpen] = useState(false);

  const [canvasBgNatural, setCanvasBgNatural] = useState<number | null>(null);
  const bgInputRef = useRef<HTMLInputElement>(null);
  const zoomVideoRef = useRef<HTMLVideoElement>(null);
  const allowedMediaIdSet = useMemo(
    () => (allowedMediaIds ? new Set(allowedMediaIds) : null),
    [allowedMediaIds]
  );
  const canvasBgTile = useMemo(() => {
    if (!canvas) return 2400;
    const density = Math.max(1, Math.sqrt(Math.max(1, frames.length)));
    const base = Math.sqrt(canvas.width * canvas.height) / (density * 0.64);
    if (canvasBgNatural) return Math.round(Math.max(320, Math.min(canvasBgNatural, base, 2600)));
    return Math.round(Math.max(640, Math.min(2600, base)));
  }, [canvas, frames.length, canvasBgNatural]);

  // Files live in a private bucket: sign every stored background for display.
  const bgAddresses = useMemo(
    () => [canvas?.background_url, ...frames.map((f: any) => f.background_url)],
    [canvas?.background_url, frames],
  );
  const resolveBg = useSignedUrls(bgAddresses);
  const canvasBg = resolveBg(canvas?.background_url);
  // Pictures typed into slide text: signed in one batch for the whole deck.
  const contentHtmls = useMemo(() => (course.topics || []).map((t) => t.content || ''), [course.topics]);
  const resolveHtml = useHtmlMediaResolver(contentHtmls);

  useEffect(() => {
    const url = canvasBg;
    setCanvasBgNatural(null);
    if (!url) return;
    const img = new Image();
    img.onload = () => setCanvasBgNatural(Math.max(img.naturalWidth || 0, img.naturalHeight || 0) || null);
    img.src = url;
  }, [canvasBg]);

  // Persist pin preference
  useEffect(() => {
    try { localStorage.setItem('inkd.presenter.rail.pinned', pinned ? '1' : '0'); } catch {}
  }, [pinned]);

  // Measure the actual stage box. The root element only exists once `canvas`
  // has loaded (there is an early return before it), so this must re-run when
  // the canvas arrives — otherwise the ResizeObserver is never attached and
  // the camera keeps using a stale/guessed viewport.
  useLayoutEffect(() => {
    const measure = () => {
      const el = viewportRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        setViewportSize((prev) =>
          Math.abs(prev.w - r.width) < 1 && Math.abs(prev.h - r.height) < 1 ? prev : { w: r.width, h: r.height }
        );
      }
    };
    measure();
    const el = viewportRef.current;
    const ro = el ? new ResizeObserver(measure) : null;
    if (el && ro) ro.observe(el);
    window.addEventListener('resize', measure);
    const raf = window.requestAnimationFrame(measure);
    return () => { ro?.disconnect(); window.removeEventListener('resize', measure); window.cancelAnimationFrame(raf); };
  }, [canvas?.id]);



  useEffect(() => {
    const onFs = () => setIsFs(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const bumpIdle = useCallback(() => {
    setChromeHidden(false);
    if (idleTimer.current) window.clearTimeout(idleTimer.current);
    if (pinned) return;
    idleTimer.current = window.setTimeout(() => setChromeHidden(true), 2500);
  }, [pinned]);
  useEffect(() => { bumpIdle(); return () => { if (idleTimer.current) window.clearTimeout(idleTimer.current); }; }, [bumpIdle]);

  const toggleFs = useCallback(async () => {
    try {
      if (!document.fullscreenElement) await viewportRef.current?.requestFullscreen();
      else await document.exitFullscreen();
    } catch {}
  }, []);

  type PathStep =
    | { kind: 'overview' }
    | { kind: 'topic'; topicId: string; x: number; y: number; w: number; h: number; zoom: number; rotation: number; transition: 'zoom' | 'pan' | 'fade' }
    | { kind: 'subframe'; topicId: string | null; label: string | null; x: number; y: number; w: number; h: number; zoom: number; rotation: number; transition: 'zoom' | 'pan' | 'fade' }
    | { kind: 'free'; label: string | null; x: number; y: number; w: number; h: number; zoom: number; rotation: number; transition: 'zoom' | 'pan' | 'fade' };

  const path = useMemo<PathStep[]>(() => {
    const out: PathStep[] = [{ kind: 'overview' }];
    // Frames whose parent is set are reached by zooming INTO the parent —
    // they must never appear as their own top-level step in the path or the
    // Cinematic playthrough will visit the same card twice.
    const topLevelFrames = frames.filter((f) => !(f as any).parent_frame_id);
    const topLevelFrameIds = new Set(topLevelFrames.map((f) => f.id));
    if (steps.length > 0) {
      steps
        .filter((s) => !s.hidden)
        .sort((a, b) => a.step_index - b.step_index)
        .forEach((s) => {
          if (s.kind === 'topic') {
            const f = frames.find((x) => x.id === s.ref_id);
            if (!f || f.hidden) return;
            if (!topLevelFrameIds.has(f.id)) return;
            out.push({ kind: 'topic', topicId: f.topic_id, x: f.x, y: f.y, w: (f.width || 1600), h: (f.height || 900), zoom: f.zoom, rotation: f.rotation, transition: (s.enter_transition as any) || 'zoom' });
          } else if (s.kind === 'subframe') {
            const sf = subframes.find((x) => x.id === s.ref_id);
            if (!sf) return;
            out.push({ kind: 'subframe', topicId: sf.topic_id, label: sf.label, x: sf.x, y: sf.y, w: (sf.width || 1200), h: (sf.height || 700), zoom: sf.zoom, rotation: sf.rotation, transition: (s.enter_transition as any) || 'zoom' });
          } else {
            const ff = freeFrames.find((x) => x.id === s.ref_id);
            if (!ff) return;
            out.push({ kind: 'free', label: ff.label, x: ff.x, y: ff.y, w: ff.width, h: ff.height, zoom: ff.zoom, rotation: ff.rotation, transition: (s.enter_transition as any) || 'zoom' });
          }
        });
      // Topics added after the path was saved have no step yet — append them
      // in frame order so they are still reachable and can be driven by the
      // podcast player instead of being skipped entirely.
      const covered = new Set(
        steps.filter((s) => s.kind === 'topic').map((s) => s.ref_id)
      );
      topLevelFrames
        .filter((f) => !f.hidden && !covered.has(f.id))
        .sort((a, b) => a.order_index - b.order_index)
        .forEach((f) => {
          out.push({ kind: 'topic', topicId: f.topic_id, x: f.x, y: f.y, w: (f.width || 1600), h: (f.height || 900), zoom: f.zoom, rotation: f.rotation, transition: (f.enter_transition as any) || 'zoom' });
        });
    } else {

      // Fallback: legacy behaviour when no explicit path exists yet
      topLevelFrames.filter((f) => !f.hidden).sort((a, b) => a.order_index - b.order_index).forEach((f) => {
        out.push({ kind: 'topic', topicId: f.topic_id, x: f.x, y: f.y, w: (f.width || 1600), h: (f.height || 900), zoom: f.zoom, rotation: f.rotation, transition: f.enter_transition as any });
      });
    }
    return out;
  }, [steps, frames, subframes, freeFrames]);

  const activeStep = path[index];

  /** Index of the externally driven topic in the path, -1 while its frame /
   *  presentation step has not loaded yet. */
  const controlledIndex = useMemo(
    () => (controlledTopicId ? path.findIndex((s) => s.kind === 'topic' && s.topicId === controlledTopicId) : -1),
    [controlledTopicId, path]
  );

  /** True while a driver asked for a topic we cannot place yet. Rendering the
   *  overview in that window is what produced the "slide is tiny" flash. */
  const awaitingControlledTopic = !!controlledTopicId && controlledIndex < 0;
  const controlledCameraPending = isCameraPending(controlledTopicId, activeStep);

  // External driver: lock index to a specific topic's frame in the path.
  useEffect(() => {
    if (controlledIndex >= 0) setIndex(controlledIndex);
  }, [controlledIndex]);

  // Self-heal: if the driver has a topic but the camera drifted to the
  // overview (late data, remount, path rebuild), re-target the topic.
  useEffect(() => {
    if (controlledIndex >= 0 && path[index]?.kind === 'overview') setIndex(controlledIndex);
  }, [controlledIndex, index, path]);

  // Seed mode (Presenter Cinematic): jump to the requested topic once the path
  // exists, then never touch the index again — the presenter drives.
  const seedDoneRef = useRef(false);
  useEffect(() => {
    if (controlledTopicId || !initialTopicId || seedDoneRef.current) return;
    const i = path.findIndex((s) => s.kind === 'topic' && s.topicId === initialTopicId);
    if (i >= 0) { seedDoneRef.current = true; setIndex(i); }
  }, [controlledTopicId, initialTopicId, path]);

  // Report hand-driven slide changes upward so the host stays in sync.
  useEffect(() => {
    if (controlledTopicId || !onTopicChange) return;
    if (activeStep?.kind === 'topic' && activeStep.topicId) onTopicChange(activeStep.topicId);
  }, [activeStep, controlledTopicId, onTopicChange]);

  // External driver: sync the media zoom overlay from a parent controller.
  useEffect(() => {
    if (controlledMedia === undefined) return;
    const instruction = controlledMedia?.url
      ? { url: controlledMedia.url, type: controlledMedia.type, name: controlledMedia.name, list: [] as { url: string; type: string; name: string }[], idx: 0 }
      : null;
    setZoomMedia((prev) => {
      if (prev?.manual) {
        // Never yank away an image the viewer opened by hand — but remember
        // the instruction so narration-driven media resumes the moment the
        // manual image is closed.
        pendingControlledRef.current = { value: instruction };
        return prev;
      }
      pendingControlledRef.current = null;
      return instruction;
    });
  }, [controlledMedia?.url, controlledMedia?.type, controlledMedia?.name, mediaSyncKey]);

  /** Single close path for a manually enlarged slide image: hands control
   *  straight back to the narration driver. */
  const closeZoom = useCallback(() => {
    const pending = pendingControlledRef.current;
    pendingControlledRef.current = null;
    setZoomMedia(pending ? pending.value : null);
  }, []);



  // Auto-advance timer — advances step every N seconds when enabled
  useEffect(() => {
    if (!autoAdvance || path.length <= 1) return;
    const t = window.setInterval(() => {
      setIndex((i) => (i >= path.length - 1 ? 0 : i + 1));
    }, Math.max(2, autoSecs) * 1000);
    return () => window.clearInterval(t);
  }, [autoAdvance, autoSecs, path.length]);

  const activeTopicId = activeStep && 'topicId' in activeStep ? activeStep.topicId : null;
  const activeTopic = useMemo(
    () => (course.topics || []).find((t) => t.id === activeTopicId),
    [activeTopicId, course.topics]
  );
  const activeMedia = useMemo(
    () => {
      const media = activeTopic ? getMediaForTopic(activeTopic.id) : [];
      return allowedMediaIdSet ? media.filter((m) => allowedMediaIdSet.has(m.id)) : media;
    },
    [activeTopic, getMediaForTopic, allowedMediaIdSet]
  );

  // One-per-session cue that slide images can be tapped to enlarge. Shown the
  // first time a viewer lands on a topic whose slide actually has images.
  useEffect(() => {
    if (!activeTopic || zoomMedia) return;
    if (!/<img/i.test(activeTopic.content || '')) return;
    try {
      if (sessionStorage.getItem('inkd.zoomHint.seen') === '1') return;
      sessionStorage.setItem('inkd.zoomHint.seen', '1');
    } catch { /* private mode — show once per mount instead */ }
    setZoomHint(true);
    const t = window.setTimeout(() => setZoomHint(false), 4500);
    return () => window.clearTimeout(t);
  }, [activeTopic?.id]);

  const goFrame = useCallback((dir: 1 | -1) => {
    closeZoom();
    setIndex((i) => {
      const cur = path[i];
      const sig = (s: PathStep | undefined) =>
        !s ? '' : s.kind === 'overview'
          ? 'overview'
          : `${Math.round(s.x)}:${Math.round(s.y)}:${Math.round(s.w)}:${Math.round(s.h)}:${s.zoom}:${s.rotation}`;
      const curSig = sig(cur);
      // Walk forward/back skipping any adjacent steps that would land the
      // camera on the exact same viewport (subframes stacked on top of the
      // parent frame, etc.) — otherwise the badge counter increments while
      // the view stays put.
      let n = i + dir;
      while (n >= 0 && n <= path.length - 1 && sig(path[n]) === curSig) {
        n += dir;
      }
      if (n < 0 || n > path.length - 1) return i;
      return n;
    });
  }, [path, closeZoom]);

  const goStart = useCallback(() => {
    closeZoom();
    setIndex(0);
  }, [closeZoom]);

  const goOverview = useCallback(() => {
    closeZoom();
    const oi = path.findIndex((s) => s.kind === 'overview');
    setIndex(oi >= 0 ? oi : 0);
  }, [path, closeZoom]);

  const jumpToTopic = useCallback((topicId: string) => {
    closeZoom();
    const i = path.findIndex((s) => s.kind === 'topic' && s.topicId === topicId);
    if (i >= 0) setIndex(i);
  }, [path, closeZoom]);

  /** Prezi-style "click outside to zoom out". If we're inside a subframe,
   *  step up to that subframe's parent topic. Otherwise fall back to the
   *  Overview step. */
  const zoomOutToParent = useCallback(() => {
    closeZoom();
    const cur = path[index];
    if (!cur) return;
    if (cur.kind === 'subframe' && cur.topicId) {
      const pi = path.findIndex((s) => s.kind === 'topic' && s.topicId === cur.topicId);
      if (pi >= 0) { setIndex(pi); return; }
    }
    const oi = path.findIndex((s) => s.kind === 'overview');
    setIndex(oi >= 0 ? oi : 0);
  }, [path, index, closeZoom]);

  const goEnd = useCallback(() => {
    closeZoom();
    setIndex(Math.max(0, path.length - 1));
  }, [path.length, closeZoom]);

  const showZoomMediaAt = useCallback((idx: number) => {
    if (activeMedia.length === 0 || idx < 0 || idx >= activeMedia.length) return false;
    const m = activeMedia[idx];
    setZoomMedia({ url: m.url, type: m.type, name: m.display_name, fileName: (m as any).name, posterUrl: (m as any).poster_url ?? null, list: activeMedia, idx });
    return true;
  }, [activeMedia]);

  /** Open an arbitrary list (used by click-to-enlarge on embedded images). */
  const showZoomList = useCallback((list: { url: string; type: string; name: string }[], idx: number) => {
    if (!list.length) return;
    const i = Math.min(Math.max(idx, 0), list.length - 1);
    setZoomMedia({ ...list[i], list, idx: i, manual: true });
  }, []);

  const goMedia = useCallback((dir: 1 | -1) => {
    const side = dir === 1 ? 'right' : 'left';
    // Navigate inside a manually opened list (embedded slide images) first.
    if (zoomMedia?.manual && zoomMedia.list.length > 0) {
      const next = zoomMedia.idx + dir;
      if (next < 0 || next >= zoomMedia.list.length) {
        edgeNudgeRef.current(side, dir === 1 ? 'Last image on this slide' : 'First image on this slide');
        return;
      }
      setZoomMedia({ ...zoomMedia.list[next], list: zoomMedia.list, idx: next, manual: true });
      return;
    }
    if (activeMedia.length === 0) {
      edgeNudgeRef.current(side, 'No media on this slide');
      return;
    }
    if (!zoomMedia || zoomMedia.list.length === 0) {
      showZoomMediaAt(dir === 1 ? 0 : activeMedia.length - 1);
      return;
    }
    const nextIdx = zoomMedia.idx + dir;
    if (nextIdx < 0 || nextIdx >= activeMedia.length) {
      edgeNudgeRef.current(side, dir === 1 ? 'Last media on this slide' : 'First media on this slide');
      return;
    }
    showZoomMediaAt(nextIdx);
  }, [activeMedia.length, showZoomMediaAt, zoomMedia]);


  /** Delegated click handler: any <img> inside slide HTML opens the lightbox. */
  const handleSlideImageClick = useCallback((e: React.MouseEvent<HTMLElement>) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    // The visible magnifier is a ::after pseudo-element on `.inkd-zoomable`.
    // Browsers report that click as targeting the wrapper, not the <img>, so
    // accepting IMG-only targets made the affordance itself inert.
    const clickedImage = target.tagName === 'IMG'
      ? target as HTMLImageElement
      : target.closest('.inkd-zoomable')?.querySelector('img');
    if (!clickedImage) return;
    const root = e.currentTarget;
    const imgs = Array.from(root.querySelectorAll('img'));
    const list = imgs
      .map((img) => ({ url: img.getAttribute('src') || '', type: 'image', name: img.getAttribute('alt') || 'Image' }))
      .filter((i) => !!i.url);
    const idx = imgs.indexOf(clickedImage);
    if (!list.length) return;
    e.preventDefault();
    e.stopPropagation();
    showZoomList(list, Math.max(0, idx));
  }, [showZoomList]);

  const canPrevFrame = index > 0;
  const canNextFrame = index < path.length - 1;
  // Arrow guards follow whichever list is actually open: the manually opened
  // slide-image list when the viewer tapped an image, otherwise the topic's
  // attached media.
  const openList = zoomMedia?.manual && zoomMedia.list.length > 0 ? zoomMedia.list : null;
  const canPrevMedia = openList
    ? zoomMedia!.idx > 0
    : activeMedia.length > 0 && (!zoomMedia || zoomMedia.idx > 0);
  const canNextMedia = openList
    ? zoomMedia!.idx < openList.length - 1
    : activeMedia.length > 0 && (!zoomMedia || zoomMedia.idx < activeMedia.length - 1);

  useEffect(() => {
    if (!activeStep || !canvas) return;
    // Never place the camera from an unmeasured viewport — that is what made
    // the first paint land at overview scale in Podcast Canvas.
    if (viewportSize.w <= 0 || viewportSize.h <= 0) return;
    // Hold still while the driver's topic frame is still loading.
    if (awaitingControlledTopic) return;
    let tx: number, ty: number, finalScale: number, rot = 0;
    if (activeStep.kind === 'overview') {
      const scale = Math.min(viewportSize.w / canvas.width, viewportSize.h / canvas.height) * 0.85;
      finalScale = scale * zoomBoost;
      tx = viewportSize.w / 2 - (canvas.width / 2) * finalScale;
      ty = viewportSize.h / 2 - (canvas.height / 2) * finalScale;
    } else {
      const w = activeStep.w * activeStep.zoom;
      const h = activeStep.h * activeStep.zoom;
      const scale = Math.min(viewportSize.w / w, viewportSize.h / h) * 0.9;
      finalScale = scale * zoomBoost;
      // Correct camera math for rotated ("angulated") frames.
      // The world div uses origin-top-left; framer-motion composes transforms
      // as translate → rotate → scale, so the frame's world-space center
      // (cx, cy) is first rotated around (0,0) by `rot`. We compute where
      // that rotated point lands and translate so it hits viewport center —
      // otherwise rotated frames drift off-screen and appear blank.
      const cx = activeStep.x + w / 2;
      const cy = activeStep.y + h / 2;
      rot = -activeStep.rotation;
      const θ = (rot * Math.PI) / 180;
      const cosT = Math.cos(θ);
      const sinT = Math.sin(θ);
      const rx = cx * cosT - cy * sinT;
      const ry = cx * sinT + cy * cosT;
      tx = viewportSize.w / 2 - rx * finalScale;
      ty = viewportSize.h / 2 - ry * finalScale;
    }
    const first = !cameraPlacedRef.current;
    cameraPlacedRef.current = true;
    const dur = activeStep.kind !== 'overview' && activeStep.transition === 'fade'
      ? 0.7
      : (canvas.default_transition_ms ?? 1400) / 1000;
    // First placement is instant so the deck never flashes at overview scale.
    controls.start({
      x: tx, y: ty, scale: finalScale, rotate: rot,
      transition: first ? { duration: 0 } : { duration: dur, ease: [0.22, 1, 0.36, 1] },
    });
  }, [activeStep, canvas, viewportSize, controls, zoomBoost, awaitingControlledTopic]);


  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (shouldIgnoreShortcut(e)) return;
      bumpIdle();
      // Ignore keys typed into inputs/textareas (rail has no inputs, but be safe).
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement | null)?.isContentEditable) return;
      // In controlled mode (e.g. Podcast Canvas) narration drives the deck.
      // Esc closes a manual zoom / exits; ←/→ only browse a manually opened
      // image list and nudge at its edges instead of stealing slide control.
      if (hideChrome) {
        if (e.key === 'Escape') {
          e.preventDefault();
          // A manually enlarged slide image closes first, then we exit.
          if (zoomMedia?.manual) { closeZoom(); return; }
          onExit();
          return;
        }
        if (zoomMedia?.manual && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
          e.preventDefault();
          goMedia(e.key === 'ArrowRight' ? 1 : -1);
        }
        return;

      }

      // Shift+D / Shift+L toggles (drawing / laser)
      if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'D' || e.key === 'd')) { e.preventDefault(); setDrawing((v) => !v); return; }
      if (drawing && ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z')) return;
      if (e.key === '.') { e.preventDefault(); window.dispatchEvent(new CustomEvent('presenter-toggle-blackout')); return; }
      // Escape: exit zoom first, then fullscreen, then close cinematic
      if (e.key === 'Escape') {
        e.preventDefault();
        if (drawing) { setDrawing(false); return; }
        if (zoomMedia) { closeZoom(); return; }
        if (document.fullscreenElement) { document.exitFullscreen().catch(() => {}); return; }
        onExit();
        return;
      }
      if (drawing) return;
      // Zoom overlay open: media and frame navigation stay separate.
      if (zoomMedia) {
        if (e.key === 'ArrowLeft') {
          e.preventDefault(); goMedia(-1);
          return;
        }
        if (e.key === 'ArrowRight' || e.key === ' ' || e.code === 'Space' || e.key === 'PageDown') {
          e.preventDefault();
          if (e.key === 'PageDown') goFrame(1);
          else goMedia(1);
          return;
        }
        if (e.key === 'ArrowUp' || e.key === 'PageUp') {
          e.preventDefault(); goFrame(-1); return;
        }
        if (e.key === 'ArrowDown') {
          e.preventDefault(); goFrame(1); return;
        }
        return;
      }
      // No overlay: ↑/↓ walk frames/topics; ←/→ walk media of current topic.
      if (e.key === 'ArrowUp' || e.key === 'PageUp') {
        e.preventDefault(); goFrame(-1); return;
      }
      if (e.key === 'ArrowDown' || e.key === 'PageDown') {
        e.preventDefault(); goFrame(1); return;
      }
      if (e.key === 'ArrowRight' || e.key === ' ' || e.code === 'Space') {
        e.preventDefault();
        goMedia(1);
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goMedia(-1);
        return;
      }
      if (e.key === 'Home') {
        e.preventDefault(); goStart();
      } else if (e.key === 'End') {
        e.preventDefault(); goEnd();
      } else if (e.key === 'f' || e.key === 'F') {
        toggleFs();
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        setZoomBoost((z) => Math.min(3, +(z + 0.15).toFixed(2)));
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        setZoomBoost((z) => Math.max(0.4, +(z - 0.15).toFixed(2)));
      } else if (e.key === '0') {
        e.preventDefault(); setZoomBoost(1);
      } else if (e.key === 'o' || e.key === 'O') {
        e.preventDefault(); goOverview();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [path.length, onExit, zoomMedia, closeZoom, bumpIdle, toggleFs, goFrame, goMedia, goStart, goEnd, goOverview, drawing, hideChrome]);

  // Copy-guard: disable right-click and drag inside the presenter
  useEffect(() => {
    const block = (e: Event) => e.preventDefault();
    const el = viewportRef.current;
    if (!el) return;
    el.addEventListener('contextmenu', block);
    el.addEventListener('dragstart', block);
    return () => { el.removeEventListener('contextmenu', block); el.removeEventListener('dragstart', block); };
  }, []);

  const uploadBackground = useCallback(async (file: File) => {
    try {
      const adminName = getAdminName(getLicenseFromSession()) || 'inkd';
      const { data: userData } = await supabase.auth.getUser();
      const uid = userData.user?.id || 'anon';
      const { optimizeUploadFile } = await import('@/lib/mediaOptimize');
      const ready = await optimizeUploadFile(file, { maxDimension: 2560, quality: 0.86, minBytesToOptimize: 450_000 });
      const ext = ready.file.name.split('.').pop() || 'webp';
      const objPath = `${adminName}/${uid}/canvas-bg-${Date.now()}.${ext}`;
      const { data: upData, error } = await supabase.storage.from('media').upload(objPath, ready.file, {
        contentType: ready.file.type || undefined,
        upsert: true,
      });
      if (error) throw error;
      if (upData?.signedUrl) {
        const { primeSignedMediaUrl } = await import('@/lib/mediaUrl');
        primeSignedMediaUrl(objPath, upData.signedUrl);
      }
      const { data: pub } = supabase.storage.from('media').getPublicUrl(objPath);
      await updateCanvas({ background_url: pub.publicUrl });
    } catch (err) {
      console.error('[cinematic] background upload failed', err);
    }
  }, [updateCanvas]);

  if (!canvas || path.length === 0) {
    return (
      <div className="fixed inset-0 z-50 bg-black flex items-center justify-center text-white">
        <div className="text-center">
          <p className="mb-4">This course has no cinematic canvas yet.</p>
          <Button onClick={onExit} variant="outline">Exit</Button>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={viewportRef}
      data-drawing-stage="1"
      className={containerClassName ?? "fixed inset-0 z-[100] overflow-hidden"}

      onMouseMove={bumpIdle}
      onClick={(e) => {
        bumpIdle();
        if (hideChrome || drawing) return;
        // Prezi-style: click on empty canvas area zooms out to parent or overview.
        const target = e.target as HTMLElement | null;
        if (!target) return;
        if (target.closest('[data-topic-card]') || target.closest('[data-presenter-chrome]')) return;
        if (zoomMedia) return;
        if (activeStep?.kind === 'overview') return;
        zoomOutToParent();
      }}
      style={{
        background: canvas.background_color || '#0a0a0a',
        cursor: chromeHidden ? 'none' : 'default',
      }}
    >
      {edgeNudge.element}

      <motion.div
        className="absolute top-0 left-0 origin-top-left"
        style={{
          width: canvas.width,
          height: canvas.height,
          background: canvas.background_color || '#0a0a0a',
          visibility: controlledCameraPending ? 'hidden' : 'visible',
        }}
        animate={controls}
        initial={false}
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
              filter: 'saturate(1.04) brightness(0.9)',
              opacity: 1,
            }}
          />
        )}
        {canvas.background_url && (
          <div
            aria-hidden
            className="absolute inset-0 pointer-events-none"
            style={{
              backgroundImage:
                "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='220' height='220'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/></filter><rect width='100%' height='100%' filter='url(%23n)' opacity='0.5'/></svg>\"), radial-gradient(ellipse at center, transparent 0%, transparent 58%, rgba(0,0,0,0.48) 100%)",
              backgroundSize: '220px 220px, cover',
              mixBlendMode: 'soft-light',
              opacity: 0.12,
            }}
          />
        )}
        {(course.topics || []).map((topic) => {
          const frame = frames.find((f) => f.topic_id === topic.id);
          if (!frame || frame.hidden) return null;
          // Nested (child) topic frames are rendered inside their parent's
          // cinematic step, not as standalone overlapping cards.
          if ((frame as any).parent_frame_id) return null;
          const w = (frame.width || 1600) * frame.zoom;
          const h = (frame.height || 900) * frame.zoom;
          const topicMedia = getMediaForTopic(topic.id);
          const media = allowedMediaIdSet ? topicMedia.filter((m) => allowedMediaIdSet.has(m.id)) : topicMedia;
          const frameOpacity = typeof frame.opacity === 'number' ? frame.opacity : 1;
          const isTransparent = frame.transparent_card || frame.background_color === 'transparent';
          const frameBgUrl = resolveBg(frame.background_url);
          const frameBg = frameBgUrl
            ? `center/cover no-repeat url(${frameBgUrl})`
            : isTransparent
              ? 'transparent'
              : (frame.background_color || 'hsl(var(--background) / 0.88)');
          const openZoom = (m: any, list: any[]) => {
            const idx = list.findIndex((x) => x.id === m.id);
            setZoomMedia({ url: m.url, type: m.type, name: m.display_name, fileName: m.name, posterUrl: m.poster_url ?? null, list, idx: Math.max(0, idx) });
          };
          return (
            <div
              key={topic.id}
              data-topic-card="1"
              className="absolute rounded-3xl overflow-hidden shadow-2xl cursor-pointer"
              onClick={(e) => {
                // Only intercept when the camera isn't already focused on
                // this topic — lets nested buttons (media thumbs) keep working.
                if (activeStep?.kind === 'topic' && (activeStep as any).topicId === topic.id) {
                  e.stopPropagation();
                  return;
                }
                e.stopPropagation();
                jumpToTopic(topic.id);
              }}
              title="Jump to this topic"
              style={{
                left: frame.x,
                top: frame.y,
                width: w,
                height: h,
                transform: `rotate(${frame.rotation}deg)`,
              }}
            >
              <div
                className="absolute inset-0"
                style={{
                  background: frameBg,
                  opacity: frameOpacity,
                  backdropFilter: isTransparent && !frame.background_url ? 'blur(6px)' : undefined,
                }}
              />
              {frame.background_url && <div className="absolute inset-0 bg-background/35" />}
              {/* Prezi-style viewport scaler — inner content is authored at a
                  fixed 1600×900 base, then uniformly scaled to fill the frame's
                  actual size. Enlarging or shrinking the frame proportionally
                  scales every child (text, media, padding). */}
              {(() => {
                const baseW = 1600, baseH = 900;
                const s = Math.min(w / baseW, h / baseH);
                return (
              <div
                className="absolute top-0 left-0 origin-top-left inkd-text-template"
                style={{ width: baseW, height: baseH, transform: `scale(${s})` }}
              >
              <TextTemplateStyle templateId={(topic as any)?.text_template} />
              {isStageHtml(topic.content || '') ? (
                // Free-placement stage: full-bleed, no prose or fixed type size
                // so the authored 16:9 layout is preserved exactly. Images get
                // the same tap-to-enlarge affordance as flowing slides.
                <div className="relative w-full h-full text-foreground">
                  <div
                    className="w-full h-full"
                    onClick={handleSlideImageClick}
                    dangerouslySetInnerHTML={{ __html: markZoomableImages(sanitizeHtml(resolveHtml(topic.content || ''))) }}
                  />
                </div>
              ) : (
              <div className="relative w-full h-full p-16 pb-44 flex flex-col text-foreground">
                <div className="flex-1 flex flex-col overflow-hidden">
                  <h1 className="text-8xl font-bold mb-8 tracking-tight">{topic.title}</h1>
                  {/* Flowing content is authored inside a fixed 736px column in
                      the editor (images carry pixel widths relative to it), so
                      we re-render at that exact width and zoom it up. Anything
                      else makes embedded images look smaller than authored. */}
                  <div className="flex-1 overflow-y-auto scrollbar-thin pr-4">
                    <div
                      className="prose prose-invert max-w-none inkd-slide-content cursor-zoom-in"
                      style={{ width: authoredWidth, zoom: authoringScale(1600 - 128, authoredWidth) }}
                      onClick={handleSlideImageClick}
                      dangerouslySetInnerHTML={{ __html: markZoomableImages(sanitizeHtml(resolveHtml(topic.content || ''))) }}
                    />
                  </div>
                </div>


                {media.length > 0 && !hideFrameMedia && (
                  <div className="absolute bottom-0 left-0 right-0 p-8 bg-gradient-to-t from-background/95 to-transparent">
                    <div className="flex gap-4 overflow-x-auto scrollbar-thin pb-2">
                      {media.map((m, mediaIndex) => (
                        <button
                          key={m.id}
                          onClick={(e) => { e.stopPropagation(); openZoom(m, media); }}
                          className="flex-shrink-0 w-56 h-32 rounded-xl overflow-hidden border-2 border-border/50 bg-background/60 cursor-zoom-in relative"
                          title="Click to zoom"
                        >
                          <span className="absolute top-2 left-2 z-10 rounded bg-background/80 px-2 py-0.5 text-xs text-foreground">{mediaIndex + 1}</span>
                          {m.type === 'image' ? (
                            <ResilientMediaImage src={m.url || ''} alt={m.display_name} className="w-full h-full object-cover" />
                          ) : m.type === 'video' ? (
                            <video src={m.url} className="w-full h-full object-cover" muted playsInline />
                          ) : m.type === 'model' ? (
                            <div className="relative w-full h-full bg-neutral-900 flex items-center justify-center">
                              {m.poster_url ? (
                                <img src={m.poster_url} alt={m.display_name} className="w-full h-full object-contain" />
                              ) : (
                                <span className="text-3xl">🧊</span>
                              )}
                              <span className="absolute bottom-1 right-1 rounded bg-black/70 px-1.5 text-[10px] text-white">3D</span>
                            </div>
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-5xl">📄</div>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              )}
              </div>

                );
              })()}
            </div>
          );
        })}
      </motion.div>

      {/* Chrome — floating collapsible rail on the right, never covers the card.
          Hidden entirely when the presenter is externally driven (Podcast Canvas). */}
      {!hideChrome && (
      <div data-presenter-chrome="1" className={`transition-opacity duration-500 ${chromeHidden ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}>
        {/* Bottom-left cluster — step badge + regular-view toggle, out of the
            way of the topic card. Everything else lives in the right rail. */}
        <div
          className="absolute bottom-3 left-3 z-[70] flex items-center gap-2"
          onMouseDown={(e) => e.preventDefault()}
        >
          {onSwitchToRegular && (
            <button
              onClick={onSwitchToRegular}
              tabIndex={-1}
              className="flex items-center gap-1.5 text-[11px] text-white bg-black/60 hover:bg-black/80 backdrop-blur px-2.5 py-1.5 rounded-full"
              title="Switch to regular presenter"
            >
              <Presentation className="h-3.5 w-3.5" />
              <span>Regular view</span>
            </button>
          )}
          <div className="text-[11px] text-white/85 bg-black/55 backdrop-blur px-2.5 py-1 rounded-full tabular-nums max-w-[55vw] truncate">
            {index + 1}/{path.length}
            {activeStep?.kind === 'overview' ? ' · Overview' : ''}
            {activeStep?.kind === 'topic' && activeTopic ? ` · ${activeTopic.title}` : ''}
            {activeStep?.kind === 'subframe' ? ` · ${activeTopic?.title ?? ''} › ${activeStep.label || 'sub'}` : ''}
            {activeStep?.kind === 'free' ? ` · ${activeStep.label || 'Free'}` : ''}
            {activeMedia.length > 0 ? ` · ${activeMedia.length} media` : ''}
          </div>
        </div>

        {/* Floating rail — collapsible, right edge, works in portrait/landscape.
            Rail navigation and keyboard hotkeys are mapped to the same actions. */}
        <div
          className="absolute top-1/2 right-2 -translate-y-1/2 z-[70] flex items-center gap-1.5"
          onMouseDown={(e) => e.preventDefault() /* keep focus off buttons so Space stays a hotkey */}
        >
          <button
            onClick={() => setRailOpen((o) => !o)}
            className="h-9 w-6 rounded-l-lg bg-black/60 hover:bg-black/80 text-white flex items-center justify-center backdrop-blur"
            title={railOpen ? 'Hide controls' : 'Show controls'}
            aria-label={railOpen ? 'Hide controls' : 'Show controls'}
            tabIndex={-1}
          >
            {railOpen ? <ChevronsRight className="h-4 w-4" /> : <ChevronsLeft className="h-4 w-4" />}
          </button>
          {railOpen && (
            <div className="flex items-start gap-1.5">
              {/* Secondary column — appears when auto-advance is on (settings) */}
              {autoAdvance && (
                <div className="flex flex-col gap-1 bg-black/60 backdrop-blur p-2 rounded-2xl shadow-2xl text-white text-[11px] w-24">
                  <div className="opacity-80">Every</div>
                  <input
                    type="number" min={2} max={120} value={autoSecs}
                    onChange={(e) => setAutoSecs(Math.max(2, Math.min(120, parseInt(e.target.value || '6', 10))))}
                    className="bg-white/10 rounded px-1.5 py-1 text-white text-center tabular-nums"
                    tabIndex={-1}
                  />
                  <div className="opacity-60 text-center">seconds</div>
                </div>
              )}
                {/* Secondary column — background swap */}
              {bgOpen && (
                <div className="flex flex-col gap-1.5 bg-black/60 backdrop-blur p-2 rounded-2xl shadow-2xl text-white text-[11px] w-40">
                  <div className="opacity-80">Canvas background</div>
                  <input
                    ref={bgInputRef} type="file" accept="image/*" className="hidden"
                    onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadBackground(f); e.target.value = ''; }}
                  />
                  <Button size="sm" variant="secondary" tabIndex={-1} onClick={() => bgInputRef.current?.click()}>Upload image</Button>
                  <input
                    type="url" placeholder="or paste URL"
                    className="bg-white/10 rounded px-1.5 py-1 text-white placeholder:text-white/40"
                    onKeyDown={(e) => { if (e.key === 'Enter') { updateCanvas({ background_url: (e.target as HTMLInputElement).value || null }); (e.target as HTMLInputElement).value=''; } }}
                  />
                  <Button size="sm" variant="ghost" tabIndex={-1} className="text-white/80" onClick={() => updateCanvas({ background_url: null })}>Clear</Button>
                </div>
              )}
              {/* Primary column */}
              <div className="flex flex-col gap-0.5 bg-black/60 backdrop-blur p-1 rounded-2xl shadow-2xl">
                {/* Mode dropdown — quick switch back to regular presenter */}
                {onSwitchToRegular && (
                  <>
                    <select
                      tabIndex={-1}
                      value="cinematic"
                      onChange={(e) => { if (e.target.value === 'regular') onSwitchToRegular(); }}
                      onMouseDown={(e) => e.stopPropagation()}
                      className="text-[10px] bg-white/10 text-white rounded-md px-1.5 py-1 border-0 focus:outline-none w-24"
                      title="Presentation mode"
                    >
                      <option value="cinematic">Cinematic</option>
                      <option value="regular">Regular</option>
                    </select>
                    <div className="h-px bg-white/10 mx-1 my-1" />
                  </>
                )}
                {/* Navigation: rail and hotkeys mirror these actions. */}
                <Button size="icon" className="min-h-[44px] min-w-[44px]" variant="ghost" tabIndex={-1} disabled={!canPrevFrame} onClick={goStart} title="Start (Home)">
                  <SkipBack className="h-4 w-4 text-white" />
                </Button>
                <Button size="icon" className="min-h-[44px] min-w-[44px]" variant="ghost" tabIndex={-1} onClick={goOverview} title="Zoom out to overview (O)">
                  <LayoutGrid className="h-4 w-4 text-white" />
                </Button>
                <Button size="icon" className="min-h-[44px] min-w-[44px]" variant="ghost" tabIndex={-1} disabled={!canPrevFrame} onClick={() => goFrame(-1)} title="Previous frame/topic (↑ / PageUp)">
                  <ChevronUp className="h-4 w-4 text-white" />
                </Button>
                <Button size="icon" className="min-h-[44px] min-w-[44px]" variant="ghost" tabIndex={-1} disabled={!canNextFrame} onClick={() => goFrame(1)} title="Next frame/topic (↓ / PageDown)">
                  <ChevronDown className="h-4 w-4 text-white" />
                </Button>
                <Button size="icon" className="min-h-[44px] min-w-[44px]" variant="ghost" tabIndex={-1} disabled={!canNextFrame} onClick={goEnd} title="End">
                  <SkipForward className="h-4 w-4 text-white" />
                </Button>
                <div className="h-px bg-white/10 mx-1" />
                <Button size="icon" className="min-h-[44px] min-w-[44px]" variant="ghost" tabIndex={-1} disabled={!canPrevMedia} onClick={() => goMedia(-1)} title="Previous media (←)">
                  <ChevronLeft className="h-4 w-4 text-white" />
                </Button>
                <Button size="icon" className="min-h-[44px] min-w-[44px]" variant="ghost" tabIndex={-1} disabled={!canNextMedia} onClick={() => goMedia(1)} title="Next media (→ / Space)">
                  <ChevronRight className="h-4 w-4 text-white" />
                </Button>
                <div className="h-px bg-white/10 mx-1" />
                {/* Pin */}
                <Button size="icon" className="min-h-[44px] min-w-[44px]" variant="ghost" tabIndex={-1} onClick={() => setPinned((p) => !p)} title={pinned ? 'Unpin controls' : 'Pin controls'} aria-pressed={pinned}>
                  {pinned ? <Pin className="h-4 w-4 text-amber-300" /> : <PinOff className="h-4 w-4 text-white" />}
                </Button>
                <div className="h-px bg-white/10 mx-1" />
                {/* Zoom */}
                <Button size="icon" className="min-h-[44px] min-w-[44px]" variant="ghost" tabIndex={-1} onClick={() => setZoomBoost((z) => Math.min(3, +(z + 0.15).toFixed(2)))} title="Zoom in (+)">
                  <Plus className="h-4 w-4 text-white" />
                </Button>
                <Button size="icon" className="min-h-[44px] min-w-[44px]" variant="ghost" tabIndex={-1} onClick={() => setZoomBoost((z) => Math.max(0.4, +(z - 0.15).toFixed(2)))} title="Zoom out (−)">
                  <Minus className="h-4 w-4 text-white" />
                </Button>
                <Button size="icon" className="min-h-[44px] min-w-[44px]" variant="ghost" tabIndex={-1} onClick={() => setZoomBoost(1)} title="Reset zoom (0)">
                  <span className="text-white text-[10px] leading-none">1:1</span>
                </Button>
                <div className="h-px bg-white/10 mx-1" />
                {/* Tools */}
                <Button size="icon" className="min-h-[44px] min-w-[44px]" variant="ghost" tabIndex={-1} onClick={() => setDrawing((v) => !v)} title="Toggle draw (D)" aria-pressed={drawing}>
                  <Pencil className={`h-4 w-4 ${drawing ? 'text-amber-300' : 'text-white'}`} />
                </Button>
                <Button size="icon" className="min-h-[44px] min-w-[44px]" variant="ghost" tabIndex={-1} onClick={() => window.dispatchEvent(new CustomEvent('presenter-toggle-laser'))} title="Laser pointer (L)" aria-label="Laser pointer (L)">
                  <MousePointer2 className="h-4 w-4 text-white" />
                </Button>
                <Button size="icon" className="min-h-[44px] min-w-[44px]" variant="ghost" tabIndex={-1} onClick={() => window.dispatchEvent(new CustomEvent('presenter-toggle-blackout'))} title="Blackout (B)" aria-label="Blackout (B)">
                  <Eye className="h-4 w-4 text-white" />
                </Button>
                <div className="h-px bg-white/10 mx-1" />
                <Button size="icon" className="min-h-[44px] min-w-[44px]" variant="ghost" tabIndex={-1} onClick={() => window.dispatchEvent(new CustomEvent('presenter-toggle-spotlight'))} aria-label="Spotlight (S)" title="Spotlight (S)"><span className="text-white">S</span></Button>
                <Button size="icon" className="min-h-[44px] min-w-[44px]" variant="ghost" tabIndex={-1} onClick={() => window.dispatchEvent(new CustomEvent('presenter-toggle-magnifier'))} aria-label="Magnifier (M)" title="Magnifier (M)"><span className="text-white">M</span></Button>
                <Button size="icon" className="min-h-[44px] min-w-[44px]" variant="ghost" tabIndex={-1} onClick={() => window.dispatchEvent(new CustomEvent('presenter-toggle-whiteout'))} aria-label="Whiteout (W)" title="Whiteout (W)"><span className="text-white">W</span></Button>
                {/* Auto-advance */}
                <Button size="icon" className="min-h-[44px] min-w-[44px]" variant="ghost" tabIndex={-1} onClick={() => setAutoAdvance((v) => !v)} title={autoAdvance ? 'Stop auto-advance' : 'Start auto-advance'} aria-pressed={autoAdvance}>
                  {autoAdvance ? <Pause className="h-4 w-4 text-amber-300" /> : <Play className="h-4 w-4 text-white" />}
                </Button>
                {/* Background */}
                {canEdit && (
                  <Button size="icon" className="min-h-[44px] min-w-[44px]" variant="ghost" tabIndex={-1} onClick={() => setBgOpen((v) => !v)} title="Change canvas background" aria-pressed={bgOpen}>
                    <ImageIcon className={`h-4 w-4 ${bgOpen ? 'text-amber-300' : 'text-white'}`} />
                  </Button>
                )}
                {/* Topic nav — jump to any topic frame while presenting */}
                <Button size="icon" className="min-h-[44px] min-w-[44px]" variant="ghost" tabIndex={-1} onClick={() => setTopicNavOpen((v) => !v)} title="Topic navigator" aria-pressed={topicNavOpen}>
                  <LayoutGrid className={`h-4 w-4 ${topicNavOpen ? 'text-amber-300' : 'text-white'}`} />
                </Button>
                <div className="h-px bg-white/10 mx-1" />
                <Button size="icon" className="min-h-[44px] min-w-[44px]" variant="ghost" tabIndex={-1} onClick={toggleFs} title="Fullscreen (F)">
                  {isFs ? <Minimize className="h-4 w-4 text-white" /> : <Maximize className="h-4 w-4 text-white" />}
                </Button>
                <Button size="icon" className="min-h-[44px] min-w-[44px]" variant="ghost" tabIndex={-1} onClick={onExit} title="Exit (Esc)">
                  <X className="h-4 w-4 text-white" />
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* Key hint — bottom-center, out of the way of topic cards */}
        <div className="hidden md:block absolute bottom-3 left-1/2 -translate-x-1/2 z-20 text-[11px] text-white/60 bg-black/45 backdrop-blur px-2.5 py-1 rounded-full">
          ↑/↓ frame · ←/→ media · Space media · Home/End · +/− zoom · F full · Esc
        </div>
      </div>
      )}

      {/* Topic navigator pane — floating list of every topic step so the
          presenter can jump directly. Hidden in hideChrome mode so podcast
          canvas viewers only see the cinematic camera. */}
      {!hideChrome && topicNavOpen && (
        <div data-presenter-chrome="1" className="absolute top-16 left-3 z-[75] w-64 max-h-[70vh] overflow-y-auto scrollbar-thin rounded-2xl bg-black/75 backdrop-blur border border-white/10 shadow-2xl p-2 text-white">
          <div className="flex items-center justify-between px-2 py-1 mb-1">
            <span className="text-[11px] uppercase tracking-wider text-white/60">Topics</span>
            <button onClick={() => setTopicNavOpen(false)} className="text-white/60 hover:text-white" aria-label="Close">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <button
            onClick={() => { goOverview(); }}
            className={`w-full text-left px-2 py-1.5 rounded-md text-xs flex items-center gap-2 ${activeStep?.kind === 'overview' ? 'bg-primary/40 text-white' : 'hover:bg-white/10 text-white/85'}`}
          >
            <LayoutGrid className="h-3.5 w-3.5" /> Overview
          </button>
          <div className="h-px bg-white/10 my-1" />
          {(course.topics || []).map((t, i) => {
            const isActive = activeTopicId === t.id;
            const hasFrame = frames.some((f) => f.topic_id === t.id && !(f as any).parent_frame_id);
            return (
              <button
                key={t.id}
                onClick={() => { if (hasFrame) jumpToTopic(t.id); }}
                disabled={!hasFrame}
                className={`w-full text-left px-2 py-1.5 rounded-md text-xs flex items-center gap-2 truncate ${isActive ? 'bg-primary/40 text-white' : hasFrame ? 'hover:bg-white/10 text-white/85' : 'text-white/40 cursor-not-allowed'}`}
                title={hasFrame ? t.title : `${t.title} — no canvas frame`}
              >
                <span className="tabular-nums text-white/50 w-5">{i + 1}</span>
                <span className="truncate">{t.title}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Tap-to-enlarge cue (once per session) */}
      <AnimatePresence>
        {zoomHint && !zoomMedia && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 z-40 rounded-full bg-background/85 backdrop-blur px-4 py-1.5 text-xs text-foreground shadow-lg border border-border/60"
          >
            Tap any image to enlarge
          </motion.div>
        )}
      </AnimatePresence>

      {/* Click-to-zoom media overlay */}
      <AnimatePresence>
      {zoomMedia && (
        <motion.div
          key={zoomMedia.url}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.45, ease: [0.4, 0, 0.2, 1] }}
          className={`absolute inset-0 z-40 flex items-center justify-center ${hideChrome && !zoomMedia.manual ? 'cursor-default' : 'cursor-zoom-out'}`}
          onClick={() => { if (!hideChrome || zoomMedia.manual) closeZoom(); }}
        >
          {/* Dim backdrop is screen-only; never captured into drawing exports. */}
          <div
            aria-hidden
            data-capture-ignore="1"
            className={`absolute inset-0 pointer-events-none ${hideChrome && !zoomMedia.manual ? 'bg-black/80' : 'bg-black/95'}`}
          />
          {(!hideChrome || zoomMedia.manual) && (
            <button
              onClick={(e) => { e.stopPropagation(); closeZoom(); }}
              className="absolute top-4 right-4 p-3 bg-white/10 hover:bg-white/20 rounded-lg text-white"
            >
              <X className="h-5 w-5" />
            </button>
          )}
          {zoomMedia.list.length > 1 && (
            <>
              <button
                disabled={zoomMedia.idx === 0}
                onClick={(e) => { e.stopPropagation(); goMedia(-1); }}
                className="absolute left-4 top-1/2 -translate-y-1/2 p-3 bg-white/10 hover:bg-white/20 disabled:opacity-30 rounded-full text-white"
              >
                <ChevronLeft className="h-6 w-6" />
              </button>
              <button
                disabled={zoomMedia.idx === zoomMedia.list.length - 1}
                onClick={(e) => { e.stopPropagation(); goMedia(1); }}
                className="absolute right-4 top-1/2 -translate-y-1/2 p-3 bg-white/10 hover:bg-white/20 disabled:opacity-30 rounded-full text-white"
              >
                <ChevronRight className="h-6 w-6" />
              </button>
            </>
          )}
          <motion.div
            key={`inner-${zoomMedia.url}`}
            initial={{ scale: 0.92, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.96, opacity: 0 }}
            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
            data-drawing-capture-target="active"
            className="relative z-10 flex flex-col items-center justify-center max-w-[85vw] max-h-[82vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {zoomMedia.type === 'image' ? (
              <ResilientMediaImage data-capture-media="1" src={zoomMedia.url} alt={zoomMedia.name} referrerPolicy="no-referrer" className="max-w-[85vw] max-h-[78vh] object-contain rounded-xl shadow-2xl" />
            ) : zoomMedia.type === 'model' ? (
              <ModelViewer
                url={zoomMedia.url}
                name={zoomMedia.fileName || zoomMedia.name}
                posterUrl={zoomMedia.posterUrl ?? null}

                cameraLocked={drawing}
                className="w-[85vw] h-[78vh] rounded-xl shadow-2xl bg-neutral-900"
              />
            ) : zoomMedia.type === 'video' ? (
              <video data-capture-media="1" ref={zoomVideoRef} src={zoomMedia.url} controls autoPlay className="max-w-[85vw] max-h-[78vh] rounded-xl shadow-2xl" />
            ) : (
              <iframe src={zoomMedia.url} title={zoomMedia.name} className="w-[85vw] h-[78vh] bg-white rounded-xl shadow-2xl" />
            )}
            <p className="text-center text-white/80 text-sm mt-3">{zoomMedia.name}</p>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

      <PresenterOverlays enabled={!hideChrome && !drawing} />
      {/* Drawing overlay — movable dock, exports as PNG or GIF. */}
      {drawing && (
        <div className="absolute inset-0 z-[55]">
          <DrawingCanvas
            onClose={() => setDrawing(false)}
            currentTopic={activeTopic ? { title: activeTopic.title, courseTitle: course.title } : undefined}
          />
        </div>
      )}
    </div>
  );
}
