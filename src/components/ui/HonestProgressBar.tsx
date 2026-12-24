import { Loader2 } from 'lucide-react';
import { honestProgressRatio } from '@/lib/mediaOptimize';
import { cn } from '@/lib/utils';

export interface HonestProgressState {
  step: string;
  completed: number;
  total: number;
  detail?: string;
}

interface HonestProgressBarProps {
  progress: HonestProgressState | null;
  className?: string;
}

/**
 * Honest waiting indicator: names the exact step currently underway, displays
 * tabular-nums progress counts, and uses a smooth accelerating fill curve
 * (`honestProgressRatio`) that starts visibly moving immediately and never
 * freezes at 99% while finalizing.
 */
export function HonestProgressBar({ progress, className }: HonestProgressBarProps) {
  if (!progress) return null;

  const ratio = honestProgressRatio(progress.completed, progress.total);
  const percent = progress.completed === 0 && progress.total > 0
    ? 6
    : Math.round(ratio * 100);

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'fixed bottom-20 left-1/2 -translate-x-1/2 z-50 w-[min(360px,92vw)] squircle border border-border/70 bg-popover/95 backdrop-blur-md px-4 py-3 shadow-[var(--shadow-elevated)] animate-slide-up',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-3 mb-2">
        <div className="flex items-center gap-2 min-w-0">
          <Loader2 className="h-4 w-4 text-primary animate-spin shrink-0" />
          <span className="text-sm font-medium text-foreground truncate">{progress.step}</span>
        </div>
        <span className="text-xs font-medium text-muted-foreground tabular-nums shrink-0">
          {progress.total > 0 ? `${Math.min(progress.completed, progress.total)}/${progress.total}` : `${percent}%`}
        </span>
      </div>
      <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-300 ease-out"
          style={{ width: `${percent}%` }}
        />
      </div>
      {progress.detail && (
        <p className="mt-1.5 text-[11px] text-muted-foreground truncate">{progress.detail}</p>
      )}
    </div>
  );
}
