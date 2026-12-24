import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { PresenterMagnifier } from './PresenterMagnifier';
import { AnimatePresence, motion } from 'framer-motion';
import { useWatermarkSettings } from '@/hooks/useWatermarkSettings';
import { shouldIgnoreShortcut } from '@/lib/keyboard';


/**
 * Keynote-style presenter overlays:
 *   L         → laser pointer dot follows cursor
 *   S         → spotlight dims everything except a halo around cursor
 *   B         → toggle blackout
 *   W         → toggle whiteout
 * Also auto-hides the OS cursor after 2s of stillness.
 *
 * Rendered as a top-level overlay; only active when `enabled` (i.e. not in
 * an input, not when cinematic/drawing/menus are open).
 */
export function PresenterOverlays({ enabled }: { enabled: boolean }) {
  const { settings } = useWatermarkSettings();
  const spotRadius = settings?.spotlight_radius_px ?? 220;
  const spotDim = Math.max(0.5, Math.min(0.98, settings?.spotlight_dim_opacity ?? 0.85));
  const [magnifier, setMagnifier] = useState(false);
  const [laser, setLaser] = useState(false);
  const [spotlight, setSpotlight] = useState(false);
  const [blackout, setBlackout] = useState(false);
  const [whiteout, setWhiteout] = useState(false);
  const [pos, setPos] = useState({
    x: typeof window !== 'undefined' ? window.innerWidth / 2 : 0,
    y: typeof window !== 'undefined' ? window.innerHeight / 2 : 0,
  });
  const [cursorHidden, setCursorHidden] = useState(false);
  const idleTimer = useRef<number | null>(null);
  const toggledKeyRef = useRef<string | null>(null);
  const anyActive = laser || spotlight || blackout || whiteout || magnifier;
  const anyActiveRef = useRef(anyActive);
  anyActiveRef.current = anyActive;

  // Broadcast so toolbars can render a pressed/active state for their buttons.
  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent('presenter-overlay-state', {
        detail: { laser, spotlight, blackout, whiteout, magnifier },
      }),
    );
  }, [laser, spotlight, blackout, whiteout, magnifier]);

  useEffect(() => {
    if (!enabled) {
      setLaser(false); setSpotlight(false); setBlackout(false); setWhiteout(false); setMagnifier(false);
      return;
    }
    // One shared definition of "typing" (see src/lib/keyboard.ts) so search
    // fields behave the same in the presenter and in the Media Library.
    // Buttons hold focus after a click; that is deliberately NOT typing.


    const onDown = (e: KeyboardEvent) => {
      if (shouldIgnoreShortcut(e) || e.repeat) return;
      const k = e.key.toLowerCase();
      // Avoid clashing with system/browser combos.
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // Accept both plain and Shift variants so clicker + keyboard both work.
      if (k === 'l' || k === 's' || k === 'b' || k === 'w') toggledKeyRef.current = k;
      if (k === 'm') { setMagnifier(v => !v); setSpotlight(false); setBlackout(false); setWhiteout(false); e.preventDefault(); e.stopPropagation(); }
      else if (k === 'l') { setLaser(v => !v); e.preventDefault(); e.stopPropagation(); }
      else if (k === 's') { setSpotlight(v => !v); setBlackout(false); setWhiteout(false); setMagnifier(false); e.preventDefault(); e.stopPropagation(); }
      else if (k === 'b') { setBlackout(v => !v); setWhiteout(false); setMagnifier(false); e.preventDefault(); e.stopPropagation(); }
      else if (k === 'w') { setWhiteout(v => !v); setBlackout(false); setMagnifier(false); e.preventDefault(); e.stopPropagation(); }
      else if (k === 'escape') {
        // Escape only intercepts when an overlay is actually on. With nothing
        // active it must fall through untouched so the host view can still
        // close an enlargement / exit the presenter.
        if (anyActiveRef.current) {
          setBlackout(false); setWhiteout(false); setLaser(false); setSpotlight(false); setMagnifier(false);
          e.preventDefault(); e.stopPropagation();
          if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
        }
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (toggledKeyRef.current === e.key.toLowerCase()) toggledKeyRef.current = null;
    };
    const onMove = (e: PointerEvent) => {
      setPos({ x: e.clientX, y: e.clientY });
      setCursorHidden(false);
      if (idleTimer.current) window.clearTimeout(idleTimer.current);
      idleTimer.current = window.setTimeout(() => setCursorHidden(true), 2000);
    };
    const onTouchMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (anyActiveRef.current && !(e.target as Element)?.closest('button,input,textarea')) e.preventDefault();
      if (t) setPos({ x: t.clientX, y: t.clientY });
    };
    // Toolbar / external triggers can dispatch these events to toggle overlays.
    const onToggleMagnifier = () => { setMagnifier(v => !v); setSpotlight(false); setBlackout(false); setWhiteout(false); };
    const onToggleLaser = () => setLaser(v => !v);
    const onToggleSpotlight = () => { setSpotlight(v => !v); setBlackout(false); setWhiteout(false); setMagnifier(false); };
    const onToggleBlackout = () => { setBlackout(v => !v); setWhiteout(false); setMagnifier(false); };
    const onToggleWhiteout = () => { setWhiteout(v => !v); setBlackout(false); setMagnifier(false); };
    window.addEventListener('keydown', onDown, true);
    window.addEventListener('keyup', onUp, true);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerdown', onMove);
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('presenter-toggle-magnifier', onToggleMagnifier);
    window.addEventListener('presenter-toggle-laser', onToggleLaser as EventListener);
    window.addEventListener('presenter-toggle-spotlight', onToggleSpotlight as EventListener);
    window.addEventListener('presenter-toggle-blackout', onToggleBlackout as EventListener);
    window.addEventListener('presenter-toggle-whiteout', onToggleWhiteout as EventListener);
    return () => {
      window.removeEventListener('keydown', onDown, true);
      window.removeEventListener('keyup', onUp, true);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onMove);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('presenter-toggle-magnifier', onToggleMagnifier);
      window.removeEventListener('presenter-toggle-laser', onToggleLaser as EventListener);
      window.removeEventListener('presenter-toggle-spotlight', onToggleSpotlight as EventListener);
      window.removeEventListener('presenter-toggle-blackout', onToggleBlackout as EventListener);
      window.removeEventListener('presenter-toggle-whiteout', onToggleWhiteout as EventListener);
      if (idleTimer.current) window.clearTimeout(idleTimer.current);
    };
  }, [enabled]);

  useEffect(() => {
    document.body.style.cursor = enabled && (cursorHidden || laser) ? 'none' : '';
    return () => { document.body.style.cursor = ''; };
  }, [cursorHidden, enabled, laser]);

  if (!enabled) return null;

  return createPortal(
    <div data-capture-ignore="1" data-presenter-tools="1">
      {magnifier && <PresenterMagnifier pos={pos} />}
      {laser && <style>{`body, body * { cursor: none !important; }`}</style>}
      {(magnifier || spotlight || laser) && <div data-capture-ignore="1" aria-label="Move presentation tool" className="fixed inset-0 z-[9997]" onClick={e => { e.preventDefault(); e.stopPropagation(); }} style={{ touchAction: 'none' }} />}
      {/* Spotlight: radial mask, dims everything except a halo */}
      <AnimatePresence>
        {spotlight && (
          <motion.div
            key="spot"
            data-presenter-spotlight="1"
            className="fixed inset-0 z-[9998] pointer-events-none"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            style={{
              background: `radial-gradient(circle ${spotRadius}px at ${pos.x}px ${pos.y}px, rgba(0,0,0,0) 0%, rgba(0,0,0,${spotDim * 0.12}) 36%, rgba(0,0,0,${spotDim}) 78%, rgba(0,0,0,${Math.min(0.99, spotDim + 0.06)}) 100%)`,
              boxShadow: 'inset 0 0 180px rgba(0,0,0,0.35)',
            }}
          />
        )}
      </AnimatePresence>

      {/* Laser pointer */}
      <AnimatePresence>
        {laser && (
          <motion.div
            key="laser"
            className="fixed z-[10045] pointer-events-none rounded-full"
            initial={{ scale: 0.4, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.4, opacity: 0 }}
            transition={{ duration: 0.12 }}
            style={{
              left: pos.x - 10,
              top: pos.y - 10,
              width: 20,
              height: 20,
              background: 'radial-gradient(circle, #ff2b3d 0%, #ff2b3d 30%, rgba(255,43,61,0.5) 60%, transparent 80%)',
              boxShadow: '0 0 24px 6px rgba(255,43,61,0.75), 0 0 60px 12px rgba(255,43,61,0.35)',
            }}
          />
        )}
      </AnimatePresence>

      {/* Always-on status pill: the only reliable way out of a dimmed room.
          Sits above every overlay layer (blackout is z-[10000]) and is never
          captured into a drawing export. Dark chip + white ring stays legible
          on black, white and the spotlight gradient alike. */}
      {anyActive && (
        <div
          data-capture-ignore="1"
          data-presenter-overlay-indicator="1"
          role="status"
          aria-live="polite"
          className="fixed left-1/2 top-4 z-[10050] -translate-x-1/2 pointer-events-auto rounded-full bg-neutral-900/95 px-4 py-2 text-sm font-medium text-white ring-2 ring-white shadow-[0_0_0_1px_rgba(0,0,0,0.9),0_8px_24px_rgba(0,0,0,0.5)]"
        >
          {blackout ? 'Screen blacked out' : whiteout ? 'Screen whited out' : magnifier ? 'Magnifier on · 2×' : spotlight ? 'Spotlight on' : 'Laser on'}
          <span className="ml-2 opacity-80">
            press {blackout ? 'B' : whiteout ? 'W' : magnifier ? 'M' : spotlight ? 'S' : 'L'} or Esc to exit
          </span>
          <button aria-label="Turn off presentation tools" className="ml-2 min-h-[44px] px-3 rounded-full bg-white/15" onClick={() => { setBlackout(false); setWhiteout(false); setLaser(false); setSpotlight(false); setMagnifier(false); }}>Turn off</button>
        </div>
      )}

      {/* Blackout / whiteout */}
      <AnimatePresence>
        {(blackout || whiteout) && (
          <motion.div
            key="bw"
            className="fixed inset-0 z-[10000]"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            style={{ background: whiteout ? '#ffffff' : '#000000' }}
            onClick={() => { setBlackout(false); setWhiteout(false); }}
          />
        )}
      </AnimatePresence>
    </div>, document.fullscreenElement || document.body
  );
}