import DOMPurify from 'dompurify';

/**
 * Sanitizes HTML content to prevent XSS attacks.
 * Uses DOMPurify with a whitelist of safe tags and attributes.
 */
/**
 * Classes the rich-text editor adds for its own affordances. They were
 * sometimes saved into the stored HTML (e.g. an image left selected when the
 * topic was saved), which drew the editor's teal selection outline around
 * pictures during presentation and audio-lesson playback. They are stripped at
 * render time so stored content stays untouched.
 */
const EDITOR_ONLY_CLASSES = /\bis-selected\b|\bis-editing\b/g;

export function sanitizeHtml(html: string): string {
  if (!html) return '';

  const clean = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [
      'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
      'strong', 'em', 'u', 's', 'b', 'i',
      'ul', 'ol', 'li',
      'blockquote', 'pre', 'code',
      'a', 'br', 'span', 'div', 'font',
      'table', 'thead', 'tbody', 'tr', 'th', 'td',
      'img', 'hr'
    ],
    ALLOWED_ATTR: [
      'href', 'target', 'rel', 'class', 'style',
      'src', 'alt', 'width', 'height',
      'colspan', 'rowspan',
      'color', 'size', 'face'  // Font tag attributes
    ],
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'button'],
    FORBID_ATTR: ['onerror', 'onclick', 'onload', 'onmouseover', 'onfocus', 'onblur'],
    ALLOW_DATA_ATTR: false,
  });

  return clean.replace(/class="([^"]*)"/g, (match, value: string) => {
    const next = value.replace(EDITOR_ONLY_CLASSES, '').replace(/\s+/g, ' ').trim();
    return next ? `class="${next}"` : '';
  });
}
