import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useCourses, Topic, Course } from '@/hooks/useCourses';
import { useMedia, MediaItem } from '@/hooks/useMedia';
import { useSentenceMediaLinks } from '@/hooks/useSentenceMediaLinks';
import { useTTS, TTSSettings } from '@/hooks/useTTS';
import { useLicense } from '@/contexts/LicenseContext';
import { usePodcastAnalytics } from '@/hooks/usePodcastAnalytics';
import { cn } from '@/lib/utils';
import {
  Play, Pause, SkipBack, SkipForward, RotateCcw,
  ChevronLeft, ChevronRight, Volume2, Settings, X,
  BookOpen, FileText, ChevronDown, Headphones, Repeat, ListMusic, List, BarChart3,
  ChevronUp, Pin, PinOff
} from 'lucide-react';
import { Slider } from '@/components/ui/slider';

import { KnowledgeChat } from '@/components/KnowledgeChat';
import { PlaybackScrubber } from '@/components/podcast/PlaybackScrubber';
import { PodcastAnalytics } from './PodcastAnalytics';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useIsMobile, useCompactLayout } from '@/hooks/use-mobile';
import {
  Sheet,
  SheetContent,
  SheetTitle,
} from '@/components/ui/sheet';
import { RoamingWatermark } from './RoamingWatermark';
import { useWatermarkSettings } from '@/hooks/useWatermarkSettings';
import { CinematicPresenter } from '@/components/canvas/CinematicPresenter';
import { Sparkles, Radio, Download } from 'lucide-react';
import { useToastContext } from '@/hooks/useToast.tsx';
import { exportCanvasBundle } from '@/lib/canvasExport';
import { OfflineExportDialog } from '@/components/canvas/OfflineExportDialog';
import { sanitizeHtml } from '@/lib/sanitizeHtml';
import { StageFrame } from '@/components/presentation/StageFrame';
import { ResilientMediaImage } from '@/components/media/ResilientMediaImage';
import { useAutoHideChrome } from '@/hooks/useAutoHideChrome';
import { PlaybackModePill } from '@/components/presenter/PlaybackModePill';
import { EmptyState } from '@/components/ui/page-shell';
import { trackEvent } from '@/lib/telemetry';
import { shouldIgnoreShortcut } from '@/lib/keyboard';
import { useTopicTranslations } from '@/hooks/useTopicTranslations';
import { parseSentences } from '@/lib/podcast/sentences';
import {
  NARRATION_LANGUAGES,
  fingerprintSentences,
  
  isPlayable,
  isSourceLanguage,
  languageLabel,
} from '@/lib/podcast/translation';
import { accentsOf, classifyVoiceStyle, indexForChoice, type VoiceStyle } from '@/lib/podcast/voiceMatch';
import { RotateHint } from '@/components/presentation/RotateHint';
import {
  isCanvasEligible,
  isPodcastEligible,
  isRegularEligible,
  modeSupport,
  resolveMode,
} from '@/lib/podcast/playbackMode';
import { PodcastTopicSlide } from './PodcastTopicSlide';

