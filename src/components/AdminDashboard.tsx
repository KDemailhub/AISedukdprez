/**
 * AdminDashboard — super-admin observability panel.
 *
 * Reads (no writes) from:
 *  - app_events (telemetry, last 7 days)
 *  - client_errors (most recent uncaught render errors)
 *  - audit_log (recent admin actions)
 *
 * Surfaces high-level activity per tenant and per event type so a super-admin
 * can spot anomalies (sudden error spike, AI usage burst, login storm).
 * All RLS-enforced server-side — non-super-admins cannot see any of these tables.
 */
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { AlertTriangle, Activity, ClipboardList, RefreshCw } from 'lucide-react';
import { SectionSkeleton } from '@/components/ui/section-skeleton';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-shell';
import { WatermarkSettingsPanel } from './admin/WatermarkSettingsPanel';
import { AccessRequestsPanel } from './admin/AccessRequestsPanel';
import { EmailTemplatesPanel } from './admin/EmailTemplatesPanel';
import { TenantsPanel } from './admin/TenantsPanel';
import { LibraryHealthPanel } from './admin/LibraryHealthPanel';

interface AppEventRow {
  id: string;
  event_type: string;
  admin_name: string | null;
  user_id: string | null;
  payload: unknown;
  created_at: string;
}

interface ClientErrorRow {
  id: string;
  message: string;
  url: string | null;
  user_email: string | null;
  created_at: string;
}

interface AuditRow {
  id: string;
  action: string;
  actor_email: string | null;
  target_type: string | null;
  target_id: string | null;
  created_at: string;
}

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

