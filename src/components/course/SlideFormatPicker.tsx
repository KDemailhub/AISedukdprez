/**
 * SlideFormatPicker — course-level "how wide is my slide canvas?" control.
 *
 * The slide format sets the authoring column width every topic in the course
 * is written in, and that every presentation surface scales up. It is
 * deliberately a short list of named presets (no free-typed width) so a deck
 * can never end up half one size and half another.
 *
 * Changing it on a course that already has topics asks for confirmation first,
 * because hand-resized images shift in relative size. Stored HTML is never
 * rewritten.
 */
import { useState } from 'react';
import { Columns3, Check } from 'lucide-react';
import { SLIDE_FORMATS, resolveSlideFormat, type SlideFormat } from '@/lib/authoringLayout';
import { cn } from '@/lib/utils';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

interface Props {
  value: unknown;
  topicCount: number;
  disabled?: boolean;
  onChange: (format: SlideFormat) => void | Promise<void>;
  className?: string;
}

export function SlideFormatPicker({ value, topicCount, disabled, onChange, className }: Props) {
  const current = resolveSlideFormat(value);
  const [pending, setPending] = useState<SlideFormat | null>(null);

  const pick = (id: SlideFormat) => {
    if (id === current || disabled) return;
    if (topicCount > 0) { setPending(id); return; }
    void onChange(id);
  };

  const pendingDef = SLIDE_FORMATS.find((f) => f.id === pending);

  return (
    <div className={cn('rounded-xl border border-border/60 bg-muted/30 p-3 text-left', className)}>
      <div className="mb-2 flex items-center gap-2">
        <Columns3 className="h-4 w-4 text-primary" />
        <span className="text-sm font-medium">Slide format</span>
        <span className="text-xs text-muted-foreground">applies to every topic in this course</span>
      </div>

      <div className="grid gap-2 sm:grid-cols-3">
        {SLIDE_FORMATS.map((f) => {
          const active = f.id === current;
          return (
            <button
              key={f.id}
              type="button"
              disabled={disabled}
              onClick={() => pick(f.id)}
              aria-pressed={active}
              className={cn(
                'rounded-lg border p-2.5 text-left transition-colors min-h-[44px] disabled:opacity-50',
                active
                  ? 'border-primary/60 bg-primary/10'
                  : 'border-border/60 bg-background/60 hover:bg-muted/60'
              )}
            >
              <span className="flex items-center gap-1.5 text-sm font-medium">
                {f.label}
                {active && <Check className="h-3.5 w-3.5 text-primary" />}
              </span>
              <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">{f.hint}</span>
            </button>
          );
        })}
      </div>

      <AlertDialog open={!!pending} onOpenChange={(o) => !o && setPending(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Switch this course to {pendingDef?.label}?</AlertDialogTitle>
            <AlertDialogDescription>
              This course already has {topicCount} topic{topicCount === 1 ? '' : 's'}. Their text re-flows to the
              new width, and images you resized by hand will look relatively larger or smaller. Nothing is deleted
              and you can switch back at any time.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep current format</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const next = pending;
                setPending(null);
                if (next) void onChange(next);
              }}
            >
              Switch format
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
