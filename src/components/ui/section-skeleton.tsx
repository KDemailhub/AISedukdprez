import { cn } from '@/lib/utils';

interface SectionSkeletonProps {
  rows?: number;
  className?: string;
}

/**
 * Generic skeleton loader for a list or grid section.
 * Use while data is loading to avoid layout shift.
 */
export function SectionSkeleton({ rows = 4, className }: SectionSkeletonProps) {
  return (
    <div className={cn('w-full space-y-3 p-4', className)}>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-lg bg-muted/50 animate-pulse" />
          <div className="flex-1 space-y-2">
            <div className="h-3 w-2/3 rounded bg-muted/50 animate-pulse" />
            <div className="h-3 w-1/3 rounded bg-muted/40 animate-pulse" />
          </div>
        </div>
      ))}
    </div>
  );
}
