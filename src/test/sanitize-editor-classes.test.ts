import { describe, expect, it } from 'vitest';
import { sanitizeHtml } from '@/lib/sanitizeHtml';

/**
 * Some stored topics kept the editor's `is-selected` marker on a picture, which
 * painted a teal outline around it during presentation and audio-lesson
 * playback. Rendering must drop editor-only markers without touching the rest.
 */
describe('editor-only classes never reach playback', () => {
  it('strips is-selected but keeps real classes', () => {
    const out = sanitizeHtml('<span class="img-resize-wrap is-selected"><img src="https://x/y.png" /></span>');
    expect(out).not.toContain('is-selected');
    expect(out).toContain('img-resize-wrap');
    expect(out).toContain('<img');
  });

  it('removes the class attribute when nothing else is left', () => {
    expect(sanitizeHtml('<p class="is-selected">Hi</p>')).not.toContain('class=');
  });

  it('leaves stage markup untouched', () => {
    const html = '<div class="inkd-stage"><div class="inkd-stage-item" style="left:6%">a</div></div>';
    expect(sanitizeHtml(html)).toContain('inkd-stage-item');
  });
});
