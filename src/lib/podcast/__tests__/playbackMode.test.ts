import { describe, it, expect } from 'vitest';
import {
  hasScript,
  isRegularEligible,
  isCanvasEligible,
  isPodcastEligible,
  modeSupport,
  resolveMode,
} from '../playbackMode';

const script = '<p>One sentence. Two sentences.</p>';

const topic = (over: Record<string, unknown> = {}) => ({
  id: 't', podcast_script: script, ...over,
}) as any;

describe('hasScript', () => {
  it('is false for empty, whitespace-only and markup-only scripts', () => {
    expect(hasScript(topic({ podcast_script: null }))).toBe(false);
    expect(hasScript(topic({ podcast_script: '   ' }))).toBe(false);
    expect(hasScript(topic({ podcast_script: '<p><br></p>' }))).toBe(false);
  });
  it('is true for real words', () => {
    expect(hasScript(topic())).toBe(true);
  });
});

describe('eligibility', () => {
  it('regular needs the flag AND a script', () => {
    expect(isRegularEligible(topic({ podcast_regular_enabled: true }))).toBe(true);
    expect(isRegularEligible(topic({ podcast_regular_enabled: true, podcast_script: '' }))).toBe(false);
    expect(isRegularEligible(topic({ podcast_regular_enabled: false }))).toBe(false);
  });
  it('honours the legacy podcast_mode flag', () => {
    expect(isRegularEligible(topic({ podcast_mode: true }))).toBe(true);
  });
  it('canvas depends only on its own flag', () => {
    expect(isCanvasEligible(topic({ podcast_canvas_enabled: true, podcast_script: '' }))).toBe(true);
    expect(isCanvasEligible(topic({}))).toBe(false);
  });
  it('a topic is playable when either mode is', () => {
    expect(isPodcastEligible(topic({ podcast_canvas_enabled: true }))).toBe(true);
    expect(isPodcastEligible(topic({ podcast_script: '', podcast_mode: false }))).toBe(false);
  });
});

describe('modeSupport', () => {
  it('classifies all four cases', () => {
    expect(modeSupport(topic({ podcast_regular_enabled: true }))).toBe('regular-only');
    expect(modeSupport(topic({ podcast_canvas_enabled: true, podcast_script: '' }))).toBe('canvas-only');
    expect(modeSupport(topic({ podcast_regular_enabled: true, podcast_canvas_enabled: true }))).toBe('both');
    expect(modeSupport(topic({ podcast_script: '' }))).toBe('none');
  });
});

describe('resolveMode', () => {
  const regularOnly = topic({ podcast_regular_enabled: true });
  const canvasOnly = topic({ podcast_canvas_enabled: true, podcast_script: '' });
  const both = topic({ podcast_regular_enabled: true, podcast_canvas_enabled: true });
  const neither = topic({ podcast_script: '' });

  it('never returns a mode the topic does not support', () => {
    expect(resolveMode(regularOnly, 'canvas')).toBe('regular');
    expect(resolveMode(canvasOnly, 'regular')).toBe('canvas');
  });

  it('honours the preference only when the topic supports both', () => {
    expect(resolveMode(both, 'canvas')).toBe('canvas');
    expect(resolveMode(both, 'regular')).toBe('regular');
  });

  it('falls back to a supported mode with no preference', () => {
    expect(resolveMode(canvasOnly, null)).toBe('canvas');
    expect(resolveMode(regularOnly, null)).toBe('regular');
    expect(resolveMode(both, null)).toBe('regular');
  });

  it('returns null for an unplayable topic so callers must refuse it', () => {
    expect(resolveMode(neither, 'regular')).toBeNull();
    expect(resolveMode(neither, 'canvas')).toBeNull();
    expect(resolveMode(null as any, 'regular')).toBeNull();
  });

  it('a canvas-only topic reached by continuous play resolves to canvas, not regular', () => {
    // The old bug: advancing kept the previous topic's mode and narrated a
    // canvas-only topic in Regular because it still had leftover script text.
    const leftover = topic({ podcast_canvas_enabled: true, podcast_regular_enabled: false });
    expect(resolveMode(leftover, 'regular')).toBe('canvas');
  });
});
