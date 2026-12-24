import { Radio, Sparkles } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

export type PlaybackMode = 'regular' | 'canvas';

const MODES: Array<{
  key: PlaybackMode;
  label: string;
  short: string;
  desc: string;
  icon: typeof Radio;
}> = [
  {
    key: 'regular',
    label: 'Regular',
    short: 'Classic style',
    desc: 'Classic style — class media and sound playback.',
    icon: Radio,
  },
  {
    key: 'canvas',
    label: 'Canvas',
    short: 'Cinematic style',
    desc: 'Cinematic style — the camera moves between slides.',
    icon: Sparkles,
  },
];

interface PlaybackModePillProps {
  value: PlaybackMode;
  onChange: (mode: PlaybackMode) => void;
  /** Hide labels on very tight surfaces (icons + tooltips only). */
  compact?: boolean;
  className?: string;
}

/**
 * Sleek segmented pill for the Regular / Canvas choice. The description lives
 * in the tooltip so the surface stays uncluttered, and a single caption line
 * below reflects the current selection.
 */
export function PlaybackModePill({ value, onChange, compact = false, className }: PlaybackModePillProps) {
  const active = MODES.find((m) => m.key === value) ?? MODES[0];

  return (
    <TooltipProvider delayDuration={200}>
      <div className={cn('inline-flex flex-col gap-1', className)}>
        <div className="inline-flex items-center rounded-full border border-border/60 bg-background/70 p-0.5 backdrop-blur">
          {MODES.map(({ key, label, desc, icon: Icon }) => {
            const isActive = key === value;
            return (
              <Tooltip key={key}>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => onChange(key)}
                    aria-pressed={isActive}
                    aria-label={`${label} — ${desc}`}
                    className={cn(
                      'inline-flex min-h-[32px] items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors',
                      isActive
                        ? 'bg-primary text-primary-foreground shadow-sm'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {!compact && label}
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom">{desc}</TooltipContent>
              </Tooltip>
            );
          })}
        </div>
        {!compact && (
          <span className="px-1 text-[10px] leading-tight text-muted-foreground">{active.short}</span>
        )}
      </div>
    </TooltipProvider>
  );
}
