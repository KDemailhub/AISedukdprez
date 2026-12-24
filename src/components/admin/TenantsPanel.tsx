/**
 * TenantsPanel — Super-admin CRUD for tenants + read-only visibility into
 * each tenant's members and catalog counts.
 *
 * Uses the `manage-users` edge function (super-admin gated). The catalog is
 * currently scoped by the legacy `admin_name = tenant.slug` column; the
 * upcoming M:N schema will replace this with junction-table counts.
 */
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useToastContext } from '@/hooks/useToast.tsx';
import { Building2, Plus, Trash2, Edit2, RefreshCw, Loader2, X, Save, Users2, FolderOpen, Film, ListTree, Layers, Search, ArrowRight, ArrowLeft, Link2 } from 'lucide-react';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { cn } from '@/lib/utils';

interface Tenant { id: string; slug: string; display_name: string }
interface Member { user_id: string; email: string | null; display_name: string | null; roles: string[]; is_super_admin: boolean }
interface CatalogCounts { courses: number; media: number; topics: number; albums: number }
interface TenantDetail { tenant: Tenant; members: Member[]; catalog: CatalogCounts }
type ResourceKind = 'course' | 'topic' | 'album' | 'media';
interface ResourceItem { id: string; title: string | null; admin_name: string | null }

const KIND_LABEL: Record<ResourceKind, string> = { course: 'Courses', topic: 'Topics', album: 'Albums', media: 'Media' };

async function callApi(body: any): Promise<any> {
  const { data, error } = await supabase.functions.invoke('manage-users', { body });
  if (error) throw new Error(error.message || 'Request failed');
  if (data?.error) throw new Error(data.error);
  return data;
}

