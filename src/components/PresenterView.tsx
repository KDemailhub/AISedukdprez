import { useAppContext } from '@/contexts/AppContext';
import { useCourses } from '@/hooks/useCourses';
import { useMedia, MediaItem } from '@/hooks/useMedia';
import { useSignedUrl, useMediaHtml } from '@/hooks/useSignedMediaUrl';
import { canonicalMediaUrl } from '@/lib/mediaUrl';
import { useLicense } from '@/contexts/LicenseContext';
import { useToastContext } from '@/hooks/useToast.tsx';
import { useState, useRef, useEffect, useLayoutEffect, useMemo, useCallback } from 'react';
import {
  ChevronDown, Presentation, BookOpen, FileText, Maximize, Minimize, X, Menu,
  ChevronLeft, ChevronRight, ChevronsUpDown, Pencil, Settings2, List,
  Image as ImageIcon, ZoomIn, ZoomOut, RotateCcw, Sparkles, Target, Focus, Moon, Sun,
  ChevronUp, Pin, PinOff, ListOrdered, AlignCenter
} from 'lucide-react';
import { Download, Box } from 'lucide-react';
import { exportCanvasBundle } from '@/lib/canvasExport';
import { OfflineExportDialog } from '@/components/canvas/OfflineExportDialog';
import { motion, AnimatePresence } from 'framer-motion';
import { useIsMobile, useCompactLayout } from '@/hooks/use-mobile';
import {
  APPLE_EASE,
  computeBuildStepTransition,
  getAdjacentSlideImageUrls,
  getNavigationDirection,
  getSlideMotionVariants,
  type SlideTransitionStyle,
} from '@/lib/uxCraft';

export type TransitionType = SlideTransitionStyle;
import { cn } from '@/lib/utils';
import { TextTemplateStyle } from '@/components/presentation/TextTemplateStyle';
import { PresenterNavigation } from './presenter/PresenterNavigation';
import { DrawingCanvas } from './presenter/DrawingCanvas';
import { ModelViewer } from '@/components/media/ModelViewer';
import { ResilientMediaImage } from '@/components/media/ResilientMediaImage';
import { sanitizeHtml } from '@/lib/sanitizeHtml';
import { isStageHtml } from '@/components/editor/StagePlacementLayer';
import { StageSlide } from '@/components/presentation/StageSlide';
import { authoringScale, slideFormatWidth, markZoomableImages, slideImageFromTarget } from '@/lib/authoringLayout';

import { KnowledgeChat } from './KnowledgeChat';
import {
  Sheet,
  SheetContent,
  SheetTitle,
} from '@/components/ui/sheet';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { CinematicPresenter } from './canvas/CinematicPresenter';
import { SectionErrorBoundary } from './SectionErrorBoundary';
import { PresenterOverlays } from './presenter/PresenterOverlays';
import { RotateHint } from './presentation/RotateHint';
import { useAutoHideChrome } from '@/hooks/useAutoHideChrome';
import { useTopicFrames } from '@/hooks/useTopicFrames';
import { useCourseCanvas } from '@/hooks/useCourseCanvas';
import { useEdgeNudge } from '@/components/presentation/EdgeNudge';
import { EmptyState } from '@/components/ui/page-shell';
import { shouldIgnoreShortcut } from '@/lib/keyboard';
import { startTimedEvent } from '@/lib/telemetry';


