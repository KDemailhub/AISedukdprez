import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { cn } from '@/lib/utils';

export type NudgeSide = 'left' | 'right';

interface NudgeState {
  side: NudgeSide;
  message: string;
  hint: 'next' | 'prev' | null;
  key: number;
}

/**
 * Sleek "you've reached the edge" feedback for presentation surfaces.
 * Fires when ←/→ can no longer move within the current slide's media, so the
 * viewer immediately understands that ↑/↓ changes slide instead.
 */
export function EdgeNudgeOverlay({ state }: { state: NudgeState | null }) {
  if (!state) return null;
  return (
    <div className="pointer-events-none absolute inset-0 z-[70] overflow-hidden">
      <div
        key={`glow-${state.key}`}
        className={cn(
          'absolute top-0 bottom-0 w-24 sm:w-32 inkd-edge-sweep',
          state.side === 'left'
            ? 'left-0 bg-gradient-to-r from-primary/45 to-transparent'
            : 'right-0 bg-gradient-to-l from-primary/45 to-transparent',
        )}
      />
      <div
        key={`pill-${state.key}`}
        className="inkd-edge-pill absolute bottom-8 left-1/2 -translate-x-1/2 flex items-center gap-2 rounded-full border border-white/15 bg-black/70 px-4 py-2 text-xs sm:text-sm text-white/90 shadow-2xl backdrop-blur"
      >
        <span>{state.message}</span>
        {state.hint === 'next' && (
          <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-[11px]">
            <ChevronDown className="h-3.5 w-3.5" /> Next slide
          </span>
        )}
        {state.hint === 'prev' && (
          <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-[11px]">
            <ChevronUp className="h-3.5 w-3.5" /> Previous slide
          </span>
        )}
      </div>
    </div>
  );
}

/** Controller hook — `nudge(side)` flashes the overlay for ~1.3s. */
export function useEdgeNudge() {
  const [state, setState] = useState<NudgeState | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keyRef = useRef(0);

  const nudge = useCallback((side: NudgeSide, message?: string) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    keyRef.current += 1;
    setState({
      side,
      message: message || (side === 'right' ? 'Last item on this slide' : 'First item on this slide'),
      hint: side === 'right' ? 'next' : 'prev',
      key: keyRef.current,
    });
    timerRef.current = setTimeout(() => setState(null), 1300);
  }, []);

  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current); }, []);

  return { nudge, element: <EdgeNudgeOverlay state={state} /> };
}