export function TenantsPanel() {
  const { addToast } = useToastContext();
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<TenantDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<Tenant | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Tenant | null>(null);
  const [detailTab, setDetailTab] = useState<'overview' | 'content'>('overview');

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const data = await callApi({ action: 'list_tenants' });
      setTenants(data.tenants || []);
    } catch (err: any) {
      addToast(err.message, 'error');
    }
    setLoading(false);
  }, [addToast]);

  useEffect(() => { refresh(); }, [refresh]);

  useEffect(() => {
    if (!selectedId) { setDetail(null); return; }
    let cancelled = false;
    setDetailLoading(true);
    setDetail(null);
    callApi({ action: 'tenant_detail', tenantId: selectedId })
      .then((d) => { if (!cancelled) setDetail(d as TenantDetail); })
      .catch((err) => { if (!cancelled) addToast(err.message, 'error'); })
      .finally(() => { if (!cancelled) setDetailLoading(false); });
    return () => { cancelled = true; };
  }, [selectedId, addToast]);

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    try {
      await callApi({ action: 'delete_tenant', tenantId: pendingDelete.id });
      addToast(`Tenant "${pendingDelete.display_name}" deleted`, 'success');
      if (selectedId === pendingDelete.id) setSelectedId(null);
      await refresh();
    } catch (err: any) {
      addToast(err.message, 'error');
    }
    setPendingDelete(null);
  };

  return (
    <div className="rounded-2xl border border-border/40 bg-card overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-border/40">
        <div className="flex items-center gap-2 min-w-0">
          <Building2 className="h-5 w-5 text-primary flex-shrink-0" />
          <h2 className="font-semibold truncate">Tenants</h2>
          <span className="text-xs text-muted-foreground">({tenants.length})</span>
        </div>
        <div className="flex items-center gap-1">
          <button onClick={refresh} disabled={loading} className="p-2 rounded-lg hover:bg-muted transition-colors" title="Refresh">
            <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
          </button>
          <button onClick={() => { setShowCreate(true); setEditing(null); }}
            className="flex items-center gap-2 px-3 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium">
            <Plus className="h-4 w-4" /> New tenant
          </button>
        </div>
      </div>

      {(showCreate || editing) && (
        <TenantForm
          tenant={editing}
          onCancel={() => { setShowCreate(false); setEditing(null); }}
          onSave={async ({ slug, display_name }) => {
            try {
              if (editing) {
                await callApi({ action: 'update_tenant', tenantId: editing.id, slug, display_name });
                addToast('Tenant updated', 'success');
              } else {
                await callApi({ action: 'create_tenant', slug, display_name });
                addToast('Tenant created', 'success');
              }
              setShowCreate(false); setEditing(null);
              await refresh();
            } catch (err: any) { addToast(err.message, 'error'); }
          }}
        />
      )}

      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] divide-y md:divide-y-0 md:divide-x divide-border/40">
        <div className="p-3 space-y-1.5 max-h-[420px] overflow-y-auto">
          {loading && tenants.length === 0 ? (
            <div className="flex items-center justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
          ) : tenants.length === 0 ? (
            <div className="text-sm text-muted-foreground text-center py-6">No tenants yet. Create one to get started.</div>
          ) : tenants.map((t) => (
            <button
              key={t.id}
              onClick={() => setSelectedId(t.id)}
              className={cn(
                'w-full text-left px-3 py-2 rounded-lg flex items-center justify-between gap-2 transition-colors',
                selectedId === t.id ? 'bg-primary/10 ring-1 ring-primary/40' : 'hover:bg-muted/60',
              )}
            >
              <div className="min-w-0">
                <div className="text-sm font-medium truncate">{t.display_name}</div>
                <div className="text-xs text-muted-foreground truncate">@{t.slug}</div>
              </div>
              <div className="flex items-center gap-0.5 flex-shrink-0">
                <span
                  role="button"
                  tabIndex={0}
                  onClick={(e) => { e.stopPropagation(); setEditing(t); setShowCreate(false); }}
                  className="p-1.5 rounded hover:bg-muted"
                  title="Rename"
                >
                  <Edit2 className="h-3.5 w-3.5 text-muted-foreground" />
                </span>
                <span
                  role="button"
                  tabIndex={0}
                  onClick={(e) => { e.stopPropagation(); setPendingDelete(t); }}
                  className="p-1.5 rounded hover:bg-destructive/10"
                  title="Delete"
                >
                  <Trash2 className="h-3.5 w-3.5 text-destructive" />
                </span>
              </div>
            </button>
          ))}
        </div>

        <div className="p-4 min-h-[240px]">
          {!selectedId ? (
            <div className="h-full flex items-center justify-center text-sm text-muted-foreground text-center">
              Select a tenant to see members and catalog.
            </div>
          ) : detailLoading || !detail ? (
            <div className="flex items-center justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center gap-1 border-b border-border/40 -mt-1">
                <TabBtn active={detailTab === 'overview'} onClick={() => setDetailTab('overview')}>Overview</TabBtn>
                <TabBtn active={detailTab === 'content'} onClick={() => setDetailTab('content')}>Share (read-only)</TabBtn>
              </div>
              {detailTab === 'overview' && (<>
              <div>
                <h3 className="text-sm font-semibold flex items-center gap-2">
                  <Layers className="h-4 w-4 text-muted-foreground" /> Catalog
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-2">
                  <CatalogTile icon={<FolderOpen className="h-4 w-4" />} label="Courses" value={detail.catalog.courses} />
                  <CatalogTile icon={<ListTree className="h-4 w-4" />} label="Topics" value={detail.catalog.topics} />
                  <CatalogTile icon={<Film className="h-4 w-4" />} label="Media" value={detail.catalog.media} />
                  <CatalogTile icon={<Layers className="h-4 w-4" />} label="Albums" value={detail.catalog.albums} />
                </div>
                <p className="text-[11px] text-muted-foreground mt-2">
                  Newly created resources are auto-linked to their owning tenant. Use <span className="font-medium">Share (read-only)</span> to let another tenant view this content. Shared content can never be edited by the other tenant.
                </p>
              </div>

              <div>
                <h3 className="text-sm font-semibold flex items-center gap-2">
                  <Users2 className="h-4 w-4 text-muted-foreground" /> Members ({detail.members.length})
                </h3>
                {detail.members.length === 0 ? (
                  <div className="text-xs text-muted-foreground mt-2">No members assigned to this tenant.</div>
                ) : (
                  <div className="mt-2 divide-y divide-border/40 rounded-lg border border-border/40 overflow-hidden">
                    {detail.members.map((m) => (
                      <div key={m.user_id} className="px-3 py-2 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-medium truncate">{m.email ?? '(no email)'}</div>
                          <div className="text-xs text-muted-foreground truncate">
                            {m.display_name ?? '—'}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 flex-wrap justify-end">
                          {m.is_super_admin && <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-primary/20 text-primary">SUPER</span>}
                          {m.roles.map((r) => (
                            <span key={r} className="px-1.5 py-0.5 rounded text-[10px] bg-muted text-muted-foreground">{r}</span>
                          ))}
                          {m.roles.length === 0 && !m.is_super_admin && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] bg-amber-500/15 text-amber-600 dark:text-amber-400">no role</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                <p className="text-[11px] text-muted-foreground mt-2">
                  Assign or change roles from <span className="font-medium">User Management</span>.
                </p>
              </div>
              </>)}
              {detailTab === 'content' && (
                <ContentMapping tenantId={selectedId!} onChanged={() => {
                  // Reload counts
                  callApi({ action: 'tenant_detail', tenantId: selectedId }).then((d) => setDetail(d as TenantDetail)).catch(() => {});
                }} />
              )}
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={!!pendingDelete}
        onOpenChange={(o) => !o && setPendingDelete(null)}
        description={`Delete tenant "${pendingDelete?.display_name}"? This cannot be undone. Members must be reassigned first.`}
        confirmLabel="Delete tenant"
        variant="destructive"
        onConfirm={confirmDelete}
      />
    </div>
  );
}

function CatalogTile({ icon, label, value }: { icon: React.ReactNode; label: string; value: number }) {
  return (
    <div className="rounded-lg border border-border/40 bg-background/50 px-3 py-2">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {icon} <span>{label}</span>
      </div>
      <div className="text-lg font-semibold">{value.toLocaleString()}</div>
    </div>
  );
}

function TabBtn({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        'px-3 py-2 text-sm border-b-2 -mb-px transition-colors',
        active ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
      )}
    >{children}</button>
  );
}

function ContentMapping({ tenantId, onChanged }: { tenantId: string; onChanged: () => void }) {
  const { addToast } = useToastContext();
  const [kind, setKind] = useState<ResourceKind>('course');
  const [q, setQ] = useState('');
  const [attached, setAttached] = useState<ResourceItem[]>([]);
  const [available, setAvailable] = useState<ResourceItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await callApi({ action: 'tenant_list_resources', tenantId, kind, q: q.trim() || undefined });
      setAttached(data.attached || []);
      setAvailable(data.available || []);
    } catch (err: any) { addToast(err.message, 'error'); }
    setLoading(false);
  }, [tenantId, kind, q, addToast]);

  useEffect(() => { load(); }, [load]);

  const attach = async (id: string) => {
    setBusyId(id);
    try {
      await callApi({ action: 'tenant_attach_resource', tenantId, kind, resourceId: id });
      await load(); onChanged();
    } catch (err: any) { addToast(err.message, 'error'); }
    setBusyId(null);
  };
  const detach = async (id: string) => {
    setBusyId(id);
    try {
      await callApi({ action: 'tenant_detach_resource', tenantId, kind, resourceId: id });
      await load(); onChanged();
    } catch (err: any) { addToast(err.message, 'error'); }
    setBusyId(null);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 flex-wrap">
        {(['course','topic','album','media'] as ResourceKind[]).map((k) => (
          <button
            key={k}
            onClick={() => setKind(k)}
            className={cn(
              'px-2.5 py-1 rounded-lg text-xs font-medium transition-colors',
              kind === k ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:bg-muted/70',
            )}
          >{KIND_LABEL[k]}</button>
        ))}
        <div className="ml-auto relative">
          <Search className="h-3.5 w-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={q} onChange={(e) => setQ(e.target.value)}
            placeholder="Search…"
            className="pl-7 pr-2 py-1 rounded-lg bg-background border border-border/60 text-xs w-40 focus:outline-none focus:ring-1 focus:ring-primary/50"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <ResourceColumn
          title={`In this tenant (${attached.length})`}
          items={attached}
          loading={loading}
          action={detach}
          busyId={busyId}
          icon={<ArrowLeft className="h-3.5 w-3.5" />}
          tone="attached"
          emptyLabel={`No ${KIND_LABEL[kind].toLowerCase()} linked yet`}
        />
        <ResourceColumn
          title={`Available (${available.length})`}
          items={available}
          loading={loading}
          action={attach}
          busyId={busyId}
          icon={<ArrowRight className="h-3.5 w-3.5" />}
          tone="available"
          emptyLabel="Nothing to add"
        />
      </div>

      <p className="text-[11px] text-muted-foreground flex items-start gap-1.5">
        <Link2 className="h-3 w-3 mt-0.5 flex-shrink-0" />
        <span>
          Attaching a resource lets every member of this tenant see it (respecting their role).
          Podcast-linked media stays auto-visible to podcast viewers without an explicit link.
          For per-user exceptions, use the User Management panel's per-user allow-list.
        </span>
      </p>
    </div>
  );
}

function ResourceColumn({
  title, items, loading, action, busyId, icon, tone, emptyLabel,
}: {
  title: string; items: ResourceItem[]; loading: boolean; action: (id: string) => void; busyId: string | null;
  icon: React.ReactNode; tone: 'attached' | 'available'; emptyLabel: string;
}) {
  return (
    <div className="rounded-lg border border-border/40 bg-background/40 flex flex-col min-h-[220px]">
      <div className="px-3 py-2 text-xs font-semibold border-b border-border/40 flex items-center justify-between">
        <span>{title}</span>
      </div>
      <div className="flex-1 overflow-y-auto max-h-72">
        {loading ? (
          <div className="flex items-center justify-center py-6"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>
        ) : items.length === 0 ? (
          <div className="text-xs text-muted-foreground italic p-3 text-center">{emptyLabel}</div>
        ) : (
          <ul className="divide-y divide-border/40">
            {items.map((it) => (
              <li key={it.id} className="px-3 py-2 flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <div className="text-sm truncate">{it.title || '(untitled)'}</div>
                  {it.admin_name && <div className="text-[10px] text-muted-foreground truncate">owner: @{it.admin_name}</div>}
                </div>
                <button
                  onClick={() => action(it.id)}
                  disabled={busyId === it.id}
                  className={cn(
                    'p-1.5 rounded-md text-xs font-medium flex items-center gap-1 flex-shrink-0',
                    tone === 'attached' ? 'bg-destructive/10 text-destructive hover:bg-destructive/20' : 'bg-primary/10 text-primary hover:bg-primary/20',
                  )}
                  title={tone === 'attached' ? 'Remove from tenant' : 'Add to tenant'}
                >
                  {busyId === it.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : icon}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function TenantForm({
  tenant,
  onCancel,
  onSave,
}: {
  tenant: Tenant | null;
  onCancel: () => void;
  onSave: (payload: { slug: string; display_name: string }) => Promise<void>;
}) {
  const [slug, setSlug] = useState(tenant?.slug ?? '');
  const [displayName, setDisplayName] = useState(tenant?.display_name ?? '');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSlug = slug.toLowerCase().trim().replace(/[^a-z0-9-]/g, '-');
    if (!cleanSlug || !displayName.trim()) return;
    setBusy(true);
    try {
      await onSave({ slug: cleanSlug, display_name: displayName.trim() });
    } finally { setBusy(false); }
  };

  return (
    <form onSubmit={submit} className="px-4 py-3 border-b border-border/40 bg-muted/30 flex flex-col sm:flex-row items-stretch sm:items-end gap-2">
      <div className="flex-1 min-w-0">
        <label className="text-[11px] uppercase tracking-wide text-muted-foreground">Display name</label>
        <input
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          required
          maxLength={80}
          placeholder="Acme Team"
          className="w-full mt-0.5 px-3 py-2 rounded-lg bg-background border border-border/60 text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
        />
      </div>
      <div className="flex-1 min-w-0">
        <label className="text-[11px] uppercase tracking-wide text-muted-foreground">Slug</label>
        <input
          value={slug}
          onChange={(e) => setSlug(e.target.value)}
          required
          maxLength={40}
          placeholder="acme"
          className="w-full mt-0.5 px-3 py-2 rounded-lg bg-background border border-border/60 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary/50"
        />
      </div>
      <div className="flex items-center gap-1">
        <button type="button" onClick={onCancel} className="px-3 py-2 rounded-lg hover:bg-muted text-sm" title="Cancel">
          <X className="h-4 w-4" />
        </button>
        <button type="submit" disabled={busy} className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium disabled:opacity-60">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          {tenant ? 'Save' : 'Create'}
        </button>
      </div>
    </form>
  );
}