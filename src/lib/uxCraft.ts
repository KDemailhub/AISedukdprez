/**
 * uxCraft — pure UX, motion, progressive-reveal, preloading, and place-keeping helpers.
 *
 * Kept framework-agnostic so every rule is fast-tested with node:test and
 * reused consistently across Presenter, Media Library, Gallery, and navigation.
 */

export type SlideTransitionStyle = 'none' | 'fade' | 'slide' | 'zoom';

export interface MotionSpec {
  initial: Record<string, number>;
  animate: Record<string, number>;
  exit: Record<string, number>;
}

export const APPLE_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];

/**
 * Computes navigation direction between an old index and a new index.
 * Returns  1 when moving deeper / forward, -1 when moving back, 0 if unchanged.
 */
export function getNavigationDirection(prevIndex: number, nextIndex: number): -1 | 0 | 1 {
  if (prevIndex < 0 || nextIndex < 0 || prevIndex === nextIndex) return 0;
  return nextIndex > prevIndex ? 1 : -1;
}

/**
 * Returns directional Framer Motion variants for Presenter slide transitions.
 * Going forward slides right-to-left (new enters from +x, old exits to -x);
 * going backward reverses it so direction always carries spatial meaning.
 */
export function getSlideMotionVariants(
  transition: SlideTransitionStyle,
  direction: -1 | 0 | 1,
): MotionSpec {
  const dir = direction === 0 ? 1 : direction;
  switch (transition) {
    case 'none':
      return { initial: {}, animate: {}, exit: {} };
    case 'fade':
      return {
        initial: { opacity: 0 },
        animate: { opacity: 1 },
        exit: { opacity: 0 },
      };
    case 'slide':
      return {
        initial: { opacity: 0, x: dir * 56 },
        animate: { opacity: 1, x: 0 },
        exit: { opacity: 0, x: -dir * 56 },
      };
    case 'zoom':
      return {
        initial: { opacity: 0, scale: dir > 0 ? 0.96 : 1.03 },
        animate: { opacity: 1, scale: 1 },
        exit: { opacity: 0, scale: dir > 0 ? 1.03 : 0.96 },
      };
  }
}

export interface BuildStepResult {
  handled: boolean;
  nextStep: number;
  slideAction: 'none' | 'next' | 'prev';
}

/**
 * Pure state machine for Keynote-style progressive "Build in steps" reveal.
 *
 * - Moving forward reveals step currentStep + 1 until all steps are visible,
 *   then signals `slideAction: 'next'` to advance to the next topic.
 * - Moving backward hides down to step 1, then signals `slideAction: 'prev'`.
 */
export function computeBuildStepTransition(params: {
  enabled: boolean;
  totalSteps: number;
  currentStep: number;
  direction: 'next' | 'prev';
}): BuildStepResult {
  const { enabled, totalSteps, currentStep, direction } = params;
  if (!enabled || totalSteps <= 1) {
    return {
      handled: false,
      nextStep: Math.max(1, totalSteps),
      slideAction: direction,
    };
  }

  const clamped = Math.max(1, Math.min(currentStep, totalSteps));

  if (direction === 'next') {
    if (clamped < totalSteps) {
      return { handled: true, nextStep: clamped + 1, slideAction: 'none' };
    }
    return { handled: false, nextStep: totalSteps, slideAction: 'next' };
  }

  // direction === 'prev'
  if (clamped > 1) {
    return { handled: true, nextStep: clamped - 1, slideAction: 'none' };
  }
  return { handled: false, nextStep: 1, slideAction: 'prev' };
}

/**
 * Extracts `<img src="...">` URLs from slide HTML for silent preloading.
 */
export function extractImageUrlsFromHtml(html: string | null | undefined): string[] {
  if (!html) return [];
  const urls: string[] = [];
  const regex = /<img[^>]+src=["']([^"']+)["']/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null) {
    const src = match[1]?.trim();
    if (src && (src.startsWith('http://') || src.startsWith('https://') || src.startsWith('/'))) {
      urls.push(src);
    }
  }
  return urls;
}

export interface PreloadTopicLike {
  id: string;
  content?: string | null;
  background_image?: string | null;
}

export interface PreloadMediaLike {
  type?: string | null;
  url?: string | null;
  poster_url?: string | null;
}

/**
 * Collects unique image URLs from the next and previous slides (prioritizing
 * next slide first) so live presentations advance with zero image pop-in.
 */
export function getAdjacentSlideImageUrls(
  topics: PreloadTopicLike[],
  currentTopicId: string | null | undefined,
  getTopicMedia: (topicId: string) => PreloadMediaLike[],
  maxUrls = 10,
): string[] {
  if (!currentTopicId || topics.length === 0) return [];
  const idx = topics.findIndex((t) => t.id === currentTopicId);
  if (idx < 0) return [];

  const neighborIndices = [idx + 1, idx - 1].filter((i) => i >= 0 && i < topics.length);
  const seen = new Set<string>();
  const out: string[] = [];

  const pushUrl = (raw?: string | null) => {
    const url = raw?.trim();
    if (!url || seen.has(url) || out.length >= maxUrls) return;
    if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('/')) {
      seen.add(url);
      out.push(url);
    }
  };

  for (const nIdx of neighborIndices) {
    const t = topics[nIdx];
    pushUrl(t.background_image);
    for (const u of extractImageUrlsFromHtml(t.content)) {
      pushUrl(u);
    }
    for (const m of getTopicMedia(t.id)) {
      if (m.type === 'image') pushUrl(m.url);
      else if (m.type === 'model') pushUrl(m.poster_url);
    }
  }

  return out;
}

/**
 * Lightweight session place-keeper so switching modules and returning
 * restores scroll position, filters, search text, and active tabs.
 */
const memoryPlaceStore = new Map<string, string>();
const PLACE_PREFIX = 'inkd_view_place:';

export function saveViewPlace<T>(viewKey: string, state: T): void {
  const serialized = JSON.stringify(state);
  memoryPlaceStore.set(viewKey, serialized);
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(`${PLACE_PREFIX}${viewKey}`, serialized);
    }
  } catch {
    /* ignore storage quota / private mode */
  }
}

export function restoreViewPlace<T>(viewKey: string, fallback: T): T {
  try {
    let raw: string | null = null;
    if (typeof window !== 'undefined' && window.sessionStorage) {
      raw = window.sessionStorage.getItem(`${PLACE_PREFIX}${viewKey}`);
    }
    if (!raw) {
      raw = memoryPlaceStore.get(viewKey) ?? null;
    }
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { ...fallback, ...parsed };
    }
    return parsed as T;
  } catch {
    return fallback;
  }
}
