import { useLayoutEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

/** Free-placement stages are always laid out at this pixel base, then scaled. */
export const STAGE_BASE_W = 1600;
export const STAGE_BASE_H = 900;

interface StageSlideProps {
  html: string;
  className?: string;
  onClick?: (e: React.MouseEvent<HTMLDivElement>) => void;
}

/**
 * Renders free-placement (`.inkd-stage`) topic HTML at a FIXED 1600×900 box and
 * scales the whole box down to the available width.
 *
 * Why not let container queries do it: at small sizes (the editor's live
 * preview, a phone) cqw-derived font sizes round differently, so text wraps a
 * character earlier and the fixed-height boxes clip the last line. Laying out
 * once at the base size and scaling with a transform guarantees the editor,
 * Presenter, Podcast and the offline viewer all wrap identically.
 */
export function StageSlide({ html, className, onClick }: StageSlideProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);

  useLayoutEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0) setScale(r.width / STAGE_BASE_W);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    return () => { ro.disconnect(); window.removeEventListener('resize', measure); };
  }, []);

  return (
    <div
      ref={hostRef}
      className={cn('relative w-full overflow-hidden', className)}
      style={{ aspectRatio: `${STAGE_BASE_W} / ${STAGE_BASE_H}` }}
      onClick={onClick}
    >
      <div
        className="absolute left-0 top-0 origin-top-left"
        style={{
          width: STAGE_BASE_W,
          height: STAGE_BASE_H,
          transform: `scale(${scale || 0.0001})`,
          visibility: scale ? 'visible' : 'hidden',
        }}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
}
