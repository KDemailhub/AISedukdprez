/**
 * One definition of "the user is typing", shared by EVERY keyboard shortcut
 * host in the app (presenter overlays, drawing tools and their save dialog,
 * cinematic presenter, canvas editor, stage placement, media library viewer,
 * gallery, album slideshow, presenter view).
 *
 * Single-letter shortcuts (f, s, b, w, d, o, ., 0, +, -) and editing combos
 * (Ctrl/Cmd+Z / +Y) must never fire while a text field or rich-text editor has
 * focus. Every handler routes through `shouldIgnoreShortcut` so this rule has
 * exactly one implementation — the same de-duplication that stopped the
 * capture-target defect from regressing.
 */
const TYPING_SELECTOR =
  'input, textarea, select, [contenteditable=""], [contenteditable="true"], [data-shortcuts="off"]';

export function isTypingTarget(el: Element | null | undefined): boolean {
  const node = (el ?? null) as HTMLElement | null;
  if (!node) return false;
  const tag = node.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (node.isContentEditable) return true;
  // Also true for anything nested inside a typing surface (e.g. a span inside
  // a contenteditable, or a control marked data-shortcuts="off").
  return typeof node.closest === 'function' && !!node.closest(TYPING_SELECTOR);
}

/** True when the focused element is a typing surface. */
export function isTypingNow(doc: Document = document): boolean {
  return isTypingTarget(doc.activeElement);
}

/**
 * The guard every global key handler must use.
 *
 * Checks BOTH the event target (the element the key was actually delivered to,
 * which is what matters for events dispatched inside a portal or a dialog) and
 * the document's focused element (which catches synthetic/window-level events).
 */
export function shouldIgnoreShortcut(
  e: { target?: EventTarget | null },
  doc: Document = document,
): boolean {
  const target = (e?.target ?? null) as Element | null;
  return isTypingTarget(target) || isTypingNow(doc);
}
