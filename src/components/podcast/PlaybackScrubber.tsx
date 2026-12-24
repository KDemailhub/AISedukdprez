import { cn } from '@/lib/utils';

interface PlaybackScrubberProps {
  /** Number of narration segments in the current topic. */
  total: number;
  /** Index of the segment currently playing (-1 before playback starts). */
  current: number;
  onSeek: (index: number) => void;
  /** Left-hand caption, usually the topic title. */
  label?: string;
  /** Right-hand counter, e.g. "10 / 16". */
  counter?: string;
  className?: string;
}

/**
 * YouTube-style segmented seek bar for podcast playback.
 *
 * One bar replaces the old (inert) progress bar + separate dot row: every
 * segment is directly clickable, with small breaks between them so viewers can
 * see how many steps a topic has. Deliberately shows no narration text —
 * scripts must never be visible to the audience.
 */
export function PlaybackScrubber({ total, current, onSeek, label, counter, className }: PlaybackScrubberProps) {
  if (total <= 0) return null;
  return (
    <div className={cn('select-none', className)}>
      <div
        className="group flex items-stretch gap-[2px] h-3 py-[4px] cursor-pointer"
        role="slider"
        aria-label="Playback position"
        aria-valuemin={1}
        aria-valuemax={total}
        aria-valuenow={Math.max(1, current + 1)}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') { e.preventDefault(); onSeek(Math.max(0, current - 1)); }
          if (e.key === 'ArrowRight') { e.preventDefault(); onSeek(Math.min(total - 1, current + 1)); }
        }}
      >
        {Array.from({ length: total }).map((_, i) => {
          const played = current >= 0 && i < current;
          const active = i === current;
          return (
            <button
              key={i}
              type="button"
              onClick={() => onSeek(i)}
              title={`Jump to ${i + 1} of ${total}`}
              aria-label={`Jump to ${i + 1} of ${total}`}
              className="relative flex-1 min-w-[3px] h-full flex items-center"
            >
              <span
                className={cn(
                  'block w-full rounded-full transition-all',
                  active
                    ? 'h-[6px] bg-primary shadow-[0_0_10px_hsl(var(--primary)/0.7)]'
                    : played
                      ? 'h-[3px] bg-primary/70 group-hover:h-[5px]'
                      : 'h-[3px] bg-foreground/20 group-hover:h-[5px] hover:bg-foreground/40',
                )}
              />
            </button>
          );
        })}
      </div>
      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
        <span className="truncate max-w-[55%]">{label}</span>
        <span className="font-mono">{counter}</span>
      </div>
    </div>
  );
}
