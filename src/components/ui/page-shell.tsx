/**
 * Shared page-shell primitives — one visual language across every module.
 * Header, tab row, empty state and loading skeletons all read from design
 * tokens so themes (including the custom theme) apply automatically.
 */
import { cn } from '@/lib/utils';

export function PageHeader({
  icon: Icon,
  title,
  subtitle,
  count,
  actions,
  className,
}: {
  icon?: React.ComponentType<{ className?: string }>;
  title: string;
  subtitle?: string;
  count?: number;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <header
      className={cn(
        'flex flex-wrap items-center gap-3 justify-between mb-4 sm:mb-6',
        className,
      )}
    >
      <div className="flex items-center gap-3 min-w-0">
        {Icon && (
          <span className="hidden sm:flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border/60 bg-card shadow-[var(--shadow-card)]">
            <Icon className="h-5 w-5 text-primary" />
          </span>
        )}
        <div className="min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="text-display text-2xl sm:text-[1.75rem] font-semibold leading-tight truncate">{title}</h1>
            {typeof count === 'number' && (
              <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">
                {count}
              </span>
            )}
          </div>
          {subtitle && (
            <p className="text-[0.8125rem] text-muted-foreground/80 truncate">{subtitle}</p>
          )}
        </div>
      </div>
      {actions && <div className="flex items-center gap-2 flex-wrap">{actions}</div>}
    </header>
  );
}

export interface ShellTab {
  id: string;
  label: string;
  count?: number;
  icon?: React.ComponentType<{ className?: string }>;
}

export function SectionTabs({
  tabs,
  value,
  onChange,
  className,
}: {
  tabs: ShellTab[];
  value: string;
  onChange: (id: string) => void;
  className?: string;
}) {
  return (
    <div
      role="tablist"
      className={cn(
        'flex gap-1 overflow-x-auto rounded-xl border border-border/60 bg-muted/40 p-1 backdrop-blur-sm',
        className,
      )}
    >
      {tabs.map((t) => {
        const active = t.id === value;
        const Icon = t.icon;
        return (
          <button
            key={t.id}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(t.id)}
            className={cn(
              'inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors min-h-[36px]',
              active
                ? 'bg-card text-foreground shadow-[var(--shadow-card)]'
                : 'text-muted-foreground hover:text-foreground hover:bg-card/50',
            )}
          >
            {Icon && <Icon className="h-4 w-4" />}
            <span className="whitespace-nowrap">{t.label}</span>
            {typeof t.count === 'number' && (
              <span className="rounded-full bg-muted px-1.5 text-[11px] tabular-nums text-muted-foreground">
                {t.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

// Empty and loading states already have canonical implementations — re-export
// them here so a module only needs one import for the whole page shell.
export { EmptyState } from '@/components/ui/empty-state';
export { SectionSkeleton } from '@/components/ui/section-skeleton';
