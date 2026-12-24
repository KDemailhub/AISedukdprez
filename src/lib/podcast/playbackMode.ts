/**
 * The ONE place that decides how a podcast topic plays.
 *
 * Before this existed, eligibility (`podcast_regular_enabled` /
 * `podcast_canvas_enabled`) was consulted only when a listener clicked a topic
 * in the list. Every other way of reaching a topic — auto-advance, skipping a
 * blank topic, pressing play after a stop, jumping on the progress bar,
 * switching language — carried the previous topic's mode over, and the
 * narration engine itself only asked "is there any script text?". A Canvas-only
 * topic with leftover script therefore played as a Regular podcast.
 *
 * Nothing may change the playing topic without running `resolveMode` on it.
 */

export type PodcastMode = 'regular' | 'canvas';

export interface PodcastTopicFlags {
  podcast_mode?: boolean | null;
  podcast_regular_enabled?: boolean | null;
  podcast_canvas_enabled?: boolean | null;
  podcast_script?: string | null;
  status?: string | null;
}

/** Narration text with the markup stripped — whitespace-only does not count. */
export function hasScript(topic: PodcastTopicFlags | null | undefined): boolean {
  const raw = topic?.podcast_script;
  if (typeof raw !== 'string') return false;
  return raw.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim().length > 0;
}

/**
 * Regular needs BOTH the switch and real narration text. Older rows predate the
 * split switches, so `podcast_mode` is the fallback for the Regular flag only.
 */
export function isRegularEligible(topic: PodcastTopicFlags | null | undefined): boolean {
  if (!topic) return false;
  const flag =
    typeof topic.podcast_regular_enabled === 'boolean'
      ? topic.podcast_regular_enabled
      : !!topic.podcast_mode;
  return flag && hasScript(topic);
}

/** Canvas is a slide experience — it does not require a script. */
export function isCanvasEligible(topic: PodcastTopicFlags | null | undefined): boolean {
  return !!topic?.podcast_canvas_enabled;
}

/** Can this topic be heard/seen in the podcast at all? */
export function isPodcastEligible(topic: PodcastTopicFlags | null | undefined): boolean {
  return isRegularEligible(topic) || isCanvasEligible(topic);
}

export type ModeSupport = 'regular-only' | 'canvas-only' | 'both' | 'none';

export function modeSupport(topic: PodcastTopicFlags | null | undefined): ModeSupport {
  const r = isRegularEligible(topic);
  const c = isCanvasEligible(topic);
  if (r && c) return 'both';
  if (r) return 'regular-only';
  if (c) return 'canvas-only';
  return 'none';
}

/**
 * The mode a topic will actually play in.
 *
 * A preference is honoured only when the topic really supports it; a topic that
 * supports one mode always plays in that mode, whatever was chosen elsewhere.
 * Returns null when the topic cannot be played at all, so callers must handle
 * that case explicitly instead of silently defaulting to Regular.
 */
export function resolveMode(
  topic: PodcastTopicFlags | null | undefined,
  preferred?: PodcastMode,
): PodcastMode | null {
  const support = modeSupport(topic);
  if (support === 'none') return null;
  if (support === 'regular-only') return 'regular';
  if (support === 'canvas-only') return 'canvas';
  return preferred === 'canvas' ? 'canvas' : 'regular';
}
