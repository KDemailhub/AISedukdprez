import { describe, expect, it } from 'vitest';
import { textTemplateCss } from '@/lib/textTemplate';

describe('text appearance presets', () => {
  it('overrides legacy font colors and applies accents to rich text blocks', () => {
    const css = textTemplateCss('professional', '[data-topic="topic-1"]');
    expect(css).toContain('[data-topic="topic-1"] font');
    expect(css).toContain('[data-topic="topic-1"] .inkd-callout');
    expect(css).toContain('[data-topic="topic-1"] hr');
    expect(css).toContain('!important');
  });

  it('emits no CSS for the default preset', () => {
    expect(textTemplateCss('default')).toBe('');
    expect(textTemplateCss(null)).toBe('');
  });
});