import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Auto-hiding presentation chrome (transport bars, toolbars, carousels).
 *
 * The chrome reveals on any pointer / touch / key activity and slides away
 * again after `idleMs` of inactivity so the stage keeps the full viewport.
 * Users can pin it open (persisted per `storageKey`) when they want the
 * controls permanently visible — nothing is ever removed from the DOM, so
 * every control keeps working and stays keyboard reachable.
 */
export function useAutoHideChrome(options?: {
  idleMs?: number;
  enabled?: boolean;
  storageKey?: string;
}) {
  const { idleMs = 2600, enabled = true, storageKey } = options ?? {};

  const [pinned, setPinned] = useState<boolean>(() => {
    if (!storageKey || typeof window === 'undefined') return false;
    try { return localStorage.getItem(storageKey) === '1'; } catch { return false; }
  });
  const [visible, setVisible] = useState(true);
  const timer = useRef<number | null>(null);
  const hovering = useRef(false);

  const clear = () => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  };

  const schedule = useCallback(() => {
    clear();
    if (!enabled || pinned || hovering.current) return;
    timer.current = window.setTimeout(() => setVisible(false), idleMs);
  }, [enabled, pinned, idleMs]);

  const reveal = useCallback(() => {
    setVisible(true);
    schedule();
  }, [schedule]);

  const togglePinned = useCallback(() => {
    setPinned((p) => {
      const next = !p;
      if (storageKey) { try { localStorage.setItem(storageKey, next ? '1' : '0'); } catch { /* ignore */ } }
      if (next) setVisible(true);
      return next;
    });
  }, [storageKey]);

  // Keep chrome open while the pointer rests on it.
  const hoverProps = {
    onMouseEnter: () => { hovering.current = true; clear(); setVisible(true); },
    onMouseLeave: () => { hovering.current = false; schedule(); },
  };

  /**
   * A hidden or sliding bar must not accept taps.
   *
   * While the bar is translated off-screen its buttons still occupy hit boxes
   * that no longer match what the viewer sees — after a phone rotation that
   * made taps land on the wrong control or do nothing at all. `interactive`
   * is false until the slide-in transition has finished, so the first tap
   * only reveals the chrome and the next one presses what is actually drawn.
   */
  const [settled, setSettled] = useState(true);
  const shown = visible || pinned;
  useEffect(() => {
    setSettled(false);
    const t = window.setTimeout(() => setSettled(true), 320);
    return () => window.clearTimeout(t);
  }, [shown]);

  // A rotation re-lays-out the whole player. Reveal the controls immediately
  // so the viewer is never tapping at a bar that is mid-flight.
  useEffect(() => {
    const onRotate = () => reveal();
    window.addEventListener('orientationchange', onRotate);
    window.visualViewport?.addEventListener('resize', onRotate);
    return () => {
      window.removeEventListener('orientationchange', onRotate);
      window.visualViewport?.removeEventListener('resize', onRotate);
    };
  }, [reveal]);

  useEffect(() => {
    if (!enabled) { setVisible(true); clear(); return; }
    if (pinned) { setVisible(true); clear(); return; }

    const onActivity = () => reveal();
    window.addEventListener('pointermove', onActivity, { passive: true });
    window.addEventListener('pointerdown', onActivity, { passive: true });
    window.addEventListener('touchstart', onActivity, { passive: true });
    window.addEventListener('keydown', onActivity);
    window.addEventListener('wheel', onActivity, { passive: true });
    schedule();
    return () => {
      window.removeEventListener('pointermove', onActivity);
      window.removeEventListener('pointerdown', onActivity);
      window.removeEventListener('touchstart', onActivity);
      window.removeEventListener('keydown', onActivity);
      window.removeEventListener('wheel', onActivity);
      clear();
    };
  }, [enabled, pinned, reveal, schedule]);

  return { visible: shown, interactive: shown && settled, pinned, togglePinned, reveal, hoverProps };
}