export function PresenterView() {
  const { selectedCourseId, setSelectedCourseId, selectedTopicId, setSelectedTopicId } = useAppContext();
  const { courses, updateCourse, updateTopic } = useCourses();
  const { getMediaForTopic, mediaItems, uploadMediaBlob, bulkAddTags, linkMediaToTopic, fetchReferencedMedia } = useMedia();
  const { canPresent, canAccessCourse, canEdit } = useLicense();
  const { addToast } = useToastContext();
  // End-of-media cue: flashes an edge light when ←/→ has nowhere left to go.
  const edgeNudge = useEdgeNudge();
  const edgeNudgeRef = useRef(edgeNudge.nudge);
  useEffect(() => { edgeNudgeRef.current = edgeNudge.nudge; }, [edgeNudge.nudge]);

  // Activity: one presenter session, with how long it ran. Tier 2, silent.
  useEffect(() => {
    const end = startTimedEvent('presenter_start');
    return () => { end('presenter_end'); };
  }, []);

  // Media state
  const [expandedMedia, setExpandedMedia] = useState<MediaItem | null>(null);
  const [expandedZoom, setExpandedZoom] = useState(1);

  // Embedded (inline) slide images opened by clicking them on the slide.
  const [inlineImage, setInlineImage] = useState<{ url: string; name: string; list: { url: string; name: string }[]; idx: number } | null>(null);
  // Measured presenter content column → zoom factor for authored 736px HTML.
  const contentColumnRef = useRef<HTMLDivElement>(null);
  const [contentZoom, setContentZoom] = useState(1);
  useEffect(() => { setInlineImage(null); }, [selectedTopicId]);
  const inlineImageRef = useRef<{ url: string; name: string; list: { url: string; name: string }[]; idx: number } | null>(null);
  inlineImageRef.current = inlineImage;

  // Keep the authored column proportional to the presenter column at any width.
  useLayoutEffect(() => {
    const el = contentColumnRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 0) setContentZoom((prev) => {
        const next = authoringScale(w, authoredWidth);
        return Math.abs(prev - next) < 0.005 ? prev : next;
      });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('orientationchange', measure);
    return () => { ro.disconnect(); window.removeEventListener('orientationchange', measure); };
  });

  /** Delegated click: any embedded slide image enlarges in a lightbox. */
  const handleInlineImageClick = useCallback((e: React.MouseEvent<HTMLElement>) => {
    const target = slideImageFromTarget(e.target);
    if (!target) return;
    const imgs = Array.from(e.currentTarget.querySelectorAll('img'));
    const list = imgs
      .map((img) => ({ url: img.getAttribute('src') || '', name: img.getAttribute('alt') || 'Image' }))
      .filter((i) => !!i.url);
    if (!list.length) return;
    e.stopPropagation();
    setInlineImage({ ...list[Math.max(0, imgs.indexOf(target as HTMLImageElement))], list, idx: Math.max(0, imgs.indexOf(target as HTMLImageElement)) });
  }, []);
  const [showDrawingCanvas, setShowDrawingCanvas] = useState(false);
  // Mirror of PresenterOverlays' internal state so the toolbar buttons can
  // show a pressed/active look instead of silently dimming the room.
  const [overlayState, setOverlayState] = useState({ laser: false, spotlight: false, blackout: false, whiteout: false, magnifier: false });
  useEffect(() => {
    const onState = (e: Event) => setOverlayState((e as CustomEvent).detail);
    window.addEventListener('presenter-overlay-state', onState as EventListener);
    return () => window.removeEventListener('presenter-overlay-state', onState as EventListener);
  }, []);
  const [showBackgroundMenu, setShowBackgroundMenu] = useState(false);
  const [cinematicOpen, setCinematicOpen] = useState(false);
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('presenter-cinematic-active', { detail: cinematicOpen }));
    return () => { window.dispatchEvent(new CustomEvent('presenter-cinematic-active', { detail: false })); };
  }, [cinematicOpen]);
  const [transitionType, setTransitionType] = useState<TransitionType>(() => {
    try { return (localStorage.getItem('inkd-transition') as TransitionType) || 'fade'; } catch { return 'fade'; }
  });
  const [slideDirection, setSlideDirection] = useState<-1 | 0 | 1>(1);
  const prevTopicIndexRef = useRef<number>(-1);
  const [buildStepsEnabled, setBuildStepsEnabled] = useState<boolean>(() => {
    try { return localStorage.getItem('inkd-build-steps') === '1'; } catch { return false; }
  });
  const [buildTotalSteps, setBuildTotalSteps] = useState(0);
  const [buildCurrentStep, setBuildCurrentStep] = useState(1);
  const [emphasisMode, setEmphasisMode] = useState(false);
  const preloadedUrlsRef = useRef<Set<string>>(new Set());
  const [showTransitionMenu, setShowTransitionMenu] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<{ loaded: number; total: number; message?: string } | null>(null);

  // UI state
  const [expandedCourses, setExpandedCourses] = useState<Set<string>>(new Set());
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showSidebar, setShowSidebar] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const isMobile = useIsMobile();
  const compactNavigation = useCompactLayout();
  // Auto-hiding presenter chrome (toolbar + carousel + bottom navigation).
  const chrome = useAutoHideChrome({ idleMs: 3000, storageKey: 'inkd-presenter-chrome-pinned' });

  // Filter courses based on license
  const accessibleCourses = courses.filter(c => canAccessCourse(c.id)).map(c => ({
    ...c,
    topics: c.topics?.filter(t => (t as any).status !== 'draft') || []
  }));

  const course = accessibleCourses.find(c => c.id === selectedCourseId);
  /** Authoring column width for this course's slide format (see authoringLayout). */
  const authoredWidth = slideFormatWidth((course as any)?.slide_format);
  const topic = course?.topics?.find(t => t.id === selectedTopicId);
  const topicIds = useMemo(() => course?.topics?.map((item) => item.id) ?? [], [course?.topics]);
  const { frames } = useTopicFrames(course?.id ?? null, topicIds);
  const { canvas: courseCanvas } = useCourseCanvas(course?.id ?? null);
  const topicFrame = frames.find((frame) => frame.topic_id === topic?.id);
  const attachedMedia = topic ? getMediaForTopic(topic.id) : [];

  // "Current view" media = the media the user is currently featuring on this slide.
  // Falls back to the first linked media on the topic.
  const currentSlideMedia: MediaItem | null = expandedMedia || attachedMedia[0] || null;

  // Effective slide background: per-slide override wins over the course default.
  const storedBackgroundUrl =
    topicFrame?.background_url || (topic as any)?.background_url || courseCanvas?.background_url || (course as any)?.background_url || null;
  // Files live in a private bucket, so display needs a short-lived signed link.
  const effectiveBackgroundUrl = useSignedUrl(storedBackgroundUrl);
  const effectiveBackgroundColor = topicFrame?.background_color || courseCanvas?.background_color || undefined;
  // Pictures typed into the slide text carry a stored address; sign those too.
  const topicHtml = useMediaHtml(topic?.content || '');

  const imageLibrary = useMemo(
    () => mediaItems.filter((m) => m.type === 'image').slice(0, 60),
    [mediaItems]
  );

  const canEditBackground = canEdit && !!topic && !!course;

  /** Build the offline (file://) presentation bundle for the current course. */
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const handleOfflineExport = async (includeWatermark: boolean) => {
    if (!course || exporting) return;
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
      console.error('[PresenterView] offline export failed', err);
      addToast(`Export failed: ${err?.message || 'Could not build offline bundle'}`, 'error');
    } finally {
      setExporting(false);
      setExportProgress(null);
    }
  };

  const setSlideBackground = async (url: string | null) => {
    if (!topic) return;
    try {
      // Store the stable address, never an expiring signed link.
      await updateTopic(topic.id, { background_url: canonicalMediaUrl(url) } as any);
      addToast(url ? 'Slide background updated' : 'Slide background cleared', 'success');
    } catch (err) {
      addToast('Failed to update slide background', 'error');
    }
  };

  const setCourseBackground = async (url: string | null) => {
    if (!course) return;
    try {
      await updateCourse(course.id, { background_url: canonicalMediaUrl(url) } as any);
      addToast(url ? 'Course default background updated' : 'Course background cleared', 'success');
    } catch (err) {
      addToast('Failed to update course background', 'error');
    }
  };

  // Fetch cross-namespace / soft-deleted referenced media for presenter
  useEffect(() => {
    if (!topic) return;
    const mediaIds = attachedMedia.map(m => m.id);
    if (mediaIds.length > 0) {
      fetchReferencedMedia(mediaIds);
    }
  }, [topic?.id, attachedMedia.length, fetchReferencedMedia]);
  // Detect if content has a template applied - hide media carousel to avoid duplication
  const hasTemplate = topic?.content?.includes('template-two-col') || 
                      topic?.content?.includes('template-hero') || 
                      topic?.content?.includes('template-quote') || 
                      topic?.content?.includes('template-timeline') || 
                      topic?.content?.includes('template-checklist');
  // Show carousel whenever media is linked — templates render inline copies,
  // but authors still expect the presenter strip to open the zoom viewer.
  const showMediaCarousel = attachedMedia.length > 0;

  const startCourse = (courseId: string, cinematic: boolean) => {
    const first = accessibleCourses.find(c => c.id === courseId)?.topics?.[0];
    if (!first) { addToast('This course has no published topics to present', 'info'); return; }
    handleNavigate(courseId, first.id);
    setShowSidebar(false);
    setCinematicOpen(cinematic);
  };

  const toggleCourse = (courseId: string) => {
    setSelectedCourseId(courseId);
    const newExpanded = new Set(expandedCourses);
    if (newExpanded.has(courseId)) {
      newExpanded.delete(courseId);
    } else {
      newExpanded.add(courseId);
    }
    setExpandedCourses(newExpanded);
  };

  // Auto-expand current course
  useEffect(() => {
    if (selectedCourseId) {
      setExpandedCourses(prev => new Set([...prev, selectedCourseId]));
    }
  }, [selectedCourseId]);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen();
      setIsFullscreen(true);
    } else {
      document.exitFullscreen();
      setIsFullscreen(false);
    }
  };

  useEffect(() => { setExpandedZoom(1); }, [expandedMedia?.id]);

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  // Track directional movement between slides & reset step-build / emphasis on slide change
  useEffect(() => {
    const topics = course?.topics ?? [];
    const idx = topics.findIndex((t) => t.id === selectedTopicId);
    if (prevTopicIndexRef.current >= 0 && idx >= 0 && idx !== prevTopicIndexRef.current) {
      setSlideDirection(getNavigationDirection(prevTopicIndexRef.current, idx));
    }
    if (idx >= 0) prevTopicIndexRef.current = idx;
    setBuildCurrentStep(1);
    setEmphasisMode(false);
  }, [course?.topics, selectedTopicId]);

  // Preload next & previous slide images silently so advancing slides has zero pop-in
  useEffect(() => {
    const topics = course?.topics ?? [];
    if (!selectedTopicId || topics.length === 0) return;
    const urls = getAdjacentSlideImageUrls(topics, selectedTopicId, getMediaForTopic);
    for (const url of urls) {
      if (preloadedUrlsRef.current.has(url)) continue;
      preloadedUrlsRef.current.add(url);
      const img = new Image();
      img.decoding = 'async';
      img.referrerPolicy = 'no-referrer';
      img.src = url;
    }
  }, [course?.topics, selectedTopicId, getMediaForTopic]);

  // Apply progressive build-in-steps reveal classes to slide items when enabled
  useEffect(() => {
    const root = contentColumnRef.current;
    if (!root) return;
    const frameId = requestAnimationFrame(() => {
      const stageItems = Array.from(root.querySelectorAll<HTMLElement>('.inkd-stage-item'));
      let candidates: HTMLElement[] = stageItems;
      if (candidates.length === 0) {
        const prose = root.querySelector<HTMLElement>('.prose-content');
        if (prose) {
          const listItems = Array.from(prose.querySelectorAll<HTMLElement>('li'));
          const directBlocks = Array.from(prose.children).filter(
            (el): el is HTMLElement =>
              el instanceof HTMLElement &&
              !el.matches('style, script, ul, ol') &&
              (el.textContent?.trim().length || el.querySelector('img')) !== 0,
          );
          candidates = listItems.length >= 2 ? listItems : directBlocks;
        }
      }

      if (!buildStepsEnabled || emphasisMode || candidates.length <= 1) {
        for (const el of candidates) {
          el.classList.remove('inkd-build-item', 'inkd-build-hidden', 'inkd-build-visible');
        }
        setBuildTotalSteps(0);
        return;
      }

      setBuildTotalSteps(candidates.length);
      candidates.forEach((el, i) => {
        el.classList.add('inkd-build-item');
        if (i < buildCurrentStep) {
          el.classList.add('inkd-build-visible');
          el.classList.remove('inkd-build-hidden');
        } else {
          el.classList.add('inkd-build-hidden');
          el.classList.remove('inkd-build-visible');
        }
      });
    });
    return () => cancelAnimationFrame(frameId);
  }, [buildStepsEnabled, buildCurrentStep, selectedTopicId, emphasisMode]);

  // Keyboard navigation for topics and media
  // Refs mirror latest state so a single window-level listener always has
  // fresh data. Fixes ↑/↓ intermittent drop caused by attachedMedia churn.
  const stateRef = useRef({
    expandedMedia,
    showDrawingCanvas,
    cinematicOpen,
    course,
    selectedTopicId,
    attachedMedia,
    buildStepsEnabled,
    buildTotalSteps,
    buildCurrentStep,
  });
  useEffect(() => {
    stateRef.current = {
      expandedMedia,
      showDrawingCanvas,
      cinematicOpen,
      course,
      selectedTopicId,
      attachedMedia,
      buildStepsEnabled,
      buildTotalSteps,
      buildCurrentStep,
    };
  });
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const {
        expandedMedia,
        showDrawingCanvas,
        cinematicOpen,
        course,
        selectedTopicId,
        attachedMedia,
        buildStepsEnabled,
        buildTotalSteps,
        buildCurrentStep,
      } = stateRef.current;
      const typing = shouldIgnoreShortcut(e);
      // D (with or without Shift) opens/closes the full drawing overlay.
      if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'D' || e.key === 'd')) {
        e.preventDefault();
        e.stopPropagation();
        setShowDrawingCanvas((v) => !v);
        return;
      }
      // P toggles progressive step-by-step slide build
      if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && !showDrawingCanvas && !cinematicOpen && (e.key === 'P' || e.key === 'p')) {
        e.preventDefault();
        setBuildStepsEnabled((prev) => {
          const next = !prev;
          try { localStorage.setItem('inkd-build-steps', next ? '1' : '0'); } catch { /* ignore storage quota */ }
          setBuildCurrentStep(1);
          return next;
        });
        return;
      }
      // E toggles quiet emphasis / interlude slide mode
      if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && !showDrawingCanvas && !cinematicOpen && (e.key === 'E' || e.key === 'e')) {
        e.preventDefault();
        setEmphasisMode((v) => !v);
        return;
      }

      // Skip navigation while another modal owns the keyboard. Cinematic has
      // its own handler; drawing should not let arrows/space change slides.
      if (showDrawingCanvas || cinematicOpen || typing) return;

      // An enlarged embedded slide image owns ←/→/Esc while it is open.
      if (inlineImageRef.current) {
        const cur = inlineImageRef.current;
        if (e.key === 'Escape') { e.preventDefault(); setInlineImage(null); return; }
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          if (cur.idx > 0) setInlineImage({ ...cur.list[cur.idx - 1], list: cur.list, idx: cur.idx - 1 });
          else edgeNudgeRef.current('left', 'First image on this slide');
          return;
        }
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          if (cur.idx < cur.list.length - 1) setInlineImage({ ...cur.list[cur.idx + 1], list: cur.list, idx: cur.idx + 1 });
          else edgeNudgeRef.current('right', 'Last image on this slide');
          return;
        }
        return;
      }
      if (expandedMedia) {
        const currentIndex = attachedMedia.findIndex(m => m.id === expandedMedia.id);
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          if (currentIndex > 0) setExpandedMedia(attachedMedia[currentIndex - 1]);
          else edgeNudgeRef.current('left', 'First media on this slide');
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          if (currentIndex < attachedMedia.length - 1) setExpandedMedia(attachedMedia[currentIndex + 1]);
          else edgeNudgeRef.current('right', 'Last media on this slide');
        } else if (e.key === 'Escape') {

          e.preventDefault();
          setExpandedMedia(null);
        }
        // Up/Down (and PageUp/PageDown/Space) should still change topic even
        // while a media is expanded — mirrors canvas cinematic mode.
        else if (e.key === 'ArrowUp' || e.key === 'PageUp' || e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === ' ') {
          const topics = course?.topics ?? [];
          const idx = topics.findIndex(t => t.id === selectedTopicId);
          const dir = (e.key === 'ArrowUp' || e.key === 'PageUp') ? -1 : 1;
          const target = Math.max(0, Math.min(topics.length - 1, (idx < 0 ? 0 : idx + dir)));
          if (topics[target] && topics[target].id !== selectedTopicId) {
            e.preventDefault();
            setExpandedMedia(null);
            setSelectedTopicId(topics[target].id);
          }
        }
        return;
      }

      // Topic navigation (Up/Down/PageUp/PageDown/Space) always wins over
      // media-expand so ↑/↓ move topics even when media is linked.
      const topics = course?.topics ?? [];
      const currentIndex = topics.findIndex(t => t.id === selectedTopicId);
      if (e.key === 'ArrowUp' || e.key === 'PageUp') {
        const buildRes = computeBuildStepTransition({
          enabled: buildStepsEnabled,
          totalSteps: buildTotalSteps,
          currentStep: buildCurrentStep,
          direction: 'prev',
        });
        if (buildRes.handled) {
          e.preventDefault();
          setBuildCurrentStep(buildRes.nextStep);
          return;
        }
        const target = currentIndex <= 0 ? 0 : currentIndex - 1;
        if (topics[target] && topics[target].id !== selectedTopicId) {
          e.preventDefault();
          setSlideDirection(-1);
          setSelectedTopicId(topics[target].id);
        }
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === ' ') {
        const buildRes = computeBuildStepTransition({
          enabled: buildStepsEnabled,
          totalSteps: buildTotalSteps,
          currentStep: buildCurrentStep,
          direction: 'next',
        });
        if (buildRes.handled) {
          e.preventDefault();
          setBuildCurrentStep(buildRes.nextStep);
          return;
        }
        const target = currentIndex < 0 ? 0 : Math.min(currentIndex + 1, topics.length - 1);
        if (topics[target] && topics[target].id !== selectedTopicId) {
          e.preventDefault();
          setSlideDirection(1);
          setSelectedTopicId(topics[target].id);
        }
        return;
      }

      // No media expanded: Left/Right (or Enter) opens the first attached
      // media in large view — mirrors canvas-mode media zoom. With nothing
      // attached, cue the viewer that ↑/↓ is the way forward.
      if (e.key === 'ArrowRight' || e.key === 'Enter') {
        e.preventDefault();
        if (attachedMedia.length > 0) setExpandedMedia(attachedMedia[0]);
        else edgeNudgeRef.current('right', 'No media on this slide');
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (attachedMedia.length > 0) setExpandedMedia(attachedMedia[attachedMedia.length - 1]);
        else edgeNudgeRef.current('left', 'No media on this slide');
        return;
      }

    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [setSelectedTopicId]);

  const handleNavigate = (courseId: string, topicId: string) => {
    const nextCourse = accessibleCourses.find((c) => c.id === courseId);
    const prevCourseIdx = accessibleCourses.findIndex((c) => c.id === selectedCourseId);
    const nextCourseIdx = accessibleCourses.findIndex((c) => c.id === courseId);
    if (courseId !== selectedCourseId) {
      setSlideDirection(getNavigationDirection(prevCourseIdx, nextCourseIdx));
    } else if (nextCourse?.topics) {
      const prevIdx = nextCourse.topics.findIndex((t) => t.id === selectedTopicId);
      const nextIdx = nextCourse.topics.findIndex((t) => t.id === topicId);
      setSlideDirection(getNavigationDirection(prevIdx, nextIdx));
    }
    setSelectedCourseId(courseId);
    setSelectedTopicId(topicId);
    setExpandedMedia(null);
    if (compactNavigation) setMobileSidebarOpen(false);
  };

  // Handle saving drawing from canvas
  const handleSaveDrawing = async (imageBlob: Blob, tags: string[]) => {
    try {
      const filename = `drawing-${topic?.title?.replace(/[^a-z0-9]/gi, '-').toLowerCase() || 'canvas'}-${Date.now()}`;
      const result = await uploadMediaBlob(imageBlob, filename, topic?.id);
      
      if (result.ok) {
        if (tags.length > 0) {
          await bulkAddTags([result.data.id], tags);
        }
        if (topic && course) {
          await linkMediaToTopic(result.data.id, topic.id, topic.title, course.title);
        }
        
        addToast('Drawing saved to library and linked to topic!', 'success');
        setShowDrawingCanvas(false);
      } else {
        const errorResult = result as { ok: false; error: { message: string } };
        addToast(errorResult.error.message, 'error');
      }
    } catch (err) {
      console.error('Save drawing error:', err);
      addToast('Failed to save drawing', 'error');
    }
  };

  // Sidebar content shared between desktop and mobile Sheet
  const sidebarContent = (isNoTopicState: boolean) => (
    <aside className={cn("flex flex-col h-full", isNoTopicState ? "" : "")}>
      <div className={cn("border-b border-border/50", isNoTopicState ? "p-4" : "p-2")}>
        {isNoTopicState ? (
          <h2 className="font-semibold flex items-center gap-2">
            <Presentation className="h-5 w-5 text-primary" />
            Select Content to Present
          </h2>
        ) : (
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-medium text-muted-foreground">Content</h3>
            <div className="flex items-center gap-1">
              <button
                onClick={() => setExpandedCourses(new Set(accessibleCourses.map(c => c.id)))}
                className="p-1.5 hover:bg-muted rounded transition-colors min-h-[32px] min-w-[32px] flex items-center justify-center"
                title="Expand all courses"
              >
                <ChevronsUpDown className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => setExpandedCourses(new Set())}
                className="p-1.5 hover:bg-muted rounded transition-colors text-muted-foreground min-h-[32px] min-w-[32px] flex items-center justify-center"
                title="Collapse all courses"
              >
                <ChevronDown className="h-3.5 w-3.5 -rotate-90" />
              </button>
              {!isMobile && (
                <>
                  <button
                    onClick={() => setShowSidebar(false)}
                    className="p-1.5 hover:bg-muted rounded transition-colors min-h-[32px] min-w-[32px] flex items-center justify-center"
                    title="Hide sidebar"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={toggleFullscreen}
                    className="p-1.5 hover:bg-muted rounded transition-colors min-h-[32px] min-w-[32px] flex items-center justify-center"
                    title={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
                  >
                    {isFullscreen ? <Minimize className="h-3.5 w-3.5" /> : <Maximize className="h-3.5 w-3.5" />}
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
      <div className="flex-1 overflow-y-auto scrollbar-thin p-1.5">
        {accessibleCourses.length === 0 ? (
          <div className="text-center text-muted-foreground py-8">
            <BookOpen className="h-8 w-8 mx-auto mb-3 opacity-50" />
            <p>No courses available</p>
          </div>
        ) : (
          <div className="space-y-1">
            {accessibleCourses.map((c) => (
              <div key={c.id}>
                <button
                  onClick={() => toggleCourse(c.id)}
                  className={cn(
                    'w-full tree-item min-h-[44px]',
                    isNoTopicState ? '' : 'text-xs',
                    c.id === selectedCourseId && 'text-primary'
                  )}
                  title={c.title}
                >
                  <ChevronDown className={cn(
                    'h-4 w-4 transition-transform flex-shrink-0',
                    !expandedCourses.has(c.id) && '-rotate-90'
                  )} />
                  <BookOpen className="h-4 w-4 text-primary flex-shrink-0" />
                  <span className="flex-1 text-left truncate">{c.title}</span>
                  {isNoTopicState && (
                    <span className="text-xs text-muted-foreground">
                      {c.topics?.length || 0} topics
                    </span>
                  )}
                </button>
                
                <div className="flex gap-1 px-2 pb-1">
                  <button disabled={!c.topics?.length} onClick={() => startCourse(c.id, false)} className="min-h-[44px] flex-1 rounded-md border border-border text-xs hover:bg-muted disabled:opacity-40" aria-label={`Start Regular — ${c.title}`}>Regular slides</button>
                  <button disabled={!c.topics?.length} onClick={() => startCourse(c.id, true)} className="min-h-[44px] flex-1 rounded-md border border-border text-xs hover:bg-muted disabled:opacity-40" aria-label={`Start Cinematic — ${c.title}`}>Cinematic</button>
                </div>
                {expandedCourses.has(c.id) && c.topics && (
                  <div className={cn("mt-0.5 space-y-0.5", isNoTopicState ? "ml-6" : "ml-4")}>
                    {c.topics.map((t) => (
                      <button
                        key={t.id}
                        onClick={() => handleNavigate(c.id, t.id)}
                        className={cn(
                          'w-full tree-item pl-2 text-left min-h-[44px]',
                          isNoTopicState ? '' : 'text-xs',
                          t.id === selectedTopicId && 'active'
                        )}
                        title={t.title}
                      >
                        <FileText className="h-4 w-4 flex-shrink-0" />
                        <span className="flex-1 truncate">{t.title}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
      {/* Knowledge Chat in sidebar */}
      {!isNoTopicState && selectedCourseId && (
        <div className="p-2 border-t border-border/50">
          <KnowledgeChat courseId={selectedCourseId || undefined} topicId={selectedTopicId || undefined} />
        </div>
      )}
    </aside>
  );

  // No topic selected
  if (!course || !topic) {
    return (
      <div className="flex-1 flex flex-col sm:flex-row h-full min-h-0">
        {/* Desktop sidebar */}
        {!compactNavigation && (
          <div className="w-80 h-full glass-panel border-r border-border/50">
            {sidebarContent(true)}
          </div>
        )}

        {/* Mobile: Sheet sidebar */}
        {compactNavigation && (
          <Sheet open={mobileSidebarOpen} onOpenChange={setMobileSidebarOpen}>
            <SheetContent side="left" className="w-[300px] p-0">
              <SheetTitle className="sr-only">Courses</SheetTitle>
              {sidebarContent(true)}
            </SheetContent>
          </Sheet>
        )}

        <div className="flex-1 relative flex flex-col gap-4 items-center justify-center px-4 overflow-auto">
          {compactNavigation && (
            <button
              onClick={() => setMobileSidebarOpen(true)}
              className="absolute top-4 left-4 z-20 inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-muted hover:bg-muted/80 border border-border/50 text-sm transition-colors shadow-sm min-h-[44px]"
            >
              <List className="h-4 w-4 text-primary" />
              <span>Courses</span>
            </button>
          )}
          <EmptyState
            icon={Presentation}
            title="Presenter Mode"
            description="Choose a course, then start Regular slides or Cinematic in one tap."
            className="max-w-md"
          />
          <div className="w-full max-w-xl space-y-3 pb-6">
            {accessibleCourses.map(c => <div key={c.id} className="rounded-xl border border-border p-3">
              <p className="font-medium mb-2">{c.title}</p>
              <div className="flex gap-2">
                <button disabled={!c.topics?.length} onClick={() => startCourse(c.id, false)} aria-label={`Present Regular — ${c.title}`} className="min-h-[44px] flex-1 rounded-lg bg-primary text-primary-foreground disabled:opacity-40">Regular slides</button>
                <button disabled={!c.topics?.length} onClick={() => startCourse(c.id, true)} aria-label={`Present Cinematic — ${c.title}`} className="min-h-[44px] flex-1 rounded-lg border border-border hover:bg-muted disabled:opacity-40">Cinematic</button>
              </div>
            </div>)}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex relative overflow-hidden h-full min-h-0">
      {edgeNudge.element}

      {/* Desktop Collapsible sidebar */}
      {!compactNavigation && showSidebar && (
        <div className="w-56 h-full glass-panel border-r border-border/50 flex-shrink-0 z-40 bg-background/95">
          {sidebarContent(false)}
        </div>
      )}

      {/* Mobile sidebar Sheet */}
      {compactNavigation && (
        <Sheet open={mobileSidebarOpen} onOpenChange={setMobileSidebarOpen}>
          <SheetContent side="left" className="w-[280px] p-0">
            <SheetTitle className="sr-only">Courses</SheetTitle>
            {sidebarContent(false)}
          </SheetContent>
        </Sheet>
      )}

      {/* Toggle sidebar button when hidden (desktop) */}
      {!compactNavigation && !showSidebar && (
        <button
          onClick={() => setShowSidebar(true)}
          className="fixed top-4 left-4 z-50 p-2 glass-panel-elevated rounded-lg hover:bg-muted transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center"
          title="Show sidebar"
        >
          <Menu className="h-4 w-4" />
        </button>
      )}

      {/* Main presentation area */}
      <div className="flex-1 flex flex-col h-full overflow-hidden relative">
        <SectionErrorBoundary name="Presenter">
        {/* Toolbar — floats above the slide and slides out of view when idle
            so the presentation owns the full height. */}
        <div
          {...chrome.hoverProps}
          className={cn(
            "absolute top-0 inset-x-0 z-[60] flex items-start gap-2 px-3 py-2 pointer-events-none",
            "transition-all duration-300 ease-out",
            chrome.visible ? "translate-y-0 opacity-100" : "-translate-y-[130%] opacity-0",
            compactNavigation ? "justify-between" : "justify-start",
            "[&>*]:pointer-events-auto"
          )}
        >
          {/* Mobile: Courses button on left */}
          {compactNavigation && (
            <button
              onClick={() => setMobileSidebarOpen(true)}
              className="glass-panel-elevated flex items-center gap-2 px-3 py-2 shadow-lg rounded-lg min-h-[44px]"
            >
              <List className="h-4 w-4 text-primary" />
              <span className="text-xs">Courses</span>
            </button>
          )}

          <div className="glass-panel-elevated flex items-center gap-1 sm:gap-2 px-2 sm:px-3 py-1.5 shadow-lg">
            {/* Transition picker */}
            <div className="relative">
              <button
                onClick={() => setShowTransitionMenu(!showTransitionMenu)}
                className="p-2 rounded-lg hover:bg-muted transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center"
                title="Transition style"
              >
                <Settings2 className="h-4 w-4" />
              </button>
              {showTransitionMenu && (
                <div className="absolute top-full mt-1 left-0 glass-panel-elevated rounded-lg shadow-lg p-2 min-w-[140px] z-50">
                  {(['none', 'fade', 'slide', 'zoom'] as TransitionType[]).map((t) => (
                    <button
                      key={t}
                      onClick={() => {
                        setTransitionType(t);
                        try { localStorage.setItem('inkd-transition', t); } catch { /* ignore storage quota */ }
                        setShowTransitionMenu(false);
                      }}
                      className={cn(
                        'w-full text-left px-3 py-2 rounded text-xs capitalize transition-colors min-h-[44px]',
                        transitionType === t ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'
                      )}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button
              onClick={() => setShowDrawingCanvas(true)}
              className="p-2 rounded-lg hover:bg-muted transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center"
              title="Open Drawing Canvas"
            >
              <Pencil className="h-4 w-4" />
            </button>

            {/* Laser pointer (also toggles via L / Shift+L) */}
            <button
              onClick={() => window.dispatchEvent(new CustomEvent('presenter-toggle-laser'))}
              aria-pressed={overlayState.laser}
              className={cn(
                'p-2 rounded-lg transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center',
                overlayState.laser ? 'bg-primary text-primary-foreground ring-2 ring-primary' : 'hover:bg-muted'
              )}
              title={overlayState.laser ? 'Laser pointer is ON — click or press L to turn off' : 'Laser pointer (L)'}
            >
              <Target className={cn("h-4 w-4", overlayState.laser ? "text-primary-foreground" : "text-red-500")} />
            </button>

            {/* Spotlight (also toggles via S / Shift+S) */}
            <button
              onClick={() => window.dispatchEvent(new CustomEvent('presenter-toggle-spotlight'))}
              aria-pressed={overlayState.spotlight}
              className={cn(
                'p-2 rounded-lg transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center',
                overlayState.spotlight ? 'bg-primary text-primary-foreground ring-2 ring-primary' : 'hover:bg-muted'
              )}
              title={overlayState.spotlight ? 'Spotlight is ON — click or press S to turn off' : 'Spotlight (S)'}
            >
              <Focus className="h-4 w-4" />
            </button>

            <button
              onClick={() => window.dispatchEvent(new CustomEvent('presenter-toggle-blackout'))}
              aria-pressed={overlayState.blackout}
              className={cn(
                'p-2 rounded-lg transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center',
                overlayState.blackout ? 'bg-primary text-primary-foreground ring-2 ring-primary' : 'hover:bg-muted'
              )}
              title={overlayState.blackout ? 'Blackout is ON — click or press B to turn off' : 'Blackout (B)'}
            >
              <Moon className="h-4 w-4" />
            </button>

            <button
              onClick={() => window.dispatchEvent(new CustomEvent('presenter-toggle-whiteout'))}
              aria-pressed={overlayState.whiteout}
              className={cn(
                'p-2 rounded-lg transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center',
                overlayState.whiteout ? 'bg-primary text-primary-foreground ring-2 ring-primary' : 'hover:bg-muted'
              )}
              title={overlayState.whiteout ? 'Whiteout is ON — click or press W to turn off' : 'Whiteout (W)'}
            >
              <Sun className="h-4 w-4" />
            </button>

            <button onClick={() => window.dispatchEvent(new CustomEvent('presenter-toggle-magnifier'))} aria-label="Magnifier (M)" aria-pressed={overlayState.magnifier} className="min-h-[44px] min-w-[44px] p-2 squircle-sm tap-press hover:bg-muted"><ZoomIn className="h-4 w-4" /></button>

            {/* Step-by-step progressive reveal ("Build in steps", shortcut P) */}
            <button
              onClick={() => {
                setBuildStepsEnabled((prev) => {
                  const next = !prev;
                  try { localStorage.setItem('inkd-build-steps', next ? '1' : '0'); } catch { /* ignore storage quota */ }
                  setBuildCurrentStep(1);
                  return next;
                });
              }}
              aria-pressed={buildStepsEnabled}
              aria-label="Build in steps (P)"
              className={cn(
                'p-2 squircle-sm tap-press min-h-[44px] min-w-[44px] flex items-center justify-center',
                buildStepsEnabled ? 'bg-primary text-primary-foreground ring-2 ring-primary' : 'hover:bg-muted'
              )}
              title={buildStepsEnabled ? 'Step-by-step reveal ON (P) — Space/↓ reveals next item' : 'Build slide in steps (P)'}
            >
              <ListOrdered className="h-4 w-4" />
            </button>

            {/* Emphasis / Interlude quiet takeaway slide (shortcut E) */}
            <button
              onClick={() => setEmphasisMode((v) => !v)}
              aria-pressed={emphasisMode}
              aria-label="Emphasis slide (E)"
              className={cn(
                'p-2 squircle-sm tap-press min-h-[44px] min-w-[44px] flex items-center justify-center',
                emphasisMode ? 'bg-primary text-primary-foreground ring-2 ring-primary' : 'hover:bg-muted'
              )}
              title={emphasisMode ? 'Emphasis slide ON (E) — click to return to full slide' : 'Emphasis / Interlude slide (E)'}
            >
              <AlignCenter className="h-4 w-4" />
            </button>

            {/* Cinematic (Prezi-style) mode toggle */}
            {course && (
              <button
                onClick={() => setCinematicOpen(true)}
                className="p-2 squircle-sm tap-press hover:bg-muted min-h-[44px] min-w-[44px] flex items-center justify-center"
                title="Cinematic mode"
              >
                <Sparkles className="h-4 w-4 text-amber-500" />
              </button>
            )}

            {/* Offline bundle export */}
            {course && (
              <button
                onClick={() => setExportDialogOpen(true)}
                disabled={exporting}
                className="p-2 rounded-lg hover:bg-muted transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center disabled:opacity-50"
                title="Export offline presentation (ZIP)"
              >
                <Download className={cn('h-4 w-4', exporting && 'animate-pulse text-primary')} />
              </button>
            )}
            <OfflineExportDialog
              open={exportDialogOpen}
              onOpenChange={setExportDialogOpen}
              onConfirm={({ includeWatermark }) => handleOfflineExport(includeWatermark)}
            />
            {exportProgress && (
              <span className="hidden sm:inline text-[11px] text-muted-foreground whitespace-nowrap">
                {exportProgress.message} {exportProgress.total > 1 ? `${exportProgress.loaded}/${exportProgress.total}` : ''}
              </span>
            )}

            {/* Background */}
            {canEditBackground && (
              <Popover open={showBackgroundMenu} onOpenChange={setShowBackgroundMenu}>
                <PopoverTrigger asChild>
                  <button
                    className="p-2 rounded-lg hover:bg-muted transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center"
                    title="Slide background"
                  >
                    <ImageIcon className="h-4 w-4" />
                  </button>
                </PopoverTrigger>
                <PopoverContent className="w-80 p-3 bg-popover border border-border" align="start">
                  <div className="space-y-3">
                    <div>
                      <p className="text-xs font-semibold mb-1">Current slide</p>
                      <div className="flex flex-wrap gap-1.5">
                        {currentSlideMedia?.type === 'image' && (
                          <button
                            onClick={() => setSlideBackground(currentSlideMedia.url)}
                            className="px-2 py-1 rounded bg-primary text-primary-foreground text-xs hover:bg-primary/90"
                          >
                            Use currently displayed media
                          </button>
                        )}
                        <button
                          onClick={() => setSlideBackground(null)}
                          className="px-2 py-1 rounded bg-muted text-xs hover:bg-muted/80"
                        >
                          Clear
                        </button>
                      </div>
                    </div>
                    <div>
                      <p className="text-xs font-semibold mb-1">Course default</p>
                      <div className="flex flex-wrap gap-1.5">
                        {currentSlideMedia?.type === 'image' && (
                          <button
                            onClick={() => setCourseBackground(currentSlideMedia.url)}
                            className="px-2 py-1 rounded bg-primary/20 text-primary text-xs hover:bg-primary/30"
                          >
                            Set current media as course default
                          </button>
                        )}
                        <button
                          onClick={() => setCourseBackground(null)}
                          className="px-2 py-1 rounded bg-muted text-xs hover:bg-muted/80"
                        >
                          Clear course default
                        </button>
                      </div>
                    </div>
                    {imageLibrary.length > 0 && (
                      <div>
                        <p className="text-xs font-semibold mb-1">Pick from library (this slide)</p>
                        <div className="grid grid-cols-4 gap-1 max-h-40 overflow-y-auto scrollbar-thin">
                          {imageLibrary.map((m) => (
                            <button
                              key={m.id}
                              onClick={() => setSlideBackground(m.url)}
                              className="aspect-square rounded overflow-hidden border border-border/50 hover:border-primary"
                              title={m.display_name}
                            >
                              <ResilientMediaImage
                                src={m.url}
                                alt={m.display_name}
                                loading="lazy"
                                decoding="async"
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </PopoverContent>
              </Popover>
            )}
            
            <div className="w-px h-4 bg-border" />
            
            <button
              onClick={toggleFullscreen}
              className="p-2 rounded-lg hover:bg-muted transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center"
              title={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
            >
              {isFullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
            </button>

            <button
              onClick={chrome.togglePinned}
              className={cn(
                "p-2 rounded-lg transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center",
                chrome.pinned ? "bg-primary/20 text-primary" : "hover:bg-muted"
              )}
              title={chrome.pinned ? "Unpin controls (auto-hide)" : "Pin controls (always visible)"}
            >
              {chrome.pinned ? <Pin className="h-4 w-4" /> : <PinOff className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Content Area with transitions */}
        <div
          ref={contentRef}
          data-drawing-stage="1"
          className="flex-1 overflow-y-auto scrollbar-thin relative pt-14"

          style={{
            backgroundImage: effectiveBackgroundUrl ? `url("${effectiveBackgroundUrl}")` : undefined,
            backgroundColor: effectiveBackgroundColor,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
          }}
        >
          {effectiveBackgroundUrl && (
            <div data-capture-ignore="1" className="absolute inset-0 bg-background/55 pointer-events-none" />
          )}

          {/* Locked slide counter & step-build indicator — fixed coordinates across every slide */}
          {course.topics && course.topics.length > 0 && (
            <div
              data-capture-ignore="1"
              className="fixed sm:absolute top-4 right-4 sm:right-6 z-20 flex items-center gap-2 text-xs text-muted-foreground/85 select-none"
            >
              {buildStepsEnabled && buildTotalSteps > 1 && !emphasisMode && (
                <button
                  type="button"
                  onClick={() =>
                    setBuildCurrentStep((s) => (s < buildTotalSteps ? s + 1 : buildTotalSteps))
                  }
                  onDoubleClick={() => setBuildCurrentStep(buildTotalSteps)}
                  className="px-2.5 py-1 squircle-sm tap-press bg-primary/10 text-primary border border-primary/25 font-medium tabular-nums"
                  title="Click to reveal next step (double-click to reveal all)"
                >
                  Step {Math.min(buildCurrentStep, buildTotalSteps)} / {buildTotalSteps}
                </button>
              )}
              <span className="px-2.5 py-1 squircle-sm bg-background/70 backdrop-blur-sm border border-border/40 font-mono tabular-nums">
                {String(Math.max(1, course.topics.findIndex((t) => t.id === selectedTopicId) + 1)).padStart(2, '0')}
                {' / '}
                {String(course.topics.length).padStart(2, '0')}
              </span>
            </div>
          )}

          <AnimatePresence mode="wait">
            <motion.div
              key={`${selectedTopicId}-${emphasisMode ? 'emphasis' : 'std'}`}
              initial={getSlideMotionVariants(transitionType, slideDirection).initial}
              animate={getSlideMotionVariants(transitionType, slideDirection).animate}
              exit={getSlideMotionVariants(transitionType, slideDirection).exit}
              transition={{ duration: 0.24, ease: APPLE_EASE }}
              className={cn("p-4 sm:p-8 pb-32 relative min-h-full")}
            >
              {emphasisMode ? (
                <div
                  onClick={() => setEmphasisMode(false)}
                  className="min-h-[68vh] flex flex-col items-center justify-center text-center max-w-4xl mx-auto px-4 cursor-pointer select-none"
                  title="Click or press E to return to full slide"
                >
                  <p className="text-xs sm:text-sm uppercase tracking-[0.2em] text-primary/80 font-medium mb-4">
                    {course.title}
                  </p>
                  <h1 className={cn(
                    "font-bold leading-tight tracking-tight text-foreground",
                    isMobile ? "text-3xl" : "text-5xl lg:text-6xl"
                  )}>
                    {topic.title}
                  </h1>
                  <div className="mt-8 h-px w-16 bg-border" />
                  <p className="mt-4 text-xs text-muted-foreground">
                    Press E or tap to return to full slide
                  </p>
                </div>
              ) : (
              <div className={cn("mx-auto presenter-content", isMobile ? "max-w-full" : "max-w-6xl")}>
                <TextTemplateStyle templateId={(topic as any)?.text_template} />
                <div className="min-h-[72px] sm:min-h-[92px] mb-4 sm:mb-6 pr-20">
                  <h1 className={cn(
                    "font-bold mb-1.5 bg-gradient-to-r from-primary to-accent bg-clip-text text-transparent",
                    isMobile ? "text-2xl" : "text-4xl"
                  )}>{topic.title}</h1>
                  <p className={cn("text-muted-foreground", isMobile ? "text-sm" : "text-base")}>{course.title}</p>
                </div>
                
                <div className="inkd-text-template" ref={contentColumnRef}>
                {isStageHtml(topic.content || '') ? (
                  // Free-placement stage: laid out at the fixed 1600×900 base
                  // and scaled, so it wraps exactly as it did in the editor.
                  // Images stay tap-to-enlarge, same as flowing slides.
                  <StageSlide
                    html={markZoomableImages(sanitizeHtml(topicHtml))}
                    className="w-full"
                    onClick={handleInlineImageClick}
                  />
                ) : (

                  // Flowing content is authored in a fixed 736px editor column
                  // (embedded images carry pixel widths relative to it), so it
                  // is re-rendered at that width and zoomed to the presenter
                  // column — identical proportions on desktop and mobile.
                  <div
                    className="prose-content max-w-none text-foreground presenter-template-view cursor-zoom-in"
                    style={{
                      width: authoredWidth,
                      zoom: contentZoom,
                      lineHeight: '1.75',
                    }}
                    onClick={handleInlineImageClick}
                    dangerouslySetInnerHTML={{ __html: markZoomableImages(sanitizeHtml(topicHtml || '<p class="text-muted-foreground">No content yet.</p>')) }}
                  />
                )}
                </div>


              </div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Bottom chrome — carousel + navigation in one auto-hiding rail so
            the slide keeps its full height while every control stays live. */}
        <div
          {...chrome.hoverProps}
          className={cn(
            "absolute inset-x-0 bottom-0 z-40 flex flex-col justify-end pointer-events-none",
            "transition-transform duration-300 ease-out",
            chrome.visible ? "translate-y-0" : "translate-y-[calc(100%-6px)]"
          )}
          style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
        >
          <div className="pointer-events-auto flex justify-center">
            <button
              onClick={chrome.reveal}
              aria-label="Show presenter controls"
              className={cn(
                "mb-1 h-6 w-16 rounded-full bg-background/70 backdrop-blur border border-border/50 shadow flex items-center justify-center transition-opacity",
                chrome.visible ? "opacity-0 pointer-events-none" : "opacity-90"
              )}
            >
              <ChevronUp className="h-3.5 w-3.5 text-muted-foreground" />
            </button>
          </div>
        {showMediaCarousel && (
          <div className={cn("pointer-events-auto flex-shrink-0 glass-panel-elevated rounded-none border-t border-border/50 z-30", isMobile ? "h-[96px]" : "h-[116px]")}>
            <div className="h-full p-2 sm:p-2.5">
              <div className="flex items-center gap-1 mb-1">
                <span className="text-xs text-muted-foreground">
                  {attachedMedia.length} media • {isMobile ? 'Tap' : 'Click'} to expand
                </span>
              </div>
              <div className={cn("soft-strip flex items-center gap-2 sm:gap-3 overflow-x-auto scrollbar-thin", isMobile ? "h-[58px]" : "h-[76px]")}>
                {attachedMedia.map((media) => (
                  <motion.button
                    layoutId={`presenter-media-${media.id}`}
                    key={media.id}
                    onClick={() => setExpandedMedia(media)}
                    className={cn(
                      'flex-shrink-0 squircle-sm tap-press overflow-hidden border-2 hover:scale-[1.03] min-w-[80px]',
                      isMobile ? 'h-14' : 'h-[70px]',
                      expandedMedia?.id === media.id 
                        ? 'border-primary ring-2 ring-primary/50' 
                        : 'border-transparent hover:border-primary/50'
                    )}
                  >
                    {media.type === 'image' ? (
                      <ResilientMediaImage 
                        src={media.url} 
                        alt={media.display_name} 
                        className={cn("h-full w-auto object-cover", isMobile ? "min-w-[80px] max-w-[150px]" : "min-w-[120px] max-w-[200px]")}
                      />
                    ) : media.type === 'document' ? (
                      <div className={cn("h-full flex items-center justify-center bg-muted text-muted-foreground", isMobile ? "w-[80px]" : "w-[120px]")}>
                        <span className="text-2xl">📄</span>
                      </div>
                    ) : media.type === 'model' ? (
                      <div className={cn("relative h-full bg-neutral-900 flex items-center justify-center", isMobile ? "w-[80px]" : "w-[120px]")}>
                        {media.poster_url ? (
                          <img src={media.poster_url} alt={media.display_name} className="h-full w-full object-contain" />
                        ) : (
                          <Box className="h-5 w-5 text-emerald-300" />
                        )}
                        <span className="absolute bottom-0.5 right-0.5 rounded bg-black/70 px-1 text-[9px] text-white">3D</span>
                      </div>
                    ) : (
                      <video 
                        src={media.url} 
                        className={cn("h-full w-auto object-cover", isMobile ? "min-w-[80px] max-w-[150px]" : "min-w-[120px] max-w-[200px]")}
                      />
                    )}
                  </motion.button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Bottom Navigation */}
        <div className="pointer-events-auto">
          <PresenterNavigation
            courses={accessibleCourses}
            currentCourseId={selectedCourseId}
            currentTopicId={selectedTopicId}
            onNavigate={handleNavigate}
          />
        </div>
        </div>
        </SectionErrorBoundary>
      </div>

      {/* Enlarged embedded slide image (click-to-zoom inside slide content) */}
      <AnimatePresence>
        {inlineImage && (
          <motion.div
            key={inlineImage.url}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[70] flex items-center justify-center cursor-zoom-out"
            onClick={() => setInlineImage(null)}
          >
            <div aria-hidden data-capture-ignore="1" className="absolute inset-0 pointer-events-none bg-black/95" />
            <button
              onClick={(e) => { e.stopPropagation(); setInlineImage(null); }}
              className="absolute z-20 top-4 right-4 p-3 rounded-lg bg-white/10 hover:bg-white/20 text-white"
              aria-label="Close image"
            >
              <X className="h-5 w-5" />
            </button>
            {inlineImage.list.length > 1 && (
              <>
                <button
                  disabled={inlineImage.idx === 0}
                  onClick={(e) => { e.stopPropagation(); setInlineImage({ ...inlineImage.list[inlineImage.idx - 1], list: inlineImage.list, idx: inlineImage.idx - 1 }); }}
                  className="absolute z-20 left-4 top-1/2 -translate-y-1/2 p-3 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30 text-white"
                  aria-label="Previous image"
                >
                  <ChevronLeft className="h-6 w-6" />
                </button>
                <button
                  disabled={inlineImage.idx === inlineImage.list.length - 1}
                  onClick={(e) => { e.stopPropagation(); setInlineImage({ ...inlineImage.list[inlineImage.idx + 1], list: inlineImage.list, idx: inlineImage.idx + 1 }); }}
                  className="absolute z-20 right-4 top-1/2 -translate-y-1/2 p-3 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30 text-white"
                  aria-label="Next image"
                >
                  <ChevronRight className="h-6 w-6" />
                </button>
              </>
            )}
            <motion.div
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 360, damping: 32 }}
              className="relative z-10"
              onClick={(e) => e.stopPropagation()}
            >
              <ResilientMediaImage
                data-drawing-capture-target="active"
                data-capture-media="1"
                src={inlineImage.url}
                alt={inlineImage.name}
                referrerPolicy="no-referrer"
                className="max-w-[92vw] max-h-[86vh] object-contain squircle shadow-2xl"
              />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Expanded Media Overlay — shared-element Magic Move morph from carousel card */}
      <AnimatePresence>
        {expandedMedia && (
          <motion.div
            key={expandedMedia.id}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: APPLE_EASE }}
            className="fixed inset-0 z-[80] flex items-center justify-center"
            onClick={() => setExpandedMedia(null)}
          >
            <div aria-hidden data-capture-ignore="1" className="absolute inset-0 pointer-events-none bg-black/90" />
            <button
              aria-label="Close expanded media"
              onClick={() => setExpandedMedia(null)}
              className="tap-cushion absolute top-4 right-4 p-3 glass-panel-elevated squircle-sm tap-press hover:bg-muted min-h-[44px] min-w-[44px] flex items-center justify-center"
            >
              <X className="h-5 w-5" />
            </button>
            
            {/* Navigation arrows */}
            <button
              aria-label="Previous media"
              onClick={(e) => {
                e.stopPropagation();
                const index = attachedMedia.findIndex(m => m.id === expandedMedia.id);
                if (index > 0) setExpandedMedia(attachedMedia[index - 1]);
              }}
              className={cn(
                "tap-cushion absolute left-2 sm:left-4 top-1/2 -translate-y-1/2 glass-panel-elevated rounded-full tap-press hover:bg-muted min-h-[44px] min-w-[44px] flex items-center justify-center",
                isMobile ? "p-2" : "p-3"
              )}
              disabled={attachedMedia.findIndex(m => m.id === expandedMedia.id) === 0}
            >
              <ChevronLeft className={cn(isMobile ? "h-5 w-5" : "h-6 w-6")} />
            </button>
            
            <button
              aria-label="Next media"
              onClick={(e) => {
                e.stopPropagation();
                const index = attachedMedia.findIndex(m => m.id === expandedMedia.id);
                if (index < attachedMedia.length - 1) setExpandedMedia(attachedMedia[index + 1]);
              }}
              className={cn(
                "tap-cushion absolute right-2 sm:right-4 top-1/2 -translate-y-1/2 glass-panel-elevated rounded-full tap-press hover:bg-muted min-h-[44px] min-w-[44px] flex items-center justify-center",
                isMobile ? "p-2" : "p-3"
              )}
              disabled={attachedMedia.findIndex(m => m.id === expandedMedia.id) === attachedMedia.length - 1}
            >
              <ChevronRight className={cn(isMobile ? "h-5 w-5" : "h-6 w-6")} />
            </button>
            
            {/* Zoom controls for images */}
            {expandedMedia.type === 'image' && (
              <div className="absolute top-4 left-4 z-10 glass-panel-elevated flex items-center gap-1 p-1 squircle-sm" onClick={(e) => e.stopPropagation()}>
                <button
                  onClick={() => setExpandedZoom(z => Math.max(0.25, +(z - 0.25).toFixed(2)))}
                  className="p-2 squircle-sm tap-press hover:bg-muted min-h-[40px] min-w-[40px] flex items-center justify-center"
                  title="Zoom out"
                >
                  <ZoomOut className="h-4 w-4" />
                </button>
                <span className="text-xs px-2 min-w-[48px] text-center tabular-nums">{Math.round(expandedZoom * 100)}%</span>
                <button
                  onClick={() => setExpandedZoom(z => Math.min(5, +(z + 0.25).toFixed(2)))}
                  className="p-2 squircle-sm tap-press hover:bg-muted min-h-[40px] min-w-[40px] flex items-center justify-center"
                  title="Zoom in"
                >
                  <ZoomIn className="h-4 w-4" />
                </button>
                <button
                  onClick={() => setExpandedZoom(1)}
                  className="p-2 squircle-sm tap-press hover:bg-muted min-h-[40px] min-w-[40px] flex items-center justify-center"
                  title="Reset zoom"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
              </div>
            )}

            <motion.div
              layoutId={`presenter-media-${expandedMedia.id}`}
              transition={{ type: 'spring', stiffness: 360, damping: 32 }}
              data-drawing-capture-target="active"
              className={cn("relative z-10 max-h-[85vh] overflow-auto scrollbar-thin", isMobile ? "max-w-[95vw]" : "max-w-[90vw]")}
              onClick={(e) => e.stopPropagation()}
              onWheel={(e) => {
                if (expandedMedia.type !== 'image') return;
                if (!e.ctrlKey && !e.metaKey) return;
                e.preventDefault();
                setExpandedZoom(z => Math.min(5, Math.max(0.25, +(z - Math.sign(e.deltaY) * 0.1).toFixed(2))));
              }}
            >
              {expandedMedia.type === 'image' ? (
                <ResilientMediaImage
                  data-capture-media="1"
                  src={expandedMedia.url}
                  alt={expandedMedia.display_name}
                  className="max-w-full max-h-[85vh] object-contain squircle transition-transform"
                  style={{ transform: `scale(${expandedZoom})`, transformOrigin: 'center center' }}
                />
              ) : expandedMedia.type === 'model' ? (
                <ModelViewer
                  url={expandedMedia.url || ''}
                  name={expandedMedia.name || expandedMedia.display_name}
                  fileSize={expandedMedia.file_size}
                  posterUrl={expandedMedia.poster_url ?? null}
                  cameraLocked={showDrawingCanvas}
                  className={cn('relative bg-neutral-900 rounded-lg', isMobile ? 'w-[95vw] h-[70vh]' : 'w-[80vw] h-[85vh]')}
                />
              ) : expandedMedia.type === 'video' ? (
                <video
                  data-capture-media="1"
                  src={expandedMedia.url}
                  controls
                  autoPlay
                  className="max-w-full max-h-[85vh] rounded-lg"
                />
              ) : (
                <iframe
                  src={`${expandedMedia.url}#toolbar=1&navpanes=0`}
                  title={expandedMedia.display_name}
                  className={cn("h-[85vh] rounded-lg bg-white", isMobile ? "w-[95vw]" : "w-[80vw]")}
                  style={{ border: 'none' }}
                />
              )}
              <p className="text-center text-sm text-muted-foreground mt-3">
                {expandedMedia.display_name}
              </p>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Drawing Canvas */}
      {showDrawingCanvas && (
        <DrawingCanvas
          onClose={() => setShowDrawingCanvas(false)}
          onSave={handleSaveDrawing}
          mediaItems={mediaItems}
          currentMedia={currentSlideMedia}
          currentTopic={{
            title: topic?.title || '',
            courseTitle: course?.title
          }}
        />
      )}

      {/* Cinematic (Prezi-style) presenter overlay */}
      {cinematicOpen && course && (
        <CinematicPresenter
          course={course}
          onExit={() => setCinematicOpen(false)}
          onSwitchToRegular={() => setCinematicOpen(false)}
          initialTopicId={selectedTopicId}
          onTopicChange={(id) => setSelectedTopicId(id)}
        />
      )}

      {/* Keynote-style overlays: L=laser, S=spotlight, B=blackout, W=whiteout */}
      <PresenterOverlays enabled={!cinematicOpen && !showDrawingCanvas} />

      {/* Phones held upright see a very small 16:9 slide — nudge, never block. */}
      <RotateHint />
    </div>
  );
}
