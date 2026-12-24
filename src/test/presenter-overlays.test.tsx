/**
 * Presenter overlay contract.
 *
 * Guards the failure mode that a dimmed screen (spotlight / blackout / whiteout)
 * has no visible way out, AND the worse regression that Escape stops doing its
 * normal job because an overlay wrongly believes it is active.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, act } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import { PresenterOverlays } from '@/components/presenter/PresenterOverlays';

vi.mock('@/hooks/useWatermarkSettings', () => ({
  useWatermarkSettings: () => ({ settings: { spotlight_radius_px: 220, spotlight_dim_opacity: 0.85 } }),
}));

function press(key: string) {
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
}

describe('PresenterOverlays — visible on-state', () => {
  beforeEach(() => render(<PresenterOverlays enabled />));
  afterEach(cleanup);

  it('shows a readable pill for spotlight, blackout and whiteout', () => {
    for (const [key, text] of [['s', /Spotlight on/i], ['b', /blacked out/i], ['w', /whited out/i]] as const) {
      press(key);
      const pill = screen.getByRole('status');
      expect(pill.textContent).toMatch(text);
      // Above every overlay layer (blackout paints at z-[10000]) and never captured.
      expect(pill.className).toContain('z-[10050]');
      expect(pill.getAttribute('data-capture-ignore')).toBe('1');
      // Dark chip + white ring so it reads on black AND on white.
      expect(pill.className).toContain('bg-neutral-900/95');
      expect(pill.className).toContain('ring-white');
      press(key);
    }
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('Escape clears an active overlay', () => {
    press('s');
    expect(screen.getByRole('status')).toBeTruthy();
    press('Escape');
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('PresenterOverlays — Escape must not become a new failure mode', () => {
  afterEach(cleanup);

  it('lets Escape reach the host view when NO overlay is active', () => {
    render(<PresenterOverlays enabled />);
    const host = vi.fn();
    window.addEventListener('keydown', host);
    press('Escape');
    window.removeEventListener('keydown', host);
    expect(host).toHaveBeenCalledTimes(1);
    expect(host.mock.calls[0][0].defaultPrevented).toBe(false);
  });

  it('swallows Escape ONLY while an overlay is active, and restores it after', () => {
    render(<PresenterOverlays enabled />);
    const host = vi.fn();
    window.addEventListener('keydown', host);
    press('s');
    host.mockClear();
    press('Escape'); // clears the spotlight, host must not also act
    expect(host).not.toHaveBeenCalled();
    press('Escape'); // nothing active any more — host gets it back
    expect(host).toHaveBeenCalledTimes(1);
    window.removeEventListener('keydown', host);
  });

  it('passes Escape through when overlays are disabled (drawing / cinematic open)', () => {
    render(<PresenterOverlays enabled={false} />);
    const host = vi.fn();
    window.addEventListener('keydown', host);
    press('Escape');
    window.removeEventListener('keydown', host);
    expect(host).toHaveBeenCalledTimes(1);
  });
});

const read = (p: string) => fs.readFileSync(path.resolve(process.cwd(), p), 'utf8');

describe('Presenter toolbar reflects overlay state', () => {
  const src = read('src/components/PresenterView.tsx');
  for (const key of ['laser', 'spotlight', 'blackout', 'whiteout']) {
    it(`${key} button has a pressed state`, () => {
      expect(src).toContain(`presenter-toggle-${key}`);
      expect(src).toContain(`aria-pressed={overlayState.${key}}`);
      expect(src).toContain(`overlayState.${key} ? 'bg-primary text-primary-foreground ring-2 ring-primary'`);
    });
  }
});

describe('Enlarged media paints above its own dim backdrop', () => {
  // Root cause of the "whole screen goes black" report: an absolutely
  // positioned backdrop paints above a static sibling image.
  it('regular presenter lightboxes stack their media', () => {
    const src = read('src/components/PresenterView.tsx');
    expect(src).toContain('relative z-10 max-w-[92vw] max-h-[86vh] object-contain');
    expect(src).toContain('"relative z-10 max-h-[85vh] overflow-auto scrollbar-thin"');
  });
  it('canvas presenter stacks its zoomed media', () => {
    expect(read('src/components/canvas/CinematicPresenter.tsx'))
      .toContain('relative z-10 flex flex-col items-center justify-center max-w-[85vw]');
  });
});

/**
 * The offline viewer is a second, standalone implementation (a static HTML
 * template — it cannot import the React component). We deliberately chose a
 * contract test over sharing code, so the two cannot drift apart silently.
 */
describe('Offline viewer overlay contract', () => {
  const html = read('public/canvas-viewer-template.html');

  it('has the same single-key toggles', () => {
    expect(html).toMatch(/k === "s".*setSpot\(!spotOn\)/);
    expect(html).toMatch(/k === "b".*setBlank\(blankMode === "black" \? null : "black"\)/);
    expect(html).toMatch(/k === "w".*setBlank\(blankMode === "white" \? null : "white"\)/);
  });

  it('has an indicator above the blackout layer', () => {
    expect(html).toContain('id="overlay-status"');
    expect(html).toContain('data-presenter-overlay-indicator="1"');
    expect(html).toContain('data-capture-ignore="1"');
    const blankZ = Number(/#blank \{[^}]*z-index: (\d+)/.exec(html)![1]);
    const statusZ = Number(/#overlay-status \{[^}]*z-index: (\d+)/.exec(html)![1]);
    expect(statusZ).toBeGreaterThan(blankZ);
    expect(html).toMatch(/Spotlight on — press S or Esc/);
    expect(html).toMatch(/blacked out — press B or Esc/);
    expect(html).toMatch(/whited out — press W or Esc/);
    // Every toggle repaints the pill.
    expect(html).toMatch(/function setSpot\(v\)[^\n]*paintOverlayStatus\(\)/);
    expect(html).toMatch(/function setBlank\(mode\)[^\n]*paintOverlayStatus\(\)/);
  });

  it('clears overlays before the normal Escape behaviour, and only then', () => {
    const esc = html.slice(html.indexOf('if (e.key === "Escape") {\n        if (drawOn)'));
    const block = esc.slice(0, esc.indexOf('}\n      // Block navigation'));
    expect(block).toMatch(/if \(spotOn\) \{ setSpot\(false\); return; \}/);
    expect(block).toMatch(/if \(blankMode\) \{ setBlank\(null\); return; \}/);
    // Nothing active -> falls through to the navigation handlers below.
    expect(block).not.toMatch(/e\.preventDefault\(\);\s*$/);
  });
});
