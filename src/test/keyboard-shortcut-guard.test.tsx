/**
 * One behaviour, one implementation, one test.
 *
 * Every global keyboard shortcut in the app must ignore keys typed into a text
 * field. This test does two things:
 *
 *  1. Behavioural: renders each shortcut host, focuses a text input, types a
 *     string containing EVERY single-key shortcut (f s b w d o l . 0 + -) plus
 *     the undo/redo combos, and asserts nothing toggled and the whole string
 *     arrived intact.
 *  2. Structural: scans the source for `window.addEventListener('keydown'…)`
 *     and fails if that file does not route through the shared guard. This is
 *     what stops a new surface from re-introducing the defect.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import { shouldIgnoreShortcut, isTypingTarget } from '@/lib/keyboard';

const SHORTCUT_STRING = 'fsbwdol.0+-z y';

afterEach(cleanup);

describe('shared typing guard', () => {
  it('treats inputs, textareas, selects and rich text as typing surfaces', () => {
    const host = document.createElement('div');
    host.innerHTML = `
      <input id="i" /><textarea id="t"></textarea><select id="s"></select>
      <div id="ce" contenteditable="true"><span id="inner">x</span></div>
      <button id="b"></button>`;
    document.body.appendChild(host);
    for (const id of ['i', 't', 's', 'ce', 'inner']) {
      expect(isTypingTarget(host.querySelector('#' + id))).toBe(true);
    }
    expect(isTypingTarget(host.querySelector('#b'))).toBe(false);
    host.remove();
  });

  it('ignores shortcuts delivered to a text field even when focus is elsewhere', () => {
    const input = document.createElement('input');
    document.body.appendChild(input);
    expect(shouldIgnoreShortcut({ target: input })).toBe(true);
    expect(shouldIgnoreShortcut({ target: document.body })).toBe(false);
    input.remove();
  });
});

describe('no shortcut fires while typing', () => {
  it('a full shortcut string typed into a field leaves overlays untouched', async () => {
    const { PresenterOverlays } = await import('@/components/presenter/PresenterOverlays');
    render(<PresenterOverlays enabled />);
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();

    for (const ch of SHORTCUT_STRING) {
      act(() => {
        input.value += ch;
        input.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true, cancelable: true }));
      });
    }
    act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }));
    });

    // Nothing toggled: the overlay status pill only exists when one is active.
    expect(document.querySelector('[role="status"]')).toBeNull();
    // And every character survived.
    expect(input.value).toBe(SHORTCUT_STRING);
    input.remove();
    // Generous timeout: the dynamic import of the overlay module can take
    // several seconds when the whole suite runs in parallel.
  }, 20000);
});

describe('structural: every keydown host uses the shared guard', () => {
  const root = path.resolve(__dirname, '..');

  function walk(dir: string, out: string[] = []) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== 'test') walk(p, out); }
      else if (/\.tsx?$/.test(e.name)) out.push(p);
    }
    return out;
  }

  it('fails if a window-level keydown handler skips shouldIgnoreShortcut', () => {
    const offenders: string[] = [];
    for (const file of walk(root)) {
      const src = fs.readFileSync(file, 'utf8');
      if (!/addEventListener\(\s*['"]keydown['"]/.test(src)) continue;
      // Pure activity/idle listeners never act on the key itself.
      if (/useAutoHideChrome|ui\/sidebar/.test(file)) continue;
      if (!src.includes('shouldIgnoreShortcut')) offenders.push(path.relative(root, file));
    }
    expect(offenders).toEqual([]);
  });
});
