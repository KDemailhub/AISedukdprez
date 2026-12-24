/**
 * Shared text style presets ("Appearance → Style preset").
 *
 * The chosen preset id is persisted on `topics.text_template` so the same
 * palette renders in the editor, Presenter, Cinematic, Podcast canvas and the
 * offline export bundle — one source of truth for all presentation surfaces.
 */

export interface TextTemplateStyles {
  headingColor?: string;
  textColor?: string;
  accentColor?: string;
  bgColor?: string;
}

export interface TextTemplateDef {
  id: string;
  name: string;
  description: string;
  preview: string;
  styles: TextTemplateStyles;
}

export const TEXT_TEMPLATES: TextTemplateDef[] = [
  { id: 'default', name: 'Default', description: 'Clean, minimal styling', preview: 'Aa', styles: {} },
  {
    id: 'professional',
    name: 'Professional',
    description: 'Corporate blue tones',
    preview: 'Aa',
    styles: { headingColor: '#1e40af', textColor: '#1f2937', accentColor: '#3b82f6' },
  },
  {
    id: 'warm',
    name: 'Warm & Inviting',
    description: 'Earthy, warm colors',
    preview: 'Aa',
    styles: { headingColor: '#92400e', textColor: '#451a03', accentColor: '#f59e0b' },
  },
  {
    id: 'modern',
    name: 'Modern Dark',
    description: 'Dark with vibrant accents',
    preview: 'Aa',
    styles: { headingColor: '#a855f7', textColor: '#e5e5e5', accentColor: '#ec4899' },
  },
  {
    id: 'nature',
    name: 'Nature',
    description: 'Fresh green tones',
    preview: 'Aa',
    styles: { headingColor: '#166534', textColor: '#14532d', accentColor: '#22c55e' },
  },
  {
    id: 'elegant',
    name: 'Elegant',
    description: 'Sophisticated dark purple',
    preview: 'Aa',
    styles: { headingColor: '#6b21a8', textColor: '#3b0764', accentColor: '#c084fc' },
  },
];

export function getTextTemplate(id?: string | null): TextTemplateDef | null {
  if (!id || id === 'default') return null;
  return TEXT_TEMPLATES.find((t) => t.id === id) ?? null;
}

/**
 * Build the CSS for a preset, scoped to `scope` (a CSS selector).
 * Returns an empty string for "no preset", so callers can render nothing.
 */
export function textTemplateCss(id: string | null | undefined, scope = '.inkd-text-template'): string {
  const tpl = getTextTemplate(id);
  if (!tpl) return '';
  const { headingColor, textColor, accentColor } = tpl.styles;
  let css = '';
  if (headingColor) {
    css += `${scope} h1, ${scope} h2, ${scope} h3, ${scope} h4, ${scope} h5, ${scope} h6 { color: ${headingColor} !important; } `;
  }
  if (textColor) {
    css += `${scope} p, ${scope} li, ${scope} span, ${scope} font, ${scope} div[contenteditable], ${scope} .inkd-stage-text { color: ${textColor} !important; } `;
  }
  if (accentColor) {
    css += `${scope} strong, ${scope} b, ${scope} blockquote, ${scope} .inkd-callout { color: ${accentColor} !important; border-color: ${accentColor} !important; } ${scope} hr { border-color: ${accentColor} !important; } `;
  }
  return css;
}
