/**
 * StageGuides — non-interactive overlay drawn over the topic content editor
 * showing exactly what will be visible on the first presenter screen and what
 * will overflow (and therefore scroll) in Presenter / Podcast.
 *
 * The guides are measured against the WRITING SURFACE (the contenteditable
 * area), never the card padding or the formatting toolbar, so "Screen 1" is
 * literally screen 1. The screen height comes from the currently previewed
 * device's aspect ratio, so switching Laptop -> Phone honestly re-answers
 * "will this scroll?".
 *
 * Purely presentational: pointer events are disabled so typing, selection and
 * image resizing inside the editor are untouched.
 */
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

interface Props {
  /** Card element containing the editor; the surface is found inside it. */
  targetRef: React.RefObject<HTMLElement>;
  className?: string;
  /** Notified when the number of presenter screens the content spans changes. */
  onScreenCountChange?: (screens: number) => void;
  /** Notified with the measured writing surface size (unscaled CSS px). */
  onMeasure?: (size: { width: number; height: number }) => void;
  /** Master toggle. */
  enabled?: boolean;
  /** Aspect ratio (width / height) of the previewed device screen. */
  ratio?: number;
  /** Device name shown in the labels, e.g. "Phone". */
  deviceLabel?: string;
}

export function StageGuides({
  targetRef,
  className,
  onScreenCountChange,
  onMeasure,
  enabled = true,
  ratio = 16 / 9,
  deviceLabel = 'Laptop',
}: Props) {
  const [box, setBox] = useState({ top: 0, left: 0, width: 0, height: 0 });
  const lastScreens = useRef(0);
  const lastSize = useRef({ width: 0, height: 0 });

  useEffect(() => {
    const el = targetRef.current;
    if (!el) return;
    const measure = () => {
      const surface = (el.querySelector('[data-inkd-surface]') as HTMLElement | null) ?? el;
      const sRect = surface.getBoundingClientRect();
      const tRect = el.getBoundingClientRect();
      // Rects are affected by any CSS transform on the card; normalise back to
      // the card's own coordinate space using its layout width.
      const k = tRect.width > 0 ? el.offsetWidth / tRect.width : 1;
      setBox({
        top: (sRect.top - tRect.top) * k,
        left: (sRect.left - tRect.left) * k,
        width: surface.clientWidth,
        height: surface.scrollHeight,
      });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    const mo = new MutationObserver(measure);
    mo.observe(el, { childList: true, subtree: true, characterData: true });
    return () => { ro.disconnect(); mo.disconnect(); };
  }, [targetRef]);

  const screenH = box.width > 0 && ratio > 0 ? box.width / ratio : 0;
  const screens = screenH > 0 ? Math.max(1, Math.ceil(box.height / screenH)) : 1;

  useEffect(() => {
    if (screens !== lastScreens.current) {
      lastScreens.current = screens;
      onScreenCountChange?.(screens);
    }
  }, [screens, onScreenCountChange]);

  useEffect(() => {
    if (box.width !== lastSize.current.width || box.height !== lastSize.current.height) {
      lastSize.current = { width: box.width, height: box.height };
      if (box.width > 0) onMeasure?.({ width: box.width, height: box.height });
    }
  }, [box.width, box.height, onMeasure]);

  if (!screenH || !enabled) return null;

  const boundaries: number[] = [];
  for (let i = 1; i < screens; i++) boundaries.push(i * screenH);

  return (
    <div
      aria-hidden
      className={cn('pointer-events-none absolute z-10', className)}
      style={{ top: box.top, left: box.left, width: box.width, height: box.height }}
    >
      {/* Screen 1 — the part that is actually visible without scrolling.
          The label sits INSIDE the frame corner so it can never collide with
          the toolbar above or the sections below. */}
      <div
        className="absolute left-0 right-0 top-0 rounded-md border-2 border-primary/45"
        style={{ height: screenH }}
      >
        <span className="absolute left-1 top-1 rounded bg-primary/90 px-1.5 py-0.5 text-[10px] font-medium text-primary-foreground whitespace-nowrap shadow-sm">
          Screen 1 on {deviceLabel}
        </span>
      </div>

      {/* Overflow wash */}
      {screens > 1 && (
        <div
          className="absolute left-0 right-0 bottom-0 rounded-b-md border-x-2 border-b-2 border-amber-400/40"
          style={{
            top: screenH,
            backgroundImage:
              'repeating-linear-gradient(135deg, hsl(var(--foreground) / 0.05) 0 8px, transparent 8px 16px)',
          }}
        />
      )}

      {/* Numbered screen boundaries — labels hug the line from inside. */}
      {boundaries.map((top, i) => (
        <div key={top} className="absolute left-0 right-0" style={{ top }}>
          <div className="border-t-2 border-dashed border-amber-400/60" />
          <span className="absolute right-1 top-1 rounded bg-amber-500/90 px-1.5 py-0.5 text-[10px] font-medium text-background whitespace-nowrap shadow-sm">
            Screen {i + 2} — scrolls
          </span>
        </div>
      ))}
    </div>
  );
}
