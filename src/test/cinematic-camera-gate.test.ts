import { describe, it, expect } from 'vitest';
import { isCameraPending } from '@/components/canvas/CinematicPresenter';

describe('cinematic world visibility gate', () => {
  const step = (topicId: string) => ({ kind: 'topic', topicId });

  it('never hides a hand-driven deck (Presenter Cinematic)', () => {
    expect(isCameraPending(null, step('a'))).toBe(false);
    expect(isCameraPending(undefined, { kind: 'overview' })).toBe(false);
    expect(isCameraPending(null, null)).toBe(false);
  });

  it('hides only while a driven topic has not been reached (Podcast Canvas)', () => {
    expect(isCameraPending('a', step('b'))).toBe(true);
    expect(isCameraPending('a', { kind: 'overview' })).toBe(true);
    expect(isCameraPending('a', step('a'))).toBe(false);
  });
});