export function PodcastView() {
  const { courses } = useCourses();
  const { mediaItems, getMediaForTopic, fetchReferencedMedia } = useMedia();
  const { canPodcast, canAccessCourse, canAccessTopic } = useLicense();
  const isMobile = useIsMobile();
  const compactNavigation = useCompactLayout();
  const { recordPlay, completePlay } = usePodcastAnalytics();
  const { license } = useLicense();
  const { settings: watermark, shouldShowFor } = useWatermarkSettings();
  // Sleek auto-hiding transport chrome — reveals on activity, slides away
  // when idle so the stage always owns the full viewport.
  const chrome = useAutoHideChrome({ idleMs: 3000, storageKey: 'inkd-podcast-chrome-pinned' });
  // Measure the floating transport so the stage can shrink instead of hiding
  // its lower edge behind the player controls.
  const chromeRef = useRef<HTMLDivElement>(null);
  const [chromeH, setChromeH] = useState(0);
  useEffect(() => {
    const el = chromeRef.current;
    if (!el) return;
    const measure = () => setChromeH(el.offsetHeight);
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    // A rotation changes the bar's height before the observer settles, so the
    // stage is re-measured explicitly too.
    window.addEventListener('orientationchange', measure);
    window.visualViewport?.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('orientationchange', measure);
      window.visualViewport?.removeEventListener('resize', measure);
    };
  }, []);
  const stageInset = chrome.visible ? chromeH : 0;
  /** Taps are ignored while the transport is hidden or still sliding. */
  const chromeLocked = !chrome.interactive;

  // Analytics state
  const [showAnalytics, setShowAnalytics] = useState(false);
  const currentPlayIdRef = useRef<string | null>(null);
  const playStartTimeRef = useRef<number>(0);

  /** Per-course podcast-mode choice (Regular vs Canvas), picked in the
   *  courses & topics navigation pane before playback starts. Only ever a
   *  PREFERENCE: `resolveMode` ignores it when a topic cannot honour it. */
  const [courseModeChoice, setCourseModeChoice] = useState<Record<string, 'regular' | 'canvas'>>({});

  const isRegular = isRegularEligible;
  const isCanvas = isCanvasEligible;

  /**
   * Every course/topic the listener may reach, with each course's own mode
   * support recorded. Topics are filtered to the chosen mode ONLY when the
   * course really offers both — otherwise the list would hide the only thing
   * that can play.
   */
  const podcastCourses = courses
    .filter(c => canAccessCourse(c.id))
    .map(c => {
      const eligible =
        c.topics?.filter(
          t => isPodcastEligible(t as any) && canAccessTopic(t.id) && (t as any).status !== 'draft',
        ) || [];
      const hasRegular = eligible.some(t => isRegular(t as any));
      const hasCanvas = eligible.some(t => isCanvas(t as any));
      const mixed = hasRegular && hasCanvas;
      const mode = courseModeChoice[c.id];
      const topics =
        mixed && mode === 'canvas'
          ? eligible.filter(t => isCanvas(t as any))
          : mixed && mode === 'regular'
            ? eligible.filter(t => isRegular(t as any))
            : eligible;
      return { ...c, topics, hasRegular, hasCanvas, mixed };
    })
    .filter(c => c.topics.length > 0);


  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null);
  const [selectedTopicId, setSelectedTopicId] = useState<string | null>(null);
  /**
   * The ONE piece of mode state. Whether the cinematic overlay is open is
   * DERIVED from it (`canvasPresenterOpen` below), never stored separately —
   * that is what used to let the picture and the sound disagree.
   */
  const [playMode, setPlayMode] = useState<'regular' | 'canvas'>('regular');
  /** Derived, never stored: the cinematic overlay IS canvas mode. */
  const canvasPresenterOpen = playMode === 'canvas';
  const [expandedCourses, setExpandedCourses] = useState<Set<string>>(new Set());
  const [showSettings, setShowSettings] = useState(false);
  const [continuousPlay, setContinuousPlay] = useState(true);
  const [playTrigger, setPlayTrigger] = useState(0);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const { canEdit } = useLicense();
  const [blankNotice, setBlankNotice] = useState<string | null>(null);
  /** Bumped on every sentence change to force CinematicPresenter to re-open the
   *  zoom overlay even when the same linked media is targeted again (e.g. on
   *  replay of a topic, or last-sentence with the same media as the previous). */
  const [mediaSyncKey, setMediaSyncKey] = useState(0);


  const selectedCourse = podcastCourses.find(c => c.id === selectedCourseId);
  const selectedTopic = selectedCourse?.topics?.find(t => t.id === selectedTopicId);

  // Offline bundle export for the selected canvas-enabled course.
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<{ loaded: number; total: number; message?: string } | null>(null);
  const { addToast } = useToastContext();
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const handleOfflineExport = async (includeWatermark: boolean) => {
    if (!selectedCourse || exporting) return;
    setExporting(true);
    setExportProgress({ loaded: 0, total: 1, message: 'Preparing…' });
    try {
      await exportCanvasBundle({
        course: selectedCourse as any,
        allMedia: mediaItems,
        getMediaForTopic,
        includeWatermark,
        onProgress: (p) => setExportProgress({ loaded: p.loaded, total: p.total, message: p.message }),
      });
      addToast('Offline bundle ready — unzip and open index.html', 'success');
    } catch (err: any) {
      console.error('[PodcastView] offline export failed', err);
      addToast(`Export failed: ${err?.message || 'Could not build offline bundle'}`, 'error');
    } finally {
      setExporting(false);
      setExportProgress(null);
    }
  };

  const topicSupportsRegular = selectedTopic ? isRegular(selectedTopic as any) : false;
  const topicSupportsCanvas = selectedTopic ? isCanvas(selectedTopic as any) : false;
  const topicModeSupport = modeSupport(selectedTopic as any);
  /** Does the topic have an authored slide worth showing in Regular mode? */
  const hasSlideContent = !!((selectedTopic as any)?.content || '').replace(/<[^>]*>/g, '').trim()
    || /<(img|video|iframe|svg)/i.test(((selectedTopic as any)?.content || '') as string);

  /**
   * Safety net. `requestPlay` already resolves the mode for every transition;
   * this only re-asserts it if the topic or the course preference changes by
   * another route, so the state can never sit on a mode the topic lacks.
   */
  useEffect(() => {
    if (!selectedTopic) return;
    const preferred = selectedCourseId ? courseModeChoice[selectedCourseId] : undefined;
    setPlayMode(prev => resolveMode(selectedTopic as any, preferred ?? prev) ?? prev);
  }, [selectedTopic, selectedTopicId, selectedCourseId, courseModeChoice]);
  const topicMedia = selectedTopic ? getMediaForTopic(selectedTopic.id) : [];

  // TTS hook
  const tts = useTTS();
  const { links, loading: linksLoading, loadedTopicId } = useSentenceMediaLinks(selectedTopicId || undefined);

  // Current media being displayed
  const [currentMediaId, setCurrentMediaId] = useState<string | null>(null);
  const [mediaFaded, setMediaFaded] = useState(false);
  /** Strictly-linked media for the currently-spoken sentence. Powers the
   *  Podcast Canvas cinematic camera — cleared on unlinked sentences so the
   *  camera cross-fades back to the topic frame (which shows the topic card
   *  content) instead of zooming into a fallback image. */
  const [linkedSentenceMediaId, setLinkedSentenceMediaId] = useState<string | null>(null);
  const [videoPlaying, setVideoPlaying] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);

  // Refs to avoid stale closures in TTS callbacks
  const currentMediaIdRef = useRef<string | null>(null);
  const linksRef = useRef(links);
  const mediaItemsRef = useRef(mediaItems);
  const selectedTopicIdRef = useRef(selectedTopicId);
  const getMediaForTopicRef = useRef(getMediaForTopic);
  const continuousPlayRef = useRef(continuousPlay);
  
  // Track playback state
  const isPlayingRef = useRef(false);
  const playbackSessionRef = useRef(0);
  const pendingPlayRef = useRef<{ courseId: string; topicId: string; fromSentence: number } | null>(null);

  // Podcast display must be driven by explicit sentence links only. Topic-level
  // attachments are still available in the editor, but playback/carousel should
  // not imply that every attached asset is part of the narration.
  const linkedTopicMedia = useMemo(() => {
    const seen = new Set<string>();
    return links
      .slice()
      .sort((a, b) => a.sentence_index - b.sentence_index)
      .map((link) => mediaItems.find((m) => m.id === link.media_id))
      .filter((media): media is MediaItem => {
        if (!media || seen.has(media.id)) return false;
        seen.add(media.id);
        return true;
      });
  }, [links, mediaItems]);
  const linkedTopicMediaIds = useMemo(() => linkedTopicMedia.map((m) => m.id), [linkedTopicMedia]);
  const linkedTopicMediaIdSet = useMemo(() => new Set(linkedTopicMediaIds), [linkedTopicMediaIds]);
  const currentMedia = currentMediaId && linkedTopicMediaIdSet.has(currentMediaId)
    ? mediaItems.find(m => m.id === currentMediaId)
    : null;
  const getPlainText = useCallback((html?: string | null) => {
    if (!html) return '';
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
  }, []);
  const getNarrationHtml = useCallback((topic?: Topic | null) => {
    if (!topic) return '';
    const script = (topic as any).podcast_script as string | null | undefined;
    // Podcast playback ONLY uses the dedicated podcast_script. If it's blank,
    // return an empty string so the topic is treated as blank (banner +
    // auto-advance) rather than silently reading the content-card copy.
    return script || '';
  }, [getPlainText]);

  /* ---------------------------------------------------------------- *
   * Prepared narration languages.
   *
   * Nothing is translated while someone is listening. Authors prepare each
   * language in the editor and mark it ready; only those are offered here, and
   * a prepared language is one line per English line so sentence-linked media
   * lands on the same sentence in every language.
   * ---------------------------------------------------------------- */
  const courseTopicIds = useMemo(
    () => (selectedCourse?.topics ?? []).map((t) => t.id),
    [selectedCourse],
  );
  const { find: findTranslation, loading: translationsLoading } = useTopicTranslations(courseTopicIds);

  /** Ready translation for a topic in the chosen language, or undefined. */
  const readyTranslation = useCallback(
    (topic: Topic | null | undefined, language: string) => {
      if (!topic || isSourceLanguage(language)) return undefined;
      const english = parseSentences(getNarrationHtml(topic));
      if (english.length === 0) return undefined;
      const row = findTranslation(topic.id, language);
      return isPlayable(row, fingerprintSentences(english), english.length) ? row : undefined;
    },
    [findTranslation, getNarrationHtml],
  );

  /**
   * Every narration language, with an honest status.
   *
   * A language whose lines exist but are still drafts used to vanish from this
   * list, so an author who had prepared 21 Russian topics saw nothing and could
   * not tell "missing" from "not approved yet".
   */
  const languageOptions = useMemo(() => {
    const topics = selectedCourse?.topics ?? [];
    return NARRATION_LANGUAGES.map((lang) => {
      if (isSourceLanguage(lang.code)) return { ...lang, ready: true, reason: '' };
      const ready = topics.some((t) => readyTranslation(t, lang.code));
      if (ready) return { ...lang, ready: true, reason: '' };
      const prepared = topics.some((t) => findTranslation(t.id, lang.code));
      return {
        ...lang,
        ready: false,
        reason: prepared ? 'prepared, waiting for approval' : 'not prepared yet',
      };
    });
  }, [selectedCourse, readyTranslation, findTranslation]);

  /** Which languages this course can actually be heard in right now. */
  const availableLanguages = useMemo(
    () => languageOptions.filter((l) => l.ready),
    [languageOptions],
  );

  const spokenLanguage = tts.settings.language;
  const activeTranslation = readyTranslation(selectedTopic, spokenLanguage);
  /** True when the viewer picked a language this topic has not been prepared in. */
  const languageFallsBack =
    !translationsLoading && !isSourceLanguage(spokenLanguage) && !activeTranslation;

  /**
   * Never fall back to English silently. When a chosen language cannot be used
   * for this topic, say exactly why — being updated, or not prepared yet.
   * Stays quiet until the prepared languages have loaded, so the player can't
   * claim "not prepared" about a language it has not looked up yet.
   */
  const translationNotice = useMemo(() => {
    if (!languageFallsBack || !selectedTopic) return '';
    const label = languageLabel(spokenLanguage);
    const row = findTranslation(selectedTopic.id, spokenLanguage);
    if (row) return `${label} is prepared but not approved yet — showing English for now`;
    return `${label} is not prepared for this topic — showing English`;
  }, [languageFallsBack, selectedTopic, spokenLanguage, findTranslation]);


  /** What the engine should actually say: prepared lines, or the English script. */
  const narrationFor = useCallback(
    (topic: Topic | null | undefined): string | string[] => {
      const row = readyTranslation(topic, tts.settings.language);
      if (row) return row.sentences;
      return getNarrationHtml(topic);
    },
    [readyTranslation, getNarrationHtml, tts.settings.language],
  );
  // Podcast Canvas mode: what to focus in the cinematic camera. Linked
  // sentences → zoom onto the media; unlinked → clear focus (cross-fade back
  // to the topic frame automatically).
  const canvasFocusMedia = useMemo(() => {
    // canvasPresenterOpen is the single source of truth for "canvas is on".
    // Don't also gate on `playMode` — the auto-pick effect can reset it to
    // 'regular' whenever selectedTopicId changes, which would silently break
    // the zoom-on-linked-sentence behavior for topics that support both.
    if (!canvasPresenterOpen) return null;
    // Only linked sentences drive the cinematic zoom. Unlinked sentences
    // return null so the presenter cross-fades back to the topic frame
    // (topic card + content) with the smooth cinematic transition preserved.
    if (!linkedSentenceMediaId) return null;
    const linked = mediaItems.find(m => m.id === linkedSentenceMediaId);
    if (!linked?.url) return null;
    // Zoom into any linked media type. Images/videos are shown large;
    // documents open in an iframe preview overlay so every linked sentence —
    // including the last one — visibly enlarges.
    return { url: linked.url, type: linked.type, name: linked.display_name };
  }, [canvasPresenterOpen, linkedSentenceMediaId, mediaItems]);

  // Preload every image linked to the current topic. Without this the zoom
  // overlay can open on a not-yet-decoded image and read as "nothing
  // enlarged", especially on the last sentence of a topic.
  useEffect(() => {
    const ids = new Set(links.map((l) => l.media_id));
    mediaItems
      .filter((m) => ids.has(m.id) && m.type === 'image' && m.url)
      .forEach((m) => { const img = new Image(); img.referrerPolicy = 'no-referrer'; img.src = m.url; });
  }, [links, mediaItems]);

  // Keep refs in sync
  useEffect(() => { currentMediaIdRef.current = currentMediaId; }, [currentMediaId]);
  useEffect(() => { linksRef.current = links; }, [links]);
  useEffect(() => { mediaItemsRef.current = mediaItems; }, [mediaItems]);
  useEffect(() => { selectedTopicIdRef.current = selectedTopicId; }, [selectedTopicId]);

  // Activity: which topic was opened in podcast mode. Tier 2, silent.
  useEffect(() => {
    if (selectedTopicId) trackEvent('podcast_start', { topic_id: selectedTopicId });
  }, [selectedTopicId]);
  useEffect(() => { getMediaForTopicRef.current = getMediaForTopic; }, [getMediaForTopic]);
  useEffect(() => { continuousPlayRef.current = continuousPlay; }, [continuousPlay]);

  // Fetch cross-namespace media referenced by sentence_media_links and topic_media
  useEffect(() => {
    if (!selectedTopicId) return;
    const mediaIdsFromLinks = links.map(l => l.media_id);
    const mediaIdsFromTopic = topicMedia.map(m => m.id);
    const allIds = [...new Set([...mediaIdsFromLinks, ...mediaIdsFromTopic])];
    if (allIds.length > 0) {
      fetchReferencedMedia(allIds);
    }
  }, [selectedTopicId, links, topicMedia, fetchReferencedMedia]);

  // Cleanup function to stop all playback
  const stopAllPlayback = useCallback(() => {
    playbackSessionRef.current += 1;
    tts.stop();
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.currentTime = 0;
      videoRef.current.onended = null;
      videoRef.current.onplay = null;
      videoRef.current.onpause = null;
    }
    setVideoPlaying(false);
    setCurrentMediaId(null);
    setLinkedSentenceMediaId(null);
    setMediaFaded(false);
    isPlayingRef.current = false;
  }, [tts]);

  // Get media for a sentence index using refs (safe for callbacks)
  const getMediaForSentenceRef = useCallback((sentenceIndex: number) => {
    const link = linksRef.current.find(l => l.sentence_index === sentenceIndex);
    if (link) {
      return mediaItemsRef.current.find(m => m.id === link.media_id);
    }
    return null;
  }, []);

  const resumeTTSAfterVideo = useCallback((sessionId: number) => {
    if (playbackSessionRef.current !== sessionId) return;
    setVideoPlaying(false);
    if (!isPlayingRef.current) return;
    setTimeout(() => {
      if (playbackSessionRef.current !== sessionId) return;
      if (tts.isPaused) tts.resume();
    }, 200);
  }, [tts]);

  const handleVideoEnd = useCallback(() => {
    resumeTTSAfterVideo(playbackSessionRef.current);
  }, [resumeTTSAfterVideo]);

  const handleCloseVideo = useCallback(() => {
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.currentTime = 0;
    }
    setCurrentMediaId(null);
    resumeTTSAfterVideo(playbackSessionRef.current);
  }, [resumeTTSAfterVideo]);

  // Find next topic across all courses
  const findNextTopic = useCallback((): { courseId: string; topic: Topic } | null => {
    if (!selectedCourse?.topics || !selectedTopicId) return null;
    
    const currentTopicIdx = selectedCourse.topics.findIndex(t => t.id === selectedTopicId);
    
    if (currentTopicIdx < selectedCourse.topics.length - 1) {
      return { courseId: selectedCourse.id, topic: selectedCourse.topics[currentTopicIdx + 1] };
    }
    
    const currentCourseIdx = podcastCourses.findIndex(c => c.id === selectedCourseId);
    for (let i = currentCourseIdx + 1; i < podcastCourses.length; i++) {
      const course = podcastCourses[i];
      if (course.topics && course.topics.length > 0) {
        return { courseId: course.id, topic: course.topics[0] };
      }
    }
    
    return null;
  }, [selectedCourse, selectedCourseId, selectedTopicId, podcastCourses]);

  // Store findNextTopic in ref for use in TTS callbacks
  const findNextTopicRef = useRef(findNextTopic);
  useEffect(() => { findNextTopicRef.current = findNextTopic; }, [findNextTopic]);

  /**
   * The ONLY way the playing topic changes — clicks, next/previous,
   * auto-advance, blank-skip, resume, sentence jump and language restarts all
   * come through here. It re-derives the mode for the topic being started, so
   * a Canvas-only topic can never inherit Regular from the topic before it.
   */
  const requestPlay = useCallback((courseId: string, topicId: string, fromSentence: number = 0) => {
    const target = courses.find(c => c.id === courseId)?.topics?.find(t => t.id === topicId);
    const mode = resolveMode(target as any, courseModeChoice[courseId]);
    if (target && !mode) {
      // Not playable in either mode — refuse rather than silently narrating.
      setBlankNotice(`"${target.title}" is not available in podcast mode`);
      return;
    }
    setPlayMode(mode ?? 'regular');

    playbackSessionRef.current += 1;
    tts.stop();
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.currentTime = 0;
      videoRef.current.onended = null;
      videoRef.current.onplay = null;
      videoRef.current.onpause = null;
    }
    setCurrentMediaId(null);
    setMediaFaded(false);
    setVideoPlaying(false);
    isPlayingRef.current = false;
    currentMediaIdRef.current = null;
    setLinkedSentenceMediaId(null);

    setSelectedCourseId(courseId);
    setSelectedTopicId(topicId);
    setExpandedCourses(prev => new Set([...prev, courseId]));
    pendingPlayRef.current = { courseId, topicId, fromSentence };
    setPlayTrigger(t => t + 1);
    if (compactNavigation) setMobileSidebarOpen(false);
  }, [tts, compactNavigation, courses, courseModeChoice]);

  // Store requestPlay in ref for use in TTS callbacks
  const requestPlayRef = useRef(requestPlay);
  useEffect(() => { requestPlayRef.current = requestPlay; }, [requestPlay]);

  /** Does this course include any topic that supports Canvas mode?
   *  Computed from the unfiltered course list so switching the pill to
   *  Regular never hides the pill itself. */
  const courseHasCanvas = useCallback((courseId: string) => {
    const c = courses.find(x => x.id === courseId);
    return !!c?.topics?.some(t => isCanvas(t as any) && (t as any).status !== 'draft' && canAccessTopic(t.id));
  }, [courses, canAccessTopic]);


  /** User-initiated play. Mode is resolved inside `requestPlay`. */
  const startTopic = useCallback((courseId: string, topicId: string, fromSentence: number = 0) => {
    requestPlay(courseId, topicId, fromSentence);
  }, [requestPlay]);

  /** Set the course-level playback PREFERENCE from the navigation pane. It is
   *  applied to the playing topic only when that topic supports it. */
  const chooseCourseMode = useCallback((courseId: string, mode: 'regular' | 'canvas') => {
    setCourseModeChoice(prev => ({ ...prev, [courseId]: mode }));
    if (courseId === selectedCourseId) {
      const current = courses.find(c => c.id === courseId)?.topics?.find(t => t.id === selectedTopicId);
      const resolved = resolveMode(current as any, mode);
      if (resolved) setPlayMode(resolved);
    }
  }, [selectedCourseId, selectedTopicId, courses]);

  /**
   * Leave the player entirely — stop narration and go back to the topic list.
   * Canvas-only topics use this instead of "exit canvas", which used to drop a
   * listener into a Regular view the topic does not have.
   */
  const exitPlayer = useCallback(() => {
    playbackSessionRef.current += 1;
    tts.stop();
    pendingPlayRef.current = null;
    isPlayingRef.current = false;
    setCurrentMediaId(null);
    setLinkedSentenceMediaId(null);
    setSelectedTopicId(null);
    if (compactNavigation) setMobileSidebarOpen(true);
  }, [tts, compactNavigation]);




  // Start playback only after topic selection is updated AND links are loaded
  useEffect(() => {
    const pending = pendingPlayRef.current;
    if (!pending) return;
    if (pending.topicId !== selectedTopicId) return;
    if (linksLoading || loadedTopicId !== selectedTopicId) return;
    if (!selectedTopic) {
      pendingPlayRef.current = null;
      return;
    }

    /**
     * Final gate. The engine used to narrate anything with script text, which
     * is how a Canvas-only topic carrying leftover script was read aloud as a
     * Regular podcast. Mode must agree with what the topic actually supports.
     */
    const resolved = resolveMode(selectedTopic as any, playMode);
    if (!resolved) {
      pendingPlayRef.current = null;
      setBlankNotice(`"${selectedTopic.title}" is not available in podcast mode`);
      return;
    }
    if (resolved !== playMode) {
      // Correct the mode first; the pending request stays queued and this
      // effect runs again once the state settles.
      setPlayMode(resolved);
      return;
    }




    // Prepared translation lines when the viewer picked a language this topic
    // is ready in; the authored English script otherwise.
    const topicContent = narrationFor(selectedTopic);
    const spokenText = Array.isArray(topicContent) ? topicContent.join(' ').trim() : getPlainText(topicContent);
    if (!spokenText) {
      // Topic is blank — auto-advance to the next topic if continuous play
      // is on, otherwise just clear the pending request.
      pendingPlayRef.current = null;
      setBlankNotice(`"${selectedTopic.title}" … no audio, proceed to next topic`);
      if (continuousPlayRef.current) {
        const next = findNextTopicRef.current();
        if (next) {
          requestPlayRef.current(next.courseId, next.topic.id, 0);
        }
      }
      return;
    }
    setBlankNotice(null);

    pendingPlayRef.current = null;
    const sessionId = playbackSessionRef.current;
    const topicId = selectedTopic.id;

    const initialLinkedMedia = linksRef.current.find(l => l.sentence_index === pending.fromSentence);
    if (initialLinkedMedia) {
      const linkedItem = mediaItems.find(m => m.id === initialLinkedMedia.media_id);
      if (linkedItem) {
        setCurrentMediaId(linkedItem.id);
        setLinkedSentenceMediaId(linkedItem.id);
        setMediaSyncKey((k) => k + 1);
      }
    }

    isPlayingRef.current = true;

    // Record analytics play
    if (currentPlayIdRef.current) {
      const elapsed = Math.round((Date.now() - playStartTimeRef.current) / 1000);
      completePlay(currentPlayIdRef.current, elapsed);
    }
    playStartTimeRef.current = Date.now();
    recordPlay(
      pending.topicId,
      pending.courseId,
      license?.username || undefined,
      license?.adminName || license?.defaultAdminName || (selectedCourse as any)?.admin_name || null,
    ).then(id => {
      currentPlayIdRef.current = id;
    });
    setTimeout(() => {
      if (playbackSessionRef.current !== sessionId) return;

      tts.speak(
        topicContent,
        pending.fromSentence,
        (sentenceIndex) => {
          if (playbackSessionRef.current !== sessionId) return;
          
          const linkedMedia = getMediaForSentenceRef(sentenceIndex);
          // Track whether THIS sentence is explicitly linked — powers the
          // Podcast Canvas cinematic camera (zoom on link, cross-fade back
          // to topic frame on unlink). Must be updated on every sentence
          // so unlinked sentences clear the focus.
          setLinkedSentenceMediaId(linkedMedia ? linkedMedia.id : null);
          setMediaSyncKey((k) => k + 1);

          // Only show media explicitly linked to this sentence. Unlinked
          // sentences must NOT rotate through other topic assets — fade the
          // media area out so Regular mode cross-fades back to the topic card
          // and Podcast Canvas cross-fades back to the topic frame.
          const targetMedia = linkedMedia;
          if (!targetMedia) {
            if (videoRef.current) {
              videoRef.current.pause();
              videoRef.current.currentTime = 0;
            }
            setVideoPlaying(false);
            currentMediaIdRef.current = null;
            setCurrentMediaId(null);
            setMediaFaded(true);
            return;
          }

          if (currentMediaIdRef.current !== targetMedia.id && videoRef.current) {
            videoRef.current.pause();
            videoRef.current.currentTime = 0;
          }

          setCurrentMediaId(targetMedia.id);
          currentMediaIdRef.current = targetMedia.id;
          setMediaFaded(false);

          if (targetMedia.type === 'video') {
            tts.pause();
            setVideoPlaying(true);
            isPlayingRef.current = true;
          } else {
            setVideoPlaying(false);
          }
        },
        () => {
          if (playbackSessionRef.current !== sessionId) return;
          if (!continuousPlayRef.current) {
            isPlayingRef.current = false;
            // Mark play as completed
            if (currentPlayIdRef.current) {
              const elapsed = Math.round((Date.now() - playStartTimeRef.current) / 1000);
              completePlay(currentPlayIdRef.current, elapsed);
              currentPlayIdRef.current = null;
            }
            return;
          }

          const next = findNextTopicRef.current();
          if (!next) {
            isPlayingRef.current = false;
            return;
          }

          requestPlayRef.current(next.courseId, next.topic.id, 0);
        }
      );
    }, 100);
  }, [selectedTopicId, linksLoading, loadedTopicId, playTrigger, narrationFor, getPlainText, playMode]);

  /**
   * Switching language mid-topic.
   *
   * The engine is already holding the old language's sentences, so a voice
   * swap alone would keep reading the old text. Restart narration from the
   * sentence currently being read — the prepared translation has the same
   * sentence positions, so the listener stays exactly where they were.
   */
  const langSwitchRef = useRef(spokenLanguage);
  useEffect(() => {
    if (langSwitchRef.current === spokenLanguage) return;
    langSwitchRef.current = spokenLanguage;
    if (!isPlayingRef.current || !selectedTopic || !selectedCourseId) return;
    const from = Math.max(0, tts.currentSentenceIndex);
    requestPlayRef.current(selectedCourseId, selectedTopic.id, from);
  }, [spokenLanguage, selectedTopic, selectedCourseId, tts.currentSentenceIndex]);


  /**
   * Plain-English status line. Every state the engine can be in gets words,
   * so a press or a language switch always visibly does something.
   */
  const narrationStatus = useMemo(() => {
    const lang = languageLabel(spokenLanguage);
    switch (tts.status) {
      case 'unsupported': return 'Audio playback is not supported in this browser';
      case 'error': return 'Playback stopped — press play to try again';
      case 'switching': return `Switching to ${lang}…`;
      case 'recovering': return 'Reconnecting the audio…';
      case 'starting': return `Starting ${lang}…`;
      case 'paused': return 'Paused';
      case 'playing': return languageFallsBack ? `Playing in English (${lang} not prepared)` : `Playing in ${lang}`;
      default: return tts.voiceAvailable ? '' : `Limited ${lang} audio support on this device`;
    }
  }, [tts.status, tts.voiceAvailable, spokenLanguage, languageFallsBack]);

  /**
   * "Preparing topic" state.
   *
   * Derived from the engine status the player already tracks, with a safety
   * timeout: if preparation somehow never completes the transport re-enables
   * itself rather than leaving the viewer with dead buttons.
   */
  const engineBusy = tts.status === 'starting' || tts.status === 'switching' || tts.status === 'recovering';
  const [busyTimedOut, setBusyTimedOut] = useState(false);
  useEffect(() => {
    if (!engineBusy) { setBusyTimedOut(false); return; }
    const t = window.setTimeout(() => setBusyTimedOut(true), 6000);
    return () => window.clearTimeout(t);
  }, [engineBusy]);
  const preparing = engineBusy && !busyTimedOut;

  /**
   * Audio options — a listener-facing grouping (voice style + accent) that
   * resolves down to the single `voiceIndex` playback already uses, so the
   * narration path itself is untouched.
   */
  const [audioStyle, setAudioStyle] = useState<VoiceStyle>('default');
  const [audioAccent, setAudioAccent] = useState<string>('default');
  const audioChoices = useMemo(() => {
    const voices = tts.getVoicesForLanguage(tts.settings.language);
    return {
      voices,
      styles: Array.from(new Set(voices.map(classifyVoiceStyle))),
      accents: accentsOf(voices),
    };
  }, [tts, tts.settings.language]);
  const applyAudioChoice = useCallback((style: VoiceStyle, accent: string) => {
    setAudioStyle(style);
    setAudioAccent(accent);
    tts.updateSettings({ voiceIndex: indexForChoice(audioChoices.voices, style, accent) });
  }, [audioChoices.voices, tts]);



  // Navigation - select topic without playing
  const selectTopic = useCallback((courseId: string, topicId: string) => {
    stopAllPlayback();
    setSelectedCourseId(courseId);
    setSelectedTopicId(topicId);
    setCurrentMediaId(null);
    setLinkedSentenceMediaId(null);
    setMediaFaded(false);
    setVideoPlaying(false);
    if (compactNavigation) setMobileSidebarOpen(false);
  }, [stopAllPlayback, compactNavigation]);

  const previousTopic = useCallback(() => {
    if (!selectedCourse?.topics || !selectedTopicId) return;
    const idx = selectedCourse.topics.findIndex(t => t.id === selectedTopicId);
    if (idx > 0) {
      startTopic(selectedCourse.id, selectedCourse.topics[idx - 1].id, 0);
    }
  }, [selectedCourse, selectedTopicId, startTopic]);

  const nextTopic = useCallback(() => {
    const next = findNextTopic();
    if (next) {
      startTopic(next.courseId, next.topic.id, 0);
    }
  }, [findNextTopic, startTopic]);

  const playFromStart = useCallback(() => {
    if (podcastCourses.length > 0 && podcastCourses[0].topics.length > 0) {
      startTopic(podcastCourses[0].id, podcastCourses[0].topics[0].id, 0);
    }
  }, [podcastCourses, startTopic]);

  const playFromCourseStart = useCallback(() => {
    if (selectedCourse?.topics && selectedCourse.topics.length > 0) {
      startTopic(selectedCourse.id, selectedCourse.topics[0].id, 0);
    }
  }, [selectedCourse, startTopic]);

  const togglePlayPause = useCallback(() => {
    if (currentMedia?.type === 'video' && videoRef.current) {
      if (videoRef.current.paused) {
        tts.pause();
        videoRef.current.play().catch(() => {});
        setVideoPlaying(true);
      } else {
        videoRef.current.pause();
        setVideoPlaying(false);
      }
      return;
    }
    
    if (tts.isSpeaking && !tts.isPaused) {
      tts.pause();
      isPlayingRef.current = false;
    } else if (tts.isPaused) {
      tts.resume();
      isPlayingRef.current = true;
    } else if (selectedTopic) {
      requestPlay(selectedCourseId || selectedTopic.course_id, selectedTopic.id, 0);
    }
  }, [tts, currentMedia, selectedTopic, requestPlay, selectedCourseId]);

  /**
   * Keyboard controls. Ignored while typing anywhere, so search boxes and
   * text fields keep working normally.
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (shouldIgnoreShortcut(e)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      switch (e.key) {
        case ' ':
          e.preventDefault();
          togglePlayPause();
          break;
        case 'ArrowRight':
          e.preventDefault();
          nextTopic();
          break;
        case 'ArrowLeft':
          e.preventDefault();
          previousTopic();
          break;
        case 'Escape':
          setShowSettings(false);
          break;
        default:
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [togglePlayPause, nextTopic, previousTopic]);


  const stopVideoForNav = useCallback(() => {
    if (videoPlaying && videoRef.current) {
      videoRef.current.pause();
      videoRef.current.currentTime = 0;
      videoRef.current.onended = null;
      setVideoPlaying(false);
    }
  }, [videoPlaying]);

  const handlePreviousSentence = useCallback(() => {
    stopVideoForNav();
    isPlayingRef.current = true;
    tts.previousSentence();
  }, [tts, stopVideoForNav]);

  const handleNextSentence = useCallback(() => {
    stopVideoForNav();
    isPlayingRef.current = true;
    tts.nextSentence();
  }, [tts, stopVideoForNav]);

  const toggleCourse = (courseId: string) => {
    setExpandedCourses(prev => {
      const next = new Set(prev);
      if (next.has(courseId)) next.delete(courseId);
      else next.add(courseId);
      return next;
    });
  };

  // Progress
  const progressStep = tts.totalSentences > 0 ? Math.max(0, tts.currentSentenceIndex + 1) : 0;
  const progressPercent = tts.totalSentences > 0 ? (progressStep / tts.totalSentences) * 100 : 0;
  const sentenceDisplay = tts.totalSentences > 0 ? `${progressStep}/${tts.totalSentences}` : '';

  // Pre-parse sentences for the scrubber chips (so we can render them even before playback starts).
  const scrubberSentences = useMemo(() => {
    if (!selectedTopic) return [] as string[];
    // A prepared translation is already one line per sentence — never re-split
    // it, or the chips would stop matching the linked media positions.
    if (activeTranslation) return activeTranslation.sentences;
    const text = getNarrationHtml(selectedTopic);
    return tts.parseIntoSentences(text);
  }, [selectedTopic, activeTranslation, getNarrationHtml, tts.parseIntoSentences]);

  /* The narration script is NEVER rendered on screen. The podcast is meant to
     be heard, not read — no caption, no opt-in switch. `scrubberSentences`
     stays, purely to position sentence-linked media. */



  const chapterTopics = selectedCourse?.topics || [];

  const jumpToSentenceAt = useCallback((index: number) => {
    if (!selectedTopic || !selectedCourseId) return;
    stopVideoForNav();
    if (tts.isSpeaking || tts.isPaused) {
      isPlayingRef.current = true;
      tts.jumpToSentence(index);
    } else {
      // Not playing yet — start from this sentence.
      requestPlay(selectedCourseId, selectedTopic.id, index);
    }
  }, [selectedTopic, selectedCourseId, tts, stopVideoForNav, requestPlay]);

  if (!canPodcast) {
    return (
      <div className="flex-1 flex items-center justify-center p-4">
        <EmptyState
          icon={Headphones}
          title="Podcast Mode"
          description="You need podcast permissions to access this feature."
        />
      </div>
    );
  }

  if (podcastCourses.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center p-4">
        <EmptyState
          icon={Headphones}
          title="No Podcast Content"
          description="No topics have been enabled for podcast mode. Enable podcast mode in the Course Editor to listen to content."
        />
      </div>
    );
  }

  // Sidebar content (shared between desktop and mobile Sheet)
  const sidebarContentEl = (
    <div className="flex flex-col h-full">
      <div className="p-4 border-b border-border/50">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold flex items-center gap-2">
            <Headphones className="h-5 w-5 text-primary" />
            Podcast Mode
          </h2>
          <button
            onClick={() => setShowAnalytics(true)}
            className="p-1.5 rounded-md hover:bg-muted transition-colors text-muted-foreground"
            title="Podcast Analytics"
          >
            <BarChart3 className="h-4 w-4" />
          </button>
          {selectedCourse && courseHasCanvas(selectedCourse.id) && (
            <button
              onClick={() => setExportDialogOpen(true)}
              disabled={exporting}
              className="inline-flex items-center gap-1.5 p-1.5 rounded-md hover:bg-muted transition-colors text-muted-foreground disabled:opacity-50"
              title="Export offline presentation (ZIP)"
            >
              <Download className={cn('h-4 w-4', exporting && 'animate-pulse text-primary')} />
              {exportProgress && (
                <span className="text-[11px] tabular-nums">
                  {exportProgress.total > 1
                    ? `${Math.round((exportProgress.loaded / exportProgress.total) * 100)}%`
                    : '…'}
                </span>
              )}
            </button>
          )}
          <OfflineExportDialog
            open={exportDialogOpen}
            onOpenChange={setExportDialogOpen}
            onConfirm={({ includeWatermark }) => handleOfflineExport(includeWatermark)}
          />

        </div>
      </div>
      
      <div className="flex-1 overflow-y-auto scrollbar-thin p-2">
        {podcastCourses.map((course) => (
          <div key={course.id}>
            <button onClick={() => toggleCourse(course.id)} className="w-full tree-item min-h-[44px]" title={course.title}>
              <ChevronDown className={cn('h-4 w-4 transition-transform flex-shrink-0', !expandedCourses.has(course.id) && '-rotate-90')} />
              <BookOpen className="h-4 w-4 text-primary flex-shrink-0" />
              <span className="flex-1 text-left truncate">{course.title}</span>
            </button>
            
            {expandedCourses.has(course.id) && course.topics && (
              <div className="ml-6 mt-1 space-y-1">
                {/* The choice only appears when the course really has topics
                    of both kinds — otherwise it would promise a format that
                    does not exist. A single-format course says so instead. */}
                {course.mixed ? (
                  <div className="mb-2 px-1">
                    <PlaybackModePill
                      value={courseModeChoice[course.id] ?? 'regular'}
                      onChange={(mode) => chooseCourseMode(course.id, mode)}
                    />
                  </div>
                ) : (
                  <div className="mb-2 px-2 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    {course.hasCanvas ? <Sparkles className="h-3 w-3" /> : <Radio className="h-3 w-3" />}
                    <span>{course.hasCanvas ? 'Canvas only' : 'Regular only'}</span>
                  </div>
                )}
                {course.topics.map((topic) => {
                  const support = modeSupport(topic as any);
                  return (
                  <button
                    key={topic.id}
                    onClick={() => startTopic(course.id, topic.id, 0)}
                    className={cn('w-full tree-item pl-4 min-h-[44px]', topic.id === selectedTopicId && 'active')}
                    title={`${topic.title} — ${support === 'both' ? 'Regular and Canvas' : support === 'canvas-only' ? 'Canvas only' : 'Regular only'}`}
                  >
                    <FileText className="h-4 w-4 flex-shrink-0" />
                    <span className="flex-1 text-left truncate">{topic.title}</span>
                    {/* What this topic can actually play in, before you start it. */}
                    <span className="flex-shrink-0 flex items-center gap-0.5 opacity-70">
                      {support !== 'canvas-only' && <Radio className="h-3 w-3" />}
                      {support !== 'regular-only' && <Sparkles className="h-3 w-3" />}
                    </span>
                  </button>
                  );
                })}

              </div>
            )}

          </div>
        ))}
      </div>

      {/* Knowledge Chat */}
      <div className="p-2 border-t border-border/50">
        <KnowledgeChat courseId={selectedCourseId || undefined} topicId={selectedTopicId || undefined} />
      </div>
    </div>
  );

  return (
    <div
      className="flex-1 flex h-full min-h-0 overflow-hidden relative select-none"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
    >
      {/* Phones held upright see a very small 16:9 slide — nudge, never block. */}
      {selectedTopicId && <RotateHint />}
      {/* Desktop Sidebar — hidden while canvas overlay is active so the
          cinematic view isn't chopped by the topic tree. */}
      {!compactNavigation && !canvasPresenterOpen && (
        <aside className="w-72 glass-panel border-r border-border/50 flex flex-col">
          {sidebarContentEl}
        </aside>
      )}

      {/* Overlay Sidebar Sheet — used on mobile always, and on desktop while
          canvas mode is active so viewers can browse topics without exiting. */}
      {(compactNavigation || canvasPresenterOpen) && (
        <Sheet open={mobileSidebarOpen} onOpenChange={setMobileSidebarOpen}>
          <SheetContent side="left" className="w-[320px] p-0 bg-background/90 backdrop-blur">
            <SheetTitle className="sr-only">Topics</SheetTitle>
            {sidebarContentEl}
          </SheetContent>
        </Sheet>
      )}

      {/* Main Content — strict 3-row grid so the stage cell has a bounded
          height and media inside `object-contain max-h-full` can never
          overflow, no matter how tall the controls or carousel grow. */}
      <div
        className="flex-1 grid min-h-0 relative"
        style={{ gridTemplateRows: 'minmax(0,1fr)' }}
      >
        {/* Global roaming watermark — one instance covers regular stage,
            canvas overlay, topic-card fallback, and player. Sits under
            Sheets/Dialogs (z-50+) but above every in-column layer. */}
        {selectedTopic && shouldShowFor((currentMedia as any)?.created_at ?? (selectedTopic as any)?.created_at ?? null) && (
          <div className="pointer-events-none absolute inset-0 z-[45]">
            <RoamingWatermark
              settings={watermark}
              viewerLabel={license?.username ? `viewer: ${license.username}` : undefined}
            />
          </div>
        )}
        {selectedTopic ? (
          <>
            {/* Mobile: Courses button */}
            {compactNavigation && (
              <button
                onClick={() => setMobileSidebarOpen(true)}
                className="absolute top-2 left-2 z-20 inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-background/80 backdrop-blur border border-border/50 text-sm shadow-sm min-h-[44px]"
              >
                <List className="h-4 w-4 text-primary" />
                <span>Topics</span>
              </button>
            )}

            {/* Media Display — collapsed in canvas mode because the cinematic
                overlay above already renders the same media. Keeps mode chip
                accessible via the overlay's own controls. */}
            {canvasPresenterOpen && selectedCourse ? (
              <div className="flex-1 min-h-0 relative bg-black flex flex-col">
                <div
                  className="flex-1 min-h-0 relative transition-[margin] duration-300 ease-out"
                  style={{ marginBottom: stageInset }}
                >
                  <CinematicPresenter
                    course={selectedCourse as any}
                    onExit={exitPlayer}
                    onSwitchToRegular={() => { if (topicSupportsRegular && selectedCourseId) chooseCourseMode(selectedCourseId, 'regular'); else exitPlayer(); }}
                    controlledTopicId={selectedTopicId}
                    controlledMedia={canvasFocusMedia}
                    allowedMediaIds={linkedTopicMediaIds}
                    hideChrome
                    hideFrameMedia
                    mediaSyncKey={mediaSyncKey}
                    containerClassName="absolute inset-0 overflow-hidden"
                  />
                  <button
                    onClick={() => setMobileSidebarOpen(true)}
                    className="absolute top-3 left-3 z-50 inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/60 hover:bg-black/80 text-white text-xs backdrop-blur border border-white/10 min-h-[36px]"
                    title="Browse topics"
                  >
                    <List className="h-3.5 w-3.5" /> Topics
                  </button>
                  {/* Canvas-only topics have no Regular view to fall back to,
                      so leaving means closing the player, not switching mode. */}
                  <button
                    onClick={() => { if (topicSupportsRegular && selectedCourseId) chooseCourseMode(selectedCourseId, 'regular'); else exitPlayer(); }}
                    className="absolute top-3 right-3 z-50 px-3 py-1.5 rounded-full bg-black/70 hover:bg-black/90 text-white text-xs min-h-[36px]"
                    title={topicSupportsRegular ? 'Switch back to the Regular podcast' : 'Close the player and return to the topic list'}
                  >
                    {topicSupportsRegular ? 'Exit canvas' : 'Close'}
                  </button>
                  {/* Mode toggle inside canvas branch so mobile users can
                      swap Regular / Canvas without leaving the topic. Shown
                      only when this topic genuinely has both. */}
                  {topicSupportsRegular && (
                    <div className="absolute top-3 left-28 z-50 flex items-center gap-1 rounded-full bg-black/70 backdrop-blur border border-white/15 shadow-lg p-1 opacity-60 hover:opacity-100 transition-opacity">
                      <button
                        onClick={() => { if (selectedCourseId) chooseCourseMode(selectedCourseId, 'regular'); else setPlayMode('regular'); }}
                        className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs text-white/70 hover:text-white min-h-[32px]"
                        title="Regular podcast"
                      >
                        <Radio className="h-3.5 w-3.5" /> Regular
                      </button>

                      <button
                        className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs bg-primary text-primary-foreground min-h-[32px]"
                        title="Canvas podcast (current)"
                      >
                        <Sparkles className="h-3.5 w-3.5" /> Canvas
                      </button>
                    </div>
                  )}
                  {blankNotice && (
                    <div className="absolute top-14 left-1/2 -translate-x-1/2 z-50 max-w-[90%] rounded-lg bg-amber-500/95 text-amber-950 text-sm shadow-xl px-4 py-2 flex items-center gap-3">
                      <span className="flex-1">{blankNotice}</span>
                      <button onClick={() => setBlankNotice(null)} className="text-amber-950/70 hover:text-amber-950" aria-label="Dismiss"><X className="h-4 w-4" /></button>
                    </div>
                  )}
                  {translationNotice && (
                    <div className="absolute top-14 right-3 z-50 max-w-[70%] rounded-lg bg-amber-500/95 text-amber-950 text-xs shadow-lg px-3 py-1.5">
                      {translationNotice}
                    </div>
                  )}
                  {/* Progress + sentence counter live in the transport bar below.
                      Intentionally NOT duplicated inside the cinematic stage. */}
                </div>
                {/* Canvas-mode linked-media strip now lives in the floating
                    transport chrome below so the cinematic stage keeps its
                    full height. */}
              </div>
            ) : (
            <div className={cn(
              "min-h-0 h-full relative overflow-hidden bg-gradient-to-br from-black via-slate-950 to-black",
              canvasPresenterOpen && "invisible"
            )}>
              {blankNotice && !canvasPresenterOpen && (
                <div className="absolute top-14 left-1/2 -translate-x-1/2 z-40 max-w-[90%] rounded-lg bg-amber-500/95 text-amber-950 text-sm shadow-xl px-4 py-2 flex items-center gap-3">
                  <span className="flex-1">{blankNotice}</span>
                  <button onClick={() => setBlankNotice(null)} className="text-amber-950/70 hover:text-amber-950" aria-label="Dismiss"><X className="h-4 w-4" /></button>
                </div>
              )}
              {/* Narration status — so a tap or a language change is never
                  silent. Always says what the player is actually doing. */}
              {!canvasPresenterOpen && narrationStatus && (
                <div className="absolute top-2 left-2 z-30 rounded-full bg-background/80 backdrop-blur border border-border/60 shadow px-3 py-1 text-xs text-foreground/90 flex items-center gap-2">
                  <span className="font-medium">{narrationStatus}</span>
                </div>
              )}
              {!canvasPresenterOpen && translationNotice && (
                <div className="absolute top-11 left-2 z-30 max-w-[85%] rounded-lg bg-amber-500/95 text-amber-950 text-xs shadow px-3 py-1.5">
                  {translationNotice}
                </div>
              )}
              {/* Mode chip. A topic with both formats gets a real toggle; a
                  single-format topic gets a plain label, so the interface can
                  never offer a mode the topic does not have. */}
              {selectedTopic && (
                <div className="absolute top-2 right-2 z-30 flex items-center gap-1 rounded-full bg-background/80 backdrop-blur border border-border/60 shadow-lg p-1">
                  {topicModeSupport === 'both' ? (
                    <>
                      <button
                        onClick={() => { if (selectedCourseId) chooseCourseMode(selectedCourseId, 'regular'); else setPlayMode('regular'); }}
                        className={cn(
                          'flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs',
                          playMode === 'regular'
                            ? 'bg-primary text-primary-foreground'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                        title="Regular — narration with the topic slide"
                      >
                        <Radio className="h-3.5 w-3.5" /> Regular
                      </button>
                      <button
                        onClick={() => { if (selectedCourseId) chooseCourseMode(selectedCourseId, 'canvas'); else setPlayMode('canvas'); }}
                        className={cn(
                          'flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs',
                          playMode === 'canvas'
                            ? 'bg-primary text-primary-foreground'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                        title="Canvas — cinematic style"
                      >
                        <Sparkles className="h-3.5 w-3.5" /> Canvas
                      </button>
                    </>
                  ) : (
                    <span
                      className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs text-muted-foreground"
                      title="This topic is only prepared in this format"
                    >
                      <Radio className="h-3.5 w-3.5" /> Regular only
                    </span>
                  )}
                </div>
              )}

              <div
                data-drawing-stage="1"
                className="absolute inset-0 transition-[bottom] duration-300 ease-out"
                style={{ bottom: stageInset }}
              >
                <div className="relative w-full h-full">
              {currentMedia ? (
                <StageFrame
                  media={{ id: currentMedia.id, url: currentMedia.url, type: currentMedia.type as any, display_name: currentMedia.display_name }}
                  className={cn('h-full max-h-full transition-opacity duration-500', mediaFaded && 'opacity-40')}
                  showMotes
                  renderVideo={(m) => (
                    <div className="relative flex h-full w-full items-center justify-center overflow-hidden">
                      <video
                        ref={videoRef}
                        src={m.url}
                        className="max-w-full max-h-full object-contain rounded-xl shadow-2xl ring-1 ring-white/10"
                        controls
                        autoPlay={videoPlaying}
                        onEnded={handleVideoEnd}
                        onPlay={() => { tts.pause(); setVideoPlaying(true); }}
                        onPause={() => {
                          if (videoRef.current && videoRef.current.ended) return;
                          setVideoPlaying(false);
                        }}
                      />
                      <button
                        onClick={handleCloseVideo}
                        className="absolute top-3 right-3 p-2.5 bg-black/70 hover:bg-black/90 rounded-lg transition-colors z-10 min-h-[40px] min-w-[40px] flex items-center justify-center"
                        title="Skip video and resume audio"
                      >
                        <X className="h-5 w-5 text-white" />
                      </button>
                    </div>
                  )}
                />
              ) : hasSlideContent ? (
                /* Regular mode shows the authored slide — layout, embedded
                   pictures and text style — not just a title card. Embedded
                   addresses are resolved to short-lived links inside. */
                <div className="absolute inset-0 flex items-center justify-center px-2 py-2">
                  <div aria-hidden className="absolute inset-0 pointer-events-none" style={{ background: 'radial-gradient(ellipse at center, rgba(59,130,246,0.14) 0%, transparent 65%)' }} />
                  <PodcastTopicSlide
                    allowEnlarge
                    title={selectedTopic.title}
                    content={(selectedTopic as any).content}
                    textTemplate={(selectedTopic as any).text_template}
                    className="relative"
                  />
                </div>
              ) : (
                <div className="absolute inset-0 flex items-center justify-center px-6">
                  <div aria-hidden className="absolute inset-0 pointer-events-none" style={{ background: 'radial-gradient(ellipse at center, rgba(59,130,246,0.18) 0%, transparent 60%)' }} />
                  <div className="relative text-center max-w-3xl">
                    <p className="mb-3 text-[11px] font-medium uppercase tracking-[0.18em] text-white/55">{selectedCourse?.title}</p>
                    <h2 className="text-3xl font-bold tracking-tight sm:text-5xl text-white">{selectedTopic.title}</h2>
                  </div>
                </div>
              )}

                </div>
              </div>

              {currentMedia && (
                <div
                  className="absolute left-1/2 -translate-x-1/2 glass-panel px-3 py-1.5 rounded-lg max-w-[90%] z-20 transition-[bottom] duration-300 ease-out"
                  style={{ bottom: stageInset + 16 }}
                >
                  <p className="text-sm truncate">{currentMedia.display_name}</p>
                </div>
              )}
            </div>
            )}

            {/* Always-on hairline progress: position stays readable even when
                the transport chrome is tucked away. */}
            <div
              className={cn(
                'absolute inset-x-0 bottom-0 z-40 h-[3px] bg-white/10 pointer-events-none transition-opacity duration-300',
                chrome.visible ? 'opacity-0' : 'opacity-100',
              )}
            >
              <div
                className="h-full bg-primary/80 transition-[width] duration-300"
                style={{ width: `${Math.min(100, Math.max(0, progressPercent))}%` }}
              />
            </div>


            {/* Floating transport chrome — carousel + player controls live in
                one auto-hiding overlay pinned to the bottom of the stage, so
                the media area never loses height to the controls. */}
            <div
              ref={chromeRef}
              {...chrome.hoverProps}
              className={cn(
                'absolute inset-x-0 bottom-0 z-50 flex flex-col justify-end pointer-events-none',
                'transition-transform duration-300 ease-out',
                chrome.visible ? 'translate-y-0' : 'translate-y-[calc(100%-6px)]',
              )}
              style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
            >
            {/* Reveal handle — always tappable, even while chrome is hidden. */}
            <div className="pointer-events-auto flex justify-center">
              <button
                onClick={chrome.reveal}
                aria-label={chrome.visible ? 'Controls visible' : 'Show controls'}
                className={cn(
                  'mb-1 h-6 w-16 rounded-full bg-background/70 backdrop-blur border border-border/50 shadow flex items-center justify-center transition-opacity',
                  chrome.visible ? 'opacity-0 pointer-events-none' : 'opacity-90',
                )}
              >
                <ChevronUp className="h-3.5 w-3.5 text-muted-foreground" />
              </button>
            </div>
            {/* Media Carousel — hidden in canvas mode (duplicate of the
                cinematic camera focus) and hidden on mobile to free stage
                height (thumbnails in canvas branch cover that case). */}
            {linkedTopicMedia.length > 0 && canvasPresenterOpen && (
              <div className={cn('shrink-0 bg-gradient-to-t from-black/95 to-black/70 backdrop-blur px-3 py-1.5 border-t border-white/10', chromeLocked ? 'pointer-events-none' : 'pointer-events-auto')}>
                <div className="flex items-center gap-2 overflow-x-auto scrollbar-thin">
                  {linkedTopicMedia.map((media, idx) => (
                    <button
                      key={media.id}
                      onClick={() => {
                        setCurrentMediaId(media.id);
                        setLinkedSentenceMediaId(media.id);
                        currentMediaIdRef.current = media.id;
                        setMediaSyncKey((k) => k + 1);
                      }}
                      className={cn(
                        'flex-shrink-0 rounded-lg overflow-hidden border-2 transition-all relative h-12 w-20',
                        linkedSentenceMediaId === media.id ? 'border-primary ring-2 ring-primary/40' : 'border-white/20 hover:border-white/60'
                      )}
                      title={media.display_name}
                    >
                      <div className="absolute top-0 left-0 bg-primary/80 text-primary-foreground text-[10px] px-1 rounded-br z-10">{idx + 1}</div>
                      {media.type === 'image' ? (
                        <ResilientMediaImage src={media.url || ''} alt="" className="h-full w-full object-cover" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
                      ) : media.type === 'video' ? (
                        <video src={media.url} className="h-full w-full object-cover" muted playsInline />
                      ) : (
                        <div className="h-full w-full flex items-center justify-center bg-muted/30"><FileText className="h-5 w-5 text-white/60" /></div>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {linkedTopicMedia.length > 0 && !canvasPresenterOpen && !isMobile && (
              <div className={cn('glass-panel border-t border-border/50 p-1.5 rounded-none h-[74px]', chromeLocked ? 'pointer-events-none' : 'pointer-events-auto')}>
                <div className="flex items-center gap-2 overflow-x-auto scrollbar-thin h-full">
                  {linkedTopicMedia.map((media, idx) => (
                    <button
                      key={media.id}
                      onClick={() => {
                        setCurrentMediaId(media.id);
                        setLinkedSentenceMediaId(media.id);
                        currentMediaIdRef.current = media.id;
                      }}
                      className={cn(
                        'flex-shrink-0 rounded overflow-hidden border-2 transition-all relative min-w-[48px]',
                        isMobile ? 'h-14' : 'h-16',
                        currentMediaId === media.id ? 'border-primary ring-2 ring-primary/30' : 'border-transparent hover:border-primary/50'
                      )}
                    >
                      <div className="absolute top-0 left-0 bg-primary/80 text-primary-foreground text-[10px] px-1 rounded-br">
                        {idx + 1}
                      </div>
                      {media.type === 'image' ? (
                        <ResilientMediaImage src={media.url || ''} alt="" className="h-full w-auto object-cover" loading="lazy" referrerPolicy="no-referrer" />
                      ) : media.type === 'document' ? (
                        <div className={cn("h-full flex items-center justify-center bg-muted/50", isMobile ? "w-12" : "w-16")}>
                          <FileText className="h-5 w-5 text-primary/60" />
                        </div>
                      ) : (
                        <video src={media.url} className="h-full w-auto object-cover" />
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Player Controls — sleek fixed-height bar. Settings live in a
                Sheet (bottom on mobile, right on desktop) so opening them
                never eats the stage. */}
              <div className={cn(
                'glass-panel-elevated border-t border-border/50 rounded-none px-2 py-1 sm:px-3 sm:py-1.5 relative z-50',
                chromeLocked ? 'pointer-events-none' : 'pointer-events-auto',
              )}>
              {preparing && (
                <div className="absolute inset-0 z-10 rounded-none bg-background/45 backdrop-blur-[1px] flex items-center justify-center gap-2 text-xs text-foreground/80">
                  <span className="h-2 w-2 rounded-full bg-primary animate-pulse" />
                  Preparing topic…
                </div>
              )}
              <div className="max-w-2xl mx-auto">
                <div className="mb-1 sm:mb-1.5">
                  {/* Single segmented seek bar: the old static progress bar
                      looked clickable but wasn't, while the real controls were
                      the dots below it. Now there is exactly one. */}
                  <PlaybackScrubber
                    total={scrubberSentences.length}
                    current={tts.currentSentenceIndex}
                    onSeek={jumpToSentenceAt}
                    label={selectedTopic?.title || selectedCourse?.title}
                    counter={sentenceDisplay}
                  />
                  {tts.error && (
                    <div className="mt-2 text-xs text-destructive">{tts.error}</div>
                  )}
                </div>




                {/* Controls - wrap on mobile */}
                <div className={cn(
                  "flex flex-wrap items-center justify-center",
                    isMobile ? "gap-0.5" : "gap-1.5"
                )}>

                  {!isMobile && (
                  <button onClick={playFromStart} className="p-2 rounded-lg hover:bg-muted transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center" title="Play from beginning">
                    <ListMusic className="h-4 w-4" />
                  </button>
                  )}
                  {!isMobile && (
                  <button onClick={playFromCourseStart} className="p-2 rounded-lg hover:bg-muted transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center" title="Restart course">
                    <RotateCcw className="h-4 w-4" />
                  </button>
                  )}
                  <button onClick={previousTopic} className="p-2 rounded-lg hover:bg-muted transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center" title="Previous topic">
                    <SkipBack className="h-4 w-4" />
                  </button>
                  <button onClick={handlePreviousSentence} className="p-2 rounded-lg hover:bg-muted transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center" title="Previous sentence">
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button onClick={togglePlayPause} className={cn(
                    "rounded-full bg-primary text-primary-foreground hover:bg-primary/90 transition-colors flex items-center justify-center",
                    isMobile ? "p-2.5" : "p-3"
                  )}>
                    {(tts.isSpeaking && !tts.isPaused) || videoPlaying ? (
                      <Pause className={cn(isMobile ? "h-5 w-5" : "h-6 w-6")} />
                    ) : (
                      <Play className={cn(isMobile ? "h-5 w-5 ml-0.5" : "h-6 w-6 ml-0.5")} />
                    )}
                  </button>
                  <button onClick={handleNextSentence} className="p-2 rounded-lg hover:bg-muted transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center" title="Next sentence">
                    <ChevronRight className="h-4 w-4" />
                  </button>
                  <button onClick={nextTopic} className="p-2 rounded-lg hover:bg-muted transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center" title="Next topic">
                    <SkipForward className="h-4 w-4" />
                  </button>
                  <button
                    onClick={() => setContinuousPlay(!continuousPlay)}
                    className={cn('p-2 rounded-lg transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center', continuousPlay ? 'bg-primary/20 text-primary' : 'hover:bg-muted')}
                    title={continuousPlay ? "Continuous play ON" : "Continuous play OFF"}
                  >
                    <Repeat className="h-4 w-4" />
                  </button>
                  <button
                    onClick={() => setShowSettings(!showSettings)}
                    className={cn('p-2 rounded-lg transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center', showSettings ? 'bg-primary/20 text-primary' : 'hover:bg-muted')}
                    title="Settings"
                  >
                    <Settings className="h-4 w-4" />
                  </button>
                  <button
                    onClick={chrome.togglePinned}
                    className={cn('p-2 rounded-lg transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center', chrome.pinned ? 'bg-primary/20 text-primary' : 'hover:bg-muted')}
                    title={chrome.pinned ? 'Unpin controls (auto-hide)' : 'Pin controls (always visible)'}
                  >
                    {chrome.pinned ? <Pin className="h-4 w-4" /> : <PinOff className="h-4 w-4" />}
                  </button>
                </div>

                {/* Settings live in a Sheet — see below (rendered outside
                    the controls flow so they never squeeze the stage). */}
              </div>
            </div>
            </div>
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center px-4">
            {compactNavigation && (
              <button
                onClick={() => setMobileSidebarOpen(true)}
                className="absolute top-4 left-4 z-20 inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-muted hover:bg-muted/80 border border-border/50 text-sm transition-colors shadow-sm min-h-[44px]"
              >
                <List className="h-4 w-4 text-primary" />
                <span>Topics</span>
              </button>
            )}
            <EmptyState
              icon={Headphones}
              title="Select a Topic"
              description={compactNavigation ? 'Tap "Topics" to choose a topic to listen' : 'Choose a topic from the sidebar to start listening'}
            />
          </div>
        )}
      </div>

      {/* Podcast Analytics Dialog */}
      <PodcastAnalytics open={showAnalytics} onOpenChange={setShowAnalytics} />

      {/* Player settings — bottom sheet on mobile, right sheet on desktop.
          Keeps the stage full-height at all times because settings never
          push into the controls flow. */}
      <Sheet open={showSettings} onOpenChange={setShowSettings}>
        <SheetContent side={isMobile ? 'bottom' : 'right'} className={cn('bg-background/95 backdrop-blur', isMobile ? 'h-[75vh] rounded-t-2xl' : 'w-[380px]')}>
          <div className="space-y-5 pt-2 overflow-y-auto max-h-full pr-1">
            <div>
              <SheetTitle>Playback settings</SheetTitle>
              <p className="text-xs text-muted-foreground">Audio options, speed and language.</p>
            </div>
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <label className="text-sm w-20 flex-shrink-0">Speed</label>
                <Slider value={[tts.settings.rate]} onValueChange={([v]) => tts.updateSettings({ rate: v })} min={0.5} max={2} step={0.1} className="flex-1" />
                <span className="text-sm w-10 text-right font-mono">{tts.settings.rate}x</span>
              </div>
              <div className="flex items-center gap-3">
                <label className="text-sm w-20 flex-shrink-0">Pitch</label>
                <Slider value={[tts.settings.pitch]} onValueChange={([v]) => tts.updateSettings({ pitch: v })} min={0.5} max={2} step={0.1} className="flex-1" />
                <span className="text-sm w-10 text-right font-mono">{tts.settings.pitch}</span>
              </div>
              <div className="flex items-center gap-3">
                <label className="text-sm w-20 flex-shrink-0">Volume</label>
                <Slider value={[tts.settings.volume]} onValueChange={([v]) => tts.updateSettings({ volume: v })} min={0} max={1} step={0.1} className="flex-1" />
                <Volume2 className="h-4 w-4 flex-shrink-0" />
              </div>
              {/* Every language the author has touched is listed. Ones that are
                  prepared but not approved yet are shown greyed with the reason,
                  so "missing" and "not approved" are never confused. */}
              <div className="space-y-1.5">
                <label className="text-sm">Language</label>
                <Select value={tts.settings.language} onValueChange={(v) => tts.updateSettings({ language: v })}>
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {languageOptions.map((opt) => (
                      <SelectItem key={opt.code} value={opt.code} disabled={!opt.ready}>
                        {opt.label}
                        {!opt.ready ? ` — ${opt.reason}` : tts.hasVoiceForLanguage(opt.code) ? '' : ' — limited audio support on this device'}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {translationsLoading && (
                  <p className="text-xs text-muted-foreground">Checking prepared languages…</p>
                )}
                {!translationsLoading && languageFallsBack && (
                  <p className="text-xs text-amber-600">
                    This topic has not been prepared in {languageLabel(spokenLanguage)} yet, so it plays in English.
                  </p>
                )}

                {!tts.voiceAvailable && (
                  <p className="text-xs text-amber-600">
                    This device reports limited audio support for {languageLabel(spokenLanguage)}. If the playback
                    sounds correct, you can ignore this. If it sounds wrong, add {languageLabel(spokenLanguage)} to
                    your device's language settings and reopen the player.
                  </p>
                )}
              </div>
              <div className="space-y-2.5">
                <label className="text-sm font-medium">Audio options</label>
                {audioChoices.voices.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    This device offers no choices for {languageLabel(spokenLanguage)} — the system default is used.
                  </p>
                ) : (
                  <>
                    <div className="space-y-1.5">
                      <label className="text-xs text-muted-foreground">Voice style</label>
                      <Select value={audioStyle} onValueChange={(v) => applyAudioChoice(v as VoiceStyle, audioAccent)}>
                        <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="default">System default</SelectItem>
                          {audioChoices.styles.includes('male') && <SelectItem value="male">Male</SelectItem>}
                          {audioChoices.styles.includes('female') && <SelectItem value="female">Female</SelectItem>}
                        </SelectContent>
                      </Select>
                    </div>
                    {audioChoices.accents.length > 1 && (
                      <div className="space-y-1.5">
                        <label className="text-xs text-muted-foreground">Accent</label>
                        <Select value={audioAccent} onValueChange={(v) => applyAudioChoice(audioStyle, v)}>
                          <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="default">System default</SelectItem>
                            {audioChoices.accents.map((a) => (
                              <SelectItem key={a} value={a}>{languageLabel(a) !== a ? languageLabel(a) : a}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                    <p className="text-xs text-muted-foreground">
                      Leave these on system default and your device picks the best available audio automatically.
                    </p>
                   </>
                )}
              </div>
            </div>
          </div>
        </SheetContent>
      </Sheet>
      {/* The old "Choose podcast mode" popup was removed: the Regular/Canvas
          choice now lives in the courses & topics navigation pane, so viewers
          decide before starting instead of being interrupted afterwards. */}

    </div>
  );
}
