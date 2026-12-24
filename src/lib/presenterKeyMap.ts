// Central key map for Presenter mode. Kept in one file so remote-clicker
// dongles can be re-tuned without touching PresenterView logic.
// Most clickers emit ArrowLeft/ArrowRight, PageUp/PageDown, F5, "." (blank),
// Escape, and sometimes "b" (blank). We normalize them to logical actions.

export type PresenterAction =
  | 'prev-topic'      // ↑ / PageUp
  | 'next-topic'      // ↓ / (advance chain terminates here)
  | 'expand-prev-media' // ← in expanded view
  | 'expand-next-media' // → in expanded view
  | 'expand-first-media' // ← from card view (opens expanded)
  | 'advance-chain'   // Space / PageDown — expand → next media → next topic
  | 'exit-expanded'   // Escape
  | 'first-topic'     // Home
  | 'last-topic'      // End
  | 'blank-screen'    // "." / "b"
  | 'zoom-in'         // + / =
  | 'zoom-out'        // - / _
  | 'zoom-reset'      // 0
  | 'toggle-draw'     // D / Shift+D
  | 'toggle-laser'    // L / Shift+L
  | 'show-tools';     // Shift (held)

export interface KeyContext {
  expandedOpen: boolean;
  shiftHeld: boolean;
}

/** Return the logical action for a browser KeyboardEvent, or null to ignore. */
export function mapKey(e: KeyboardEvent, ctx: KeyContext): PresenterAction | null {
  const k = e.key;
  const code = e.code;

  // Shift combos first (drawing / laser toggles)
  // D / Shift+D both toggle the same drawing overlay (dock included) — one
  // predictable shortcut instead of two half-features.
  if (k === 'D' || k === 'd') return 'toggle-draw';
  if (k === 'L' || k === 'l') return 'toggle-laser';

  // Zoom controls (only meaningful in expanded view but harmless otherwise)
  if (k === '+' || k === '=' ) return 'zoom-in';
  if (k === '-' || k === '_') return 'zoom-out';
  if (k === '0') return 'zoom-reset';

  // Global navigation
  if (k === 'Escape') return 'exit-expanded';
  if (k === 'Home') return 'first-topic';
  if (k === 'End') return 'last-topic';
  if (k === '.' || k === 'b' || k === 'B') return 'blank-screen';

  // Clicker + arrow-key mapping
  if (k === 'ArrowUp' || k === 'PageUp') return 'prev-topic';
  if (k === 'ArrowDown') return 'next-topic';
  if (k === ' ' || code === 'Space' || k === 'PageDown') return 'advance-chain';

  if (k === 'ArrowLeft') return ctx.expandedOpen ? 'expand-prev-media' : 'expand-first-media';
  if (k === 'ArrowRight') return ctx.expandedOpen ? 'expand-next-media' : 'expand-first-media';

  return null;
}

/** Human-readable label for the on-screen help overlay. */
export const KEY_HELP: Array<[string, string]> = [
  ['↑ / ↓', 'Previous / next topic'],
  ['← / →', 'Cycle media in expanded view'],
  ['Space / PageDown', 'Advance: expand → next media → next topic'],
  ['Esc', 'Close expanded media'],
  ['Home / End', 'Jump to first / last topic'],
  ['+ / − / 0', 'Zoom expanded media in / out / reset'],
  ['. or B', 'Blank screen'],
  ['D', 'Toggle drawing tools'],
  ['L', 'Toggle laser pointer'],
];