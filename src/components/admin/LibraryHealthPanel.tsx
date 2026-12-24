import { useCallback, useState } from 'react';
import { AlertTriangle, FileWarning, Link2Off, RefreshCw, ShieldCheck } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useToastContext } from '@/hooks/useToast.tsx';
import { cn } from '@/lib/utils';

interface HealthRow {
  id: string;
  display_name: string;
  storage_path: string;
  admin_name: string | null;
  created_at: string;
}

interface HealthReport {
  checkedAt: string;
  totals: {
    items: number;
    objects: number;
    missing: number;
    orphanedObjects: number;
    unreferenced: number;
    attachedToTopics: number;
  };
  missing: HealthRow[];
  orphanedObjects: string[];
  unreferenced: HealthRow[];
}

/**
 * Read-only. There is deliberately no delete action anywhere in this panel:
 * stored files are irreplaceable and a missing file is a record worth keeping.
 */
export function LibraryHealthPanel() {
  const { addToast } = useToastContext();
  const [report, setReport] = useState<HealthReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<'missing' | 'orphaned' | 'unreferenced' | null>(null);

  const run = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke<HealthReport>('library-health', { body: {} });
      if (error) throw error;
      if (!data || (data as unknown as { error?: string }).error) {
        throw new Error((data as unknown as { error?: string })?.error || 'No report returned');
      }
      setReport(data);
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'The health check could not run', 'error');
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  const tiles = report
    ? [
        { key: 'missing' as const, label: 'Files missing', value: report.totals.missing, tone: report.totals.missing > 0, icon: FileWarning },
        { key: 'orphaned' as const, label: 'Files with no record', value: report.totals.orphanedObjects, tone: report.totals.orphanedObjects > 0, icon: AlertTriangle },
        { key: 'unreferenced' as const, label: 'Not used anywhere', value: report.totals.unreferenced, tone: false, icon: Link2Off },
      ]
    : [];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={run}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg bg-muted px-3 py-2 text-sm font-medium hover:bg-muted/80 disabled:opacity-50 min-h-[40px]"
        >
          <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
          {report ? 'Check again' : 'Run health check'}
        </button>
        {report && (
          <span className="text-xs text-muted-foreground">
            {report.totals.items} items · {report.totals.objects} stored files · {report.totals.attachedToTopics} used in topics · checked {new Date(report.checkedAt).toLocaleTimeString()}
          </span>
        )}
      </div>

      {report && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {tiles.map(({ key, label, value, tone, icon: Icon }) => (
              <button
                key={key}
                onClick={() => setOpen(open === key ? null : key)}
                className={cn(
                  'flex items-center gap-3 rounded-xl border p-3 text-left transition-colors',
                  tone ? 'border-amber-500/40 bg-amber-500/5' : 'border-border/50 hover:bg-muted/40',
                  open === key && 'ring-1 ring-primary/40',
                )}
              >
                <Icon className={cn('h-5 w-5', tone ? 'text-amber-600' : 'text-muted-foreground')} />
                <span>
                  <span className="block text-lg font-semibold tabular-nums">{value}</span>
                  <span className="block text-xs text-muted-foreground">{label}</span>
                </span>
              </button>
            ))}
          </div>

          {report.totals.missing === 0 && report.totals.orphanedObjects === 0 && (
            <p className="flex items-center gap-2 text-xs text-emerald-600">
              <ShieldCheck className="h-4 w-4" />
              Every library item resolves to a stored file, and every stored file has a record.
            </p>
          )}

          {open === 'missing' && (
            <HealthList
              empty="No missing files."
              rows={report.missing.map((r) => `${r.display_name} — ${r.storage_path}`)}
              note="The record is kept on purpose. Re-upload the file with the same name to restore it."
            />
          )}
          {open === 'orphaned' && (
            <HealthList
              empty="No stray files."
              rows={report.orphanedObjects}
              note="These files sit in storage with no library record. Nothing is deleted here."
            />
          )}
          {open === 'unreferenced' && (
            <HealthList
              empty="Everything is used somewhere."
              rows={report.unreferenced.map((r) => `${r.display_name} — ${r.storage_path}`)}
              note="Not attached to a topic, album or narration cue. That is fine for a library of spares."
            />
          )}
        </>
      )}
    </div>
  );
}

function HealthList({ rows, note, empty }: { rows: string[]; note: string; empty: string }) {
  if (!rows.length) return <p className="text-xs text-muted-foreground">{empty}</p>;
  return (
    <div className="space-y-2 rounded-xl border border-border/50 p-3">
      <p className="text-xs text-muted-foreground">{note}</p>
      <ul className="max-h-64 space-y-1 overflow-y-auto scrollbar-thin text-xs">
        {rows.map((row) => (
          <li key={row} className="truncate font-mono text-[11px] text-muted-foreground" title={row}>
            {row}
          </li>
        ))}
      </ul>
      {rows.length >= 200 && <p className="text-[11px] text-muted-foreground">Showing the first 200.</p>}
    </div>
  );
}