export function AdminDashboard() {
  const [events, setEvents] = useState<AppEventRow[]>([]);
  const [errors, setErrors] = useState<ClientErrorRow[]>([]);
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = async () => {
    setRefreshing(true);
    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const [evRes, errRes, auditRes] = await Promise.all([
      supabase
        .from('app_events')
        .select('*')
        .gte('created_at', since)
        .order('created_at', { ascending: false })
        .limit(500),
      supabase
        .from('client_errors')
        .select('id,message,url,user_email,created_at')
        .order('created_at', { ascending: false })
        .limit(25),
      supabase
        .from('audit_log')
        .select('id,action,actor_email,target_type,target_id,created_at')
        .order('created_at', { ascending: false })
        .limit(25),
    ]);
    setEvents((evRes.data ?? []) as AppEventRow[]);
    setErrors((errRes.data ?? []) as ClientErrorRow[]);
    setAudit((auditRes.data ?? []) as AuditRow[]);
    setLoading(false);
    setRefreshing(false);
  };

  useEffect(() => {
    void load();
  }, []);

  const eventCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of events) m.set(e.event_type, (m.get(e.event_type) ?? 0) + 1);
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
  }, [events]);

  const tenantCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of events) {
      const k = e.admin_name ?? '(none)';
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
  }, [events]);

  if (loading) {
    return (
      <div className="p-4 sm:p-6 max-w-6xl mx-auto">
        <SectionSkeleton rows={8} />
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-6">
        <PageHeader
          icon={Activity}
          title="Admin Dashboard"
          subtitle="Last 7 days of activity across all tenants."
          actions={
            <button
              onClick={load}
              disabled={refreshing}
              className="flex items-center gap-2 px-3 py-2 rounded-lg bg-muted hover:bg-muted/80 text-sm font-medium transition-colors disabled:opacity-50 min-h-[40px]"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          }
          className="mb-0"
        />


        {/* Summary tiles */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <SummaryTile
            icon={<Activity className="h-5 w-5" />}
            label="Events (7d)"
            value={events.length.toLocaleString()}
          />
          <SummaryTile
            icon={<AlertTriangle className="h-5 w-5" />}
            label="Recent errors"
            value={errors.length.toLocaleString()}
            tone={errors.length > 0 ? 'warn' : 'default'}
          />
          <SummaryTile
            icon={<ClipboardList className="h-5 w-5" />}
            label="Audit entries"
            value={audit.length.toLocaleString()}
          />
        </div>

        {/* Public sign-up access requests */}
        <AccessRequestsPanel />

        {/* Tenant management */}
        <Section title="Tenants">
          <TenantsPanel />
        </Section>

        {/* Roaming watermark controls (podcast) */}
        <Section title="Branding & watermark">
          <WatermarkSettingsPanel />
        </Section>

        {/* Library integrity: missing files, stray files, unused items */}
        <Section title="Library health">
          <LibraryHealthPanel />
        </Section>

        {/* Email templates + outbox */}
        <Section title="Email templates">
          <EmailTemplatesPanel />
        </Section>

        {/* Event-type breakdown */}
        <Section title="Event types">
          {eventCounts.length === 0 ? (
            <EmptyState
              icon={Activity}
              title="No telemetry yet"
              description="Events appear here as users interact with the app."
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {eventCounts.map(([type, count]) => (
                <Bar key={type} label={type} value={count} max={eventCounts[0]?.[1] ?? 1} />
              ))}
            </div>
          )}
        </Section>

        {/* Tenant breakdown */}
        <Section title="Activity by tenant">
          {tenantCounts.length === 0 ? (
            <EmptyState icon={Activity} title="No tenant activity recorded" />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {tenantCounts.map(([slug, count]) => (
                <Bar key={slug} label={slug} value={count} max={tenantCounts[0]?.[1] ?? 1} />
              ))}
            </div>
          )}
        </Section>

        {/* Errors */}
        <Section title="Recent errors">
          {errors.length === 0 ? (
            <EmptyState
              icon={AlertTriangle}
              title="No recent errors"
              description="Uncaught render errors will appear here."
            />
          ) : (
            <div className="divide-y divide-border/40 rounded-xl border border-border/40 bg-card overflow-hidden">
              {errors.map((e) => (
                <div key={e.id} className="px-4 py-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium truncate">{e.message}</span>
                    <span className="text-xs text-muted-foreground whitespace-nowrap">
                      {timeAgo(e.created_at)}
                    </span>
                  </div>
                  <div className="text-xs text-muted-foreground mt-1 truncate">
                    {e.user_email ?? 'anonymous'} · {e.url ?? '—'}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Section>

        {/* Audit log */}
        <Section title="Recent admin actions">
          {audit.length === 0 ? (
            <EmptyState icon={ClipboardList} title="No audit entries yet" />
          ) : (
            <div className="divide-y divide-border/40 rounded-xl border border-border/40 bg-card overflow-hidden">
              {audit.map((a) => (
                <div key={a.id} className="px-4 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">
                      {a.action}
                      {a.target_type ? (
                        <span className="text-muted-foreground"> · {a.target_type}</span>
                      ) : null}
                    </div>
                    <div className="text-xs text-muted-foreground truncate">
                      {a.actor_email ?? 'system'} · {a.target_id ?? '—'}
                    </div>
                  </div>
                  <span className="text-xs text-muted-foreground whitespace-nowrap">
                    {timeAgo(a.created_at)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Section>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
        {title}
      </h2>
      {children}
    </section>
  );
}

function SummaryTile({
  icon,
  label,
  value,
  tone = 'default',
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  tone?: 'default' | 'warn';
}) {
  return (
    <div className="squircle-lg border border-border/40 bg-card p-4 flex items-center gap-3">
      <div
        className={`h-10 w-10 squircle-sm flex items-center justify-center ${
          tone === 'warn'
            ? 'bg-destructive/10 text-destructive'
            : 'bg-primary/10 text-primary'
        }`}
      >
        {icon}
      </div>
      <div>
        <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
        <div className="text-2xl font-semibold tabular-nums">{value}</div>
      </div>
    </div>
  );
}

function Bar({ label, value, max }: { label: string; value: number; max: number }) {
  const pct = Math.max(4, Math.round((value / max) * 100));
  return (
    <div className="squircle-sm border border-border/30 bg-card px-3 py-2">
      <div className="flex items-center justify-between text-xs mb-1.5">
        <span className="font-medium truncate">{label}</span>
        <span className="text-muted-foreground tabular-nums">{value.toLocaleString()}</span>
      </div>
      <div className="h-1.5 rounded-full bg-muted/50 overflow-hidden">
        <div
          className="h-full bg-gradient-to-r from-primary to-accent"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
