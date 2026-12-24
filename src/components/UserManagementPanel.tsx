/**
 * UserManagementPanel — user / tenant / role admin.
 *
 * Backed by the `manage-users` edge function which authenticates via the
 * caller's Supabase JWT and requires the `super_admin` role.
 */
import { PageHeader } from '@/components/ui/page-shell';
import { useState, useEffect, useCallback } from 'react';
import { useLicense } from '@/contexts/LicenseContext';
import { useToastContext } from '@/hooks/useToast.tsx';
import { supabase } from '@/integrations/supabase/client';
import { Users, Plus, Trash2, Edit2, Loader2, X, Save, RefreshCw, Building2, KeyRound, CalendarClock, Copy, CheckCircle2, Sparkles } from 'lucide-react';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cn } from '@/lib/utils';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useIsMobile } from '@/hooks/use-mobile';

interface Tenant { id: string; slug: string; display_name: string; }
interface CourseLite { id: string; title: string; }
interface TopicLite { id: string; title: string; course_id: string; }
interface UserRecord {
  id: string;
  email: string | null;
  display_name: string | null;
  tenant_id: string | null;
  tenant_slug: string | null;
  tenant_display_name: string | null;
  is_super_admin: boolean;
  roles: string[];
  ai_credits_limit: number | null;
  allowed_course_ids: string[] | null;
  allowed_topic_ids: string[] | null;
  access_expires_at?: string | null;
  has_access_code?: boolean;
  access_code_updated_at?: string | null;
  mfa_enabled?: boolean;
  created_at: string;
  last_sign_in_at: string | null;
}

const ROLE_OPTIONS = ['editor', 'media', 'presenter', 'podcast', 'uploader'];

async function callApi(body: any, attempt = 0): Promise<any> {
  const { data, error } = await supabase.functions.invoke('manage-users', { body });
  if (error) {
    // Retry once on transient network/cold-start failures ("Failed to fetch",
    // aborted signal). Real auth/permission errors come back via data.error.
    const msg = error.message || '';
    const transient = /failed to (send|fetch)|aborted|network/i.test(msg);
    if (transient && attempt < 1) {
      await new Promise((r) => setTimeout(r, 600));
      return callApi(body, attempt + 1);
    }
    throw new Error(msg || 'Request failed');
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

export function UserManagementPanel() {
  const { isSuperAdmin } = useLicense();
  const { addToast } = useToastContext();
  const isMobile = useIsMobile();

  const [users, setUsers] = useState<UserRecord[]>([]);
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [courses, setCourses] = useState<CourseLite[]>([]);
  const [topics, setTopics] = useState<TopicLite[]>([]);
  const [loading, setLoading] = useState(false);
  const [editingUser, setEditingUser] = useState<UserRecord | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [showTenantForm, setShowTenantForm] = useState(false);
  const [showBulkInvite, setShowBulkInvite] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<{ id: string; email: string } | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [pendingBulkDelete, setPendingBulkDelete] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [recentCodeBanner, setRecentCodeBanner] = useState<{ email: string; code: string } | null>(null);

  const quickRotateCode = async (u: UserRecord) => {
    try {
      const res = await callApi({ action: 'set_access_code', userId: u.id });
      if (res?.accessCode) {
        setRecentCodeBanner({ email: u.email || u.id, code: res.accessCode });
        addToast(`New access code issued for ${u.email || u.id}`, 'success');
        void fetchAll();
      }
    } catch (err: any) {
      addToast(err.message, 'error');
    }
  };

  const toggleSelect = (id: string) => setSelectedIds(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  const toggleSelectAll = () => setSelectedIds(prev => prev.size === users.length ? new Set() : new Set(users.map(u => u.id)));
  const clearSelection = () => setSelectedIds(new Set());

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const data = await callApi({ action: 'list' });
      setUsers(data.users || []);
      setTenants(data.tenants || []);
      setSelectedIds(new Set());
    } catch (err: any) {
      addToast(err.message, 'error');
    }
    setLoading(false);
  }, [addToast]);

  // Catalog used by the per-user access-scope picker. Super-admins see all rows via RLS.
  const fetchCatalog = useCallback(async () => {
    const [{ data: c }, { data: t }] = await Promise.all([
      supabase.from('courses').select('id,title').eq('is_deleted', false).order('title').limit(500),
      supabase.from('topics').select('id,title,course_id').eq('is_deleted', false).order('title').limit(2000),
    ]);
    setCourses((c ?? []) as CourseLite[]);
    setTopics((t ?? []) as TopicLite[]);
  }, []);

  useEffect(() => {
    if (!isSuperAdmin) return;
    void fetchAll();
    void fetchCatalog();
  }, [isSuperAdmin, fetchAll, fetchCatalog]);

  /**
   * Mirror the profile-level allow-lists into `user_resource_access` so the
   * RLS helpers (`can_see_course` / `can_see_topic`) grant visibility even for
   * resources owned by another tenant.
   */
  const syncGrants = async (userId: string, courseIds: string[], topicIds: string[]) => {
    let existing: Array<{ resource_type: string; resource_id: string }> = [];
    try {
      const res = await callApi({ action: 'user_access_list', userId });
      existing = res.grants ?? [];
    } catch { /* non-fatal */ }
    const want = new Set([
      ...courseIds.map((id) => `course:${id}`),
      ...topicIds.map((id) => `topic:${id}`),
    ]);
    const have = new Set(existing.map((g) => `${g.resource_type}:${g.resource_id}`));
    const ops: Promise<any>[] = [];
    want.forEach((key) => {
      if (have.has(key)) return;
      const [resourceType, resourceId] = key.split(':');
      ops.push(callApi({ action: 'user_access_grant', userId, resourceType, resourceId }).catch(() => {}));
    });
    have.forEach((key) => {
      if (want.has(key)) return;
      const [resourceType, resourceId] = key.split(':');
      if (resourceType !== 'course' && resourceType !== 'topic') return;
      ops.push(callApi({ action: 'user_access_revoke', userId, resourceType, resourceId }).catch(() => {}));
    });
    await Promise.all(ops);
  };

  if (!isSuperAdmin) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-8 text-center">
        <Users className="h-12 w-12 text-muted-foreground mb-3" />
        <h2 className="text-lg font-semibold mb-1">Super-admin access required</h2>
        <p className="text-sm text-muted-foreground">Sign in with a super-admin account to manage users.</p>
      </div>
    );
  }

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    try {
      await callApi({ action: 'delete', userId: pendingDelete.id });
      setUsers(prev => prev.filter(u => u.id !== pendingDelete.id));
      addToast(`Deleted ${pendingDelete.email}`, 'success');
    } catch (err: any) { addToast(err.message, 'error'); }
    setPendingDelete(null);
  };

  const runBulkDelete = async () => {
    setBulkBusy(true);
    const ids = Array.from(selectedIds);
    let okCount = 0; let failCount = 0;
    await Promise.all(ids.map(async (id) => {
      try { await callApi({ action: 'delete', userId: id }); okCount++; }
      catch { failCount++; }
    }));
    addToast(`Deleted ${okCount}${failCount ? `, ${failCount} failed` : ''}`, failCount ? 'error' : 'success');
    setBulkBusy(false);
    setPendingBulkDelete(false);
    fetchAll();
  };

  const runBulkApplyRoles = async (roles: string[], tenantId: string | null) => {
    setBulkBusy(true);
    const ids = Array.from(selectedIds);
    let okCount = 0; let failCount = 0;
    await Promise.all(ids.map(async (id) => {
      const u = users.find(x => x.id === id);
      if (!u) { failCount++; return; }
      try {
        await callApi({
          action: 'update', userId: id,
          email: u.email, display_name: u.display_name,
          tenant_id: tenantId ?? u.tenant_id,
          roles, is_super_admin: u.is_super_admin,
          ai_credits_limit: u.ai_credits_limit,
        });
        okCount++;
      } catch { failCount++; }
    }));
    addToast(`Updated ${okCount}${failCount ? `, ${failCount} failed` : ''}`, failCount ? 'error' : 'success');
    setBulkBusy(false);
    fetchAll();
  };

  return (
    <div className="flex flex-col h-full">
      <div className="p-3 sm:p-4 border-b border-border">
        <PageHeader
          icon={Users}
          title="User Management"
          count={users.length}
          subtitle={isMobile ? undefined : 'Invite, edit and scope access per tenant'}
          className="mb-0"
          actions={
            <>
              <button onClick={fetchAll} disabled={loading} className="p-2 rounded-lg hover:bg-muted transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center" title="Refresh">
                <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
              </button>
              <button onClick={() => { setShowTenantForm(true); setShowCreateForm(false); setEditingUser(null); }}
                className="flex items-center gap-1 sm:gap-2 px-2 sm:px-3 py-2 rounded-lg bg-muted text-sm font-medium min-h-[44px]" title="New tenant">
                <Building2 className="h-4 w-4" /><span className="hidden sm:inline">Tenant</span>
              </button>
              <button onClick={() => { setShowBulkInvite(true); setShowCreateForm(false); setEditingUser(null); setShowTenantForm(false); }}
                className="flex items-center gap-1 sm:gap-2 px-2 sm:px-3 py-2 rounded-lg bg-muted text-sm font-medium min-h-[44px]" title="Invite many users by email">
                <Plus className="h-4 w-4" /><span className="hidden sm:inline">Invite many</span>
              </button>
              <button onClick={() => { setShowCreateForm(true); setEditingUser(null); setShowTenantForm(false); setShowBulkInvite(false); }}
                className="flex items-center gap-1 sm:gap-2 px-2 sm:px-3 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium min-h-[44px]">
                <Plus className="h-4 w-4" /><span className="hidden sm:inline">Add User</span>
              </button>
            </>
          }
        />
      </div>

      {recentCodeBanner && (
        <div className="mx-3 sm:mx-4 mt-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <div className="min-w-0">
              <span className="font-medium text-foreground">Access Code updated for {recentCodeBanner.email}:</span>{' '}
              <code className="px-1.5 py-0.5 rounded bg-background border border-border font-mono font-bold text-primary">
                {recentCodeBanner.code}
              </code>
              <span className="text-muted-foreground ml-1.5">(Old sessions revoked immediately)</span>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(
                    `Email: ${recentCodeBanner.email}\nAccess Code: ${recentCodeBanner.code}\nSign-in: ${window.location.origin}/`,
                  );
                  addToast('Copied email & access code', 'success');
                } catch {
                  addToast('Select and copy the code manually', 'error');
                }
              }}
              className="px-2.5 py-1 rounded-md bg-primary text-primary-foreground font-medium inline-flex items-center gap-1"
            >
              <Copy className="h-3 w-3" /> Copy
            </button>
            <button
              type="button"
              onClick={() => setRecentCodeBanner(null)}
              className="p-1 rounded hover:bg-muted"
              aria-label="Dismiss"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}


      {showBulkInvite && (
        <BulkInviteForm
          tenants={tenants}
          isMobile={isMobile}
          onCancel={() => setShowBulkInvite(false)}
          onSubmit={async ({ emails, tenant_id, roles }) => {
            let ok = 0, fail = 0;
            await Promise.all(emails.map(async (email) => {
              try { await callApi({ action: 'invite', email, tenant_id, roles }); ok++; }
              catch { fail++; }
            }));
            addToast(`Invited ${ok}${fail ? `, ${fail} failed` : ''}`, fail ? 'error' : 'success');
            setShowBulkInvite(false);
            fetchAll();
          }}
        />
      )}

      {selectedIds.size > 0 && (
        <BulkActionBar
          count={selectedIds.size}
          totalUsers={users.length}
          busy={bulkBusy}
          tenants={tenants}
          onApply={runBulkApplyRoles}
          onDelete={() => setPendingBulkDelete(true)}
          onClear={clearSelection}
          onSelectAll={toggleSelectAll}
        />
      )}


      {showTenantForm && (
        <TenantForm
          isMobile={isMobile}
          onCancel={() => setShowTenantForm(false)}
          onSave={async (slug, display_name) => {
            try {
              await callApi({ action: 'create_tenant', slug, display_name });
              addToast('Tenant created', 'success');
              setShowTenantForm(false);
              fetchAll();
            } catch (err: any) { addToast(err.message, 'error'); }
          }}
        />
      )}

      {(showCreateForm || editingUser) && (
        <UserForm
          user={editingUser}
          tenants={tenants}
          courses={courses}
          topics={topics}
          isMobile={isMobile}
          onCancel={() => { setShowCreateForm(false); setEditingUser(null); }}
          onSave={async (formData) => {
            try {
              const scope = formData._scope as { courses: string[]; topics: string[] };
              delete formData._scope;
              let savedId: string | null = null;
              if (editingUser) {
                await callApi({ action: 'update', userId: editingUser.id, ...formData });
                savedId = editingUser.id;
                if (formData.access_code) {
                  setRecentCodeBanner({ email: formData.email || editingUser.email || editingUser.id, code: formData.access_code });
                }
                addToast('User updated', 'success');
              } else if (formData.action === 'invite') {
                const { action, ...rest } = formData;
                const res = await callApi({ action: 'invite', ...rest });
                savedId = res?.user?.id ?? null;
                if (formData.access_code) {
                  setRecentCodeBanner({ email: formData.email, code: formData.access_code });
                }
                addToast('User pre-provisioned', 'success');
              } else {
                const res = await callApi({ action: 'create', ...formData });
                savedId = res?.user?.id ?? null;
                if (formData.access_code) {
                  setRecentCodeBanner({ email: formData.email, code: formData.access_code });
                }
                addToast('User created', 'success');
              }
              if (savedId) await syncGrants(savedId, scope?.courses ?? [], scope?.topics ?? []);
              setShowCreateForm(false);
              setEditingUser(null);
              fetchAll();
            } catch (err: any) { addToast(err.message, 'error'); }
          }}
        />
      )}

      <ScrollArea className="flex-1">
        <div className="p-3 sm:p-4 space-y-2">
          {loading && users.length === 0 ? (
            <div className="flex items-center justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
          ) : users.length === 0 ? (
            <p className="text-center text-muted-foreground py-8">No users yet. Click "Add User" to create one.</p>
          ) : users.map(u => (
            <div key={u.id} className={cn(
              "flex items-center justify-between p-3 rounded-lg border bg-card/50 hover:bg-card transition-colors gap-2",
              selectedIds.has(u.id) ? "border-primary/50 ring-1 ring-primary/30" : "border-border"
            )}>
              <input
                type="checkbox"
                checked={selectedIds.has(u.id)}
                onChange={() => toggleSelect(u.id)}
                className="h-4 w-4 flex-shrink-0 accent-primary"
                aria-label={`Select ${u.email || u.id}`}
              />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-medium text-sm truncate">{u.email || '(no email)'}</span>
                  {u.is_super_admin && <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-primary/20 text-primary">SUPER</span>}
                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${u.has_access_code ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'bg-muted text-muted-foreground'}`}>
                    {u.has_access_code ? 'Code set' : 'No code'}
                  </span>
                  {u.access_expires_at && (() => {
                    const expMs = new Date(u.access_expires_at).getTime();
                    const isExpired = !Number.isNaN(expMs) && expMs <= Date.now();
                    return (
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${isExpired ? 'bg-destructive/15 text-destructive' : 'bg-sky-500/15 text-sky-600 dark:text-sky-400'}`}>
                        {isExpired ? 'Expired' : `Until ${new Date(u.access_expires_at).toLocaleDateString()}`}
                      </span>
                    );
                  })()}
                </div>
                {u.display_name && <div className="text-xs text-muted-foreground">{u.display_name}</div>}
                <div className="flex items-center gap-1 mt-1 flex-wrap">
                  {u.roles.map(r => <span key={r} className="px-1.5 py-0.5 rounded text-[10px] bg-muted text-muted-foreground">{r}</span>)}
                  {u.tenant_slug && <span className="px-1.5 py-0.5 rounded text-[10px] bg-accent/20 text-accent-foreground">@{u.tenant_slug}</span>}
                  {u.ai_credits_limit != null && <span className="px-1.5 py-0.5 rounded text-[10px] bg-muted text-muted-foreground">AI: {u.ai_credits_limit}</span>}
                  {u.allowed_course_ids?.length ? (
                    <span className="px-1.5 py-0.5 rounded text-[10px] bg-amber-500/15 text-amber-500">
                      {u.allowed_course_ids.length} course{u.allowed_course_ids.length === 1 ? '' : 's'}
                      {u.allowed_topic_ids?.length ? ` · ${u.allowed_topic_ids.length} topics` : ''}
                    </span>
                  ) : null}
                </div>
              </div>
              <div className="flex items-center gap-1 flex-shrink-0">
                <button
                  onClick={() => void quickRotateCode(u)}
                  title="Generate & rotate Access Code"
                  aria-label={`Rotate access code for ${u.email || u.id}`}
                  className="p-2 rounded hover:bg-muted min-h-[44px] min-w-[44px] flex items-center justify-center"
                >
                  <KeyRound className="h-4 w-4 text-primary" />
                </button>
                <button onClick={() => { setEditingUser(u); setShowCreateForm(false); }} title="Edit user" className="p-2 rounded hover:bg-muted min-h-[44px] min-w-[44px] flex items-center justify-center"><Edit2 className="h-4 w-4 text-muted-foreground" /></button>
                <button onClick={() => setPendingDelete({ id: u.id, email: u.email || u.id })} title="Delete user" className="p-2 rounded hover:bg-destructive/10 min-h-[44px] min-w-[44px] flex items-center justify-center"><Trash2 className="h-4 w-4 text-destructive" /></button>
              </div>
            </div>
          ))}
        </div>
      </ScrollArea>

      <ConfirmDialog
        open={!!pendingDelete}
        onOpenChange={(o) => !o && setPendingDelete(null)}
        description={`Delete user "${pendingDelete?.email}"? This permanently removes their account and access.`}
        confirmLabel="Delete"
        variant="destructive"
        onConfirm={confirmDelete}
      />
      <ConfirmDialog
        open={pendingBulkDelete}
        onOpenChange={(o) => !o && setPendingBulkDelete(false)}
        description={`Permanently delete ${selectedIds.size} selected user${selectedIds.size === 1 ? '' : 's'}? This cannot be undone.`}
        confirmLabel="Delete all"
        variant="destructive"
        onConfirm={runBulkDelete}
      />
    </div>
  );
}

const BULK_ROLES = ['editor', 'media', 'presenter', 'podcast', 'uploader'];

function BulkActionBar({ count, totalUsers, busy, tenants, onApply, onDelete, onClear, onSelectAll }: {
  count: number; totalUsers: number; busy: boolean; tenants: Tenant[];
  onApply: (roles: string[], tenantId: string | null) => Promise<void>;
  onDelete: () => void; onClear: () => void; onSelectAll: () => void;
}) {
  const [roles, setRoles] = useState<string[]>([]);
  const [tenantId, setTenantId] = useState<string>('');
  const toggle = (r: string) => setRoles(p => p.includes(r) ? p.filter(x => x !== r) : [...p, r]);
  return (
    <div className="border-b border-border bg-primary/5 px-3 sm:px-4 py-2 flex items-center gap-2 text-xs overflow-x-auto whitespace-nowrap sm:flex-wrap sm:whitespace-normal">
      <span className="font-medium">{count} selected</span>
      <button onClick={onSelectAll} className="underline text-primary">
        {count === totalUsers ? 'Clear all' : 'Select all'}
      </button>
      <span className="text-muted-foreground">·</span>
      <span className="text-muted-foreground">Apply roles:</span>
      <div className="flex gap-1 sm:flex-wrap">
        {BULK_ROLES.map(r => (
          <button key={r} type="button" onClick={() => toggle(r)}
            className={cn('px-2 py-1 rounded text-[11px]', roles.includes(r) ? 'bg-primary text-primary-foreground' : 'bg-muted')}>
            {r}
          </button>
        ))}
      </div>
      <select value={tenantId} onChange={e => setTenantId(e.target.value)}
        className="px-2 py-1 rounded bg-background border border-border text-[11px]">
        <option value="">— Keep tenant —</option>
        {tenants.map(t => <option key={t.id} value={t.id}>{t.slug}</option>)}
      </select>
      <button disabled={busy || roles.length === 0} onClick={() => onApply(roles, tenantId || null)}
        className="px-2.5 py-1 rounded bg-primary text-primary-foreground disabled:opacity-50">
        {busy ? '...' : 'Apply'}
      </button>
      <button disabled={busy} onClick={onDelete}
        className="px-2.5 py-1 rounded bg-destructive/10 text-destructive">
        Delete selected
      </button>
      <button onClick={onClear} className="sm:ml-auto text-muted-foreground hover:text-foreground">Clear</button>
    </div>
  );
}

function BulkInviteForm({ tenants, isMobile, onCancel, onSubmit }: {
  tenants: Tenant[]; isMobile: boolean; onCancel: () => void;
  onSubmit: (data: { emails: string[]; tenant_id: string | null; roles: string[] }) => Promise<void>;
}) {
  const [raw, setRaw] = useState('');
  const [tenantId, setTenantId] = useState('');
  const [roles, setRoles] = useState<string[]>(['presenter']);
  const [busy, setBusy] = useState(false);
  const toggle = (r: string) => setRoles(p => p.includes(r) ? p.filter(x => x !== r) : [...p, r]);
  const emails = raw.split(/[\s,;]+/).map(s => s.trim()).filter(s => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s));
  return (
    <form className="border-b border-border p-3 sm:p-4 bg-muted/30 space-y-3" onSubmit={async (e) => {
      e.preventDefault();
      if (emails.length === 0) return;
      setBusy(true);
      await onSubmit({ emails, tenant_id: tenantId || null, roles });
      setBusy(false);
    }}>
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">Invite many users</h3>
        <button type="button" onClick={onCancel} className="p-2 rounded hover:bg-muted"><X className="h-4 w-4" /></button>
      </div>
      <textarea
        value={raw}
        onChange={e => setRaw(e.target.value)}
        rows={4}
        placeholder="alice@acme.com, bob@acme.com&#10;carol@acme.com"
        className="w-full px-3 py-2 rounded-md bg-background border border-border text-sm font-mono"
      />
      <p className="text-xs text-muted-foreground">{emails.length} valid email{emails.length === 1 ? '' : 's'} detected</p>
      <div className={cn('grid gap-3', isMobile ? 'grid-cols-1' : 'grid-cols-2')}>
        <div>
          <label className="text-xs font-medium text-muted-foreground">Tenant</label>
          <select value={tenantId} onChange={e => setTenantId(e.target.value)}
            className="w-full px-3 py-2 rounded-md bg-background border border-border text-sm min-h-[44px]">
            <option value="">— None —</option>
            {tenants.map(t => <option key={t.id} value={t.id}>{t.display_name} ({t.slug})</option>)}
          </select>
        </div>
        <div>
          <label className="text-xs font-medium text-muted-foreground">Roles</label>
          <div className="flex flex-wrap gap-1 mt-1">
            {BULK_ROLES.map(r => (
              <button key={r} type="button" onClick={() => toggle(r)}
                className={cn('px-2 py-1 rounded text-[11px]', roles.includes(r) ? 'bg-primary text-primary-foreground' : 'bg-muted')}>
                {r}
              </button>
            ))}
          </div>
        </div>
      </div>
      <button type="submit" disabled={busy || emails.length === 0}
        className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium disabled:opacity-50 min-h-[44px]">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
        Send {emails.length} invite{emails.length === 1 ? '' : 's'}
      </button>
    </form>
  );
}

function TenantForm({ isMobile, onSave, onCancel }: { isMobile: boolean; onSave: (slug: string, display_name: string) => Promise<void>; onCancel: () => void }) {
  const [slug, setSlug] = useState('');
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  return (
    <form onSubmit={async (e) => { e.preventDefault(); setSaving(true); await onSave(slug, name); setSaving(false); }}
      className="border-b border-border p-3 sm:p-4 bg-muted/30 space-y-3">
      <div className="flex items-center justify-between"><h3 className="text-sm font-semibold">Create Tenant</h3>
        <button type="button" onClick={onCancel} className="p-2 rounded hover:bg-muted"><X className="h-4 w-4" /></button>
      </div>
      <div className={cn('grid gap-3', isMobile ? 'grid-cols-1' : 'grid-cols-2')}>
        <div><label className="text-xs font-medium text-muted-foreground">Slug *</label>
          <input required value={slug} onChange={e => setSlug(e.target.value)} placeholder="acme" className="w-full px-3 py-2 rounded-md bg-background border border-border text-sm min-h-[44px]" /></div>
        <div><label className="text-xs font-medium text-muted-foreground">Display Name *</label>
          <input required value={name} onChange={e => setName(e.target.value)} placeholder="Acme Corp" className="w-full px-3 py-2 rounded-md bg-background border border-border text-sm min-h-[44px]" /></div>
      </div>
      <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium disabled:opacity-50 min-h-[44px] flex items-center gap-2">
        {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Create
      </button>
    </form>
  );
}

function UserForm({ user, tenants, courses, topics, onSave, onCancel, isMobile }: {
  user: UserRecord | null; tenants: Tenant[]; courses: CourseLite[]; topics: TopicLite[];
  onSave: (data: any) => Promise<void>; onCancel: () => void; isMobile: boolean;
}) {
  const [form, setForm] = useState({
    email: user?.email || '',
    access_code: '',
    access_expires_at: user?.access_expires_at ? user.access_expires_at.slice(0, 10) : '',
    display_name: user?.display_name || '',
    tenant_id: user?.tenant_id || '',
    roles: user?.roles || ['presenter'],
    is_super_admin: user?.is_super_admin || false,
    ai_credits_limit: user?.ai_credits_limit?.toString() || '',
  });
  // Access scope: empty allow-lists mean "everything the tenant can see".
  const [scopeRestricted, setScopeRestricted] = useState<boolean>(
    !!(user?.allowed_course_ids?.length || user?.allowed_topic_ids?.length),
  );
  const [scopeCourses, setScopeCourses] = useState<string[]>(user?.allowed_course_ids ?? []);
  const [scopeTopics, setScopeTopics] = useState<string[]>(user?.allowed_topic_ids ?? []);
  const [scopeSearch, setScopeSearch] = useState('');
  const [expandedCourse, setExpandedCourse] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const { addToast } = useToastContext();

  const toggleRole = (role: string) => setForm(p => ({ ...p, roles: p.roles.includes(role) ? p.roles.filter(r => r !== role) : [...p.roles, role] }));

  const generateClientCode = () => {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    let out = '';
    for (let i = 0; i < 8; i++) out += alphabet[bytes[i] % alphabet.length];
    setForm(p => ({ ...p, access_code: `KD-${out.slice(0, 4)}-${out.slice(4)}` }));
  };

  const applyExpiryPreset = (days: number | null) => {
    if (days === null) {
      setForm(p => ({ ...p, access_expires_at: '' }));
      return;
    }
    const dt = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    setForm(p => ({ ...p, access_expires_at: dt }));
  };

  const toggleScopeCourse = (id: string) => setScopeCourses(p => {
    if (p.includes(id)) {
      // Dropping a course also drops any topic-level picks under it.
      setScopeTopics(t => t.filter(tid => topics.find(x => x.id === tid)?.course_id !== id));
      return p.filter(c => c !== id);
    }
    return [...p, id];
  });
  const toggleScopeTopic = (id: string) => setScopeTopics(p => p.includes(id) ? p.filter(t => t !== id) : [...p, id]);

  const visibleCourses = courses.filter(c =>
    !scopeSearch.trim() || c.title.toLowerCase().includes(scopeSearch.trim().toLowerCase()));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.access_code.trim() && form.access_code.trim().length < 6) {
      addToast('Access code must be at least 6 characters', 'error');
      return;
    }
    if (scopeRestricted && scopeCourses.length === 0) { addToast('Select at least one course, or switch back to full access', 'error'); return; }
    setSaving(true);
    const allowedCourses = scopeRestricted ? scopeCourses : [];
    const allowedTopics = scopeRestricted ? scopeTopics : [];
    const expiryIso = form.access_expires_at
      ? new Date(`${form.access_expires_at}T23:59:59.000Z`).toISOString()
      : null;
    const payload: any = {
      email: form.email,
      display_name: form.display_name || null,
      tenant_id: form.tenant_id || null,
      roles: form.roles,
      is_super_admin: form.is_super_admin,
      ai_credits_limit: form.ai_credits_limit ? parseInt(form.ai_credits_limit, 10) : null,
      allowed_course_ids: allowedCourses.length ? allowedCourses : null,
      allowed_topic_ids: allowedTopics.length ? allowedTopics : null,
      access_expires_at: expiryIso,
      _scope: { courses: allowedCourses, topics: allowedTopics },
    };
    if (form.access_code.trim()) {
      payload.access_code = form.access_code.trim();
    }
    if (!user && !form.access_code.trim()) {
      payload.action = 'invite';
    }
    await onSave(payload);
    setSaving(false);
  };

  return (
    <div className="border-b border-border p-3 sm:p-4 bg-muted/30 max-h-[65vh] overflow-y-auto">
      <form onSubmit={submit} className={cn('space-y-3', isMobile ? 'max-w-full' : 'max-w-xl')}>
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-sm font-semibold">{user ? 'Edit User & Access Code' : 'Create / Pre-Provision User'}</h3>
          <button type="button" onClick={onCancel} className="p-2 rounded hover:bg-muted min-h-[44px] min-w-[44px] flex items-center justify-center"><X className="h-4 w-4" /></button>
        </div>

        <div className={cn('grid gap-3', isMobile ? 'grid-cols-1' : 'grid-cols-2')}>
          <div><label className="text-xs font-medium text-muted-foreground">Email *</label>
            <input type="email" required value={form.email} onChange={e => setForm(p => ({ ...p, email: e.target.value }))}
              className="w-full px-3 py-2 rounded-md bg-background border border-border text-sm min-h-[44px]" /></div>
          <div>
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-muted-foreground">
                {user ? (user.has_access_code ? 'Change Access Code (optional)' : 'Set Access Code (optional)') : 'Access Code (optional)'}
              </label>
              <button
                type="button"
                onClick={generateClientCode}
                className="text-[11px] text-primary hover:underline inline-flex items-center gap-1"
              >
                <Sparkles className="h-3 w-3" /> Generate
              </button>
            </div>
            <input
              type="text"
              autoComplete="off"
              value={form.access_code}
              onChange={e => setForm(p => ({ ...p, access_code: e.target.value }))}
              placeholder={user?.has_access_code ? 'Leave blank to keep existing code' : 'e.g. KD-XXXX-XXXX (min 6 chars)'}
              className="w-full px-3 py-2 rounded-md bg-background border border-border text-sm font-mono min-h-[44px]"
            />
            <p className="text-[10px] text-muted-foreground mt-1">
              {user?.is_super_admin
                ? 'For Master Admin: acts as a 2nd-factor unlock code after Google Sign-In.'
                : 'Changing an access code immediately signs out old Access Code sessions.'}
            </p>
          </div>
        </div>

        <div className="rounded-lg border border-border bg-background/60 p-3 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <CalendarClock className="h-3.5 w-3.5" />
            <span>Access Duration / Expiry</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { label: 'Unlimited', days: null },
              { label: '7d', days: 7 },
              { label: '30d', days: 30 },
              { label: '90d', days: 90 },
              { label: '1y', days: 365 },
            ].map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => applyExpiryPreset(p.days)}
                className={cn(
                  'px-2.5 py-1 rounded text-[11px] font-medium',
                  p.days === null && !form.access_expires_at
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-muted text-muted-foreground hover:text-foreground',
                )}
              >
                {p.label}
              </button>
            ))}
            <input
              type="date"
              value={form.access_expires_at}
              onChange={(e) => setForm(p => ({ ...p, access_expires_at: e.target.value }))}
              aria-label="Access expiry date"
              className="px-2.5 py-1 rounded bg-background border border-border text-xs"
            />
          </div>
        </div>

        <div className={cn('grid gap-3', isMobile ? 'grid-cols-1' : 'grid-cols-2')}>
          <div><label className="text-xs font-medium text-muted-foreground">Display Name</label>
            <input value={form.display_name} onChange={e => setForm(p => ({ ...p, display_name: e.target.value }))}
              className="w-full px-3 py-2 rounded-md bg-background border border-border text-sm min-h-[44px]" /></div>
          <div><label className="text-xs font-medium text-muted-foreground">Tenant</label>
            <select value={form.tenant_id} onChange={e => setForm(p => ({ ...p, tenant_id: e.target.value }))}
              className="w-full px-3 py-2 rounded-md bg-background border border-border text-sm min-h-[44px]">
              <option value="">— None —</option>
              {tenants.map(t => <option key={t.id} value={t.id}>{t.display_name} ({t.slug})</option>)}
            </select></div>
        </div>

        <div>
          <label className="text-xs font-medium text-muted-foreground">Roles</label>
          <div className="flex flex-wrap gap-1.5 mt-1">
            {ROLE_OPTIONS.map(role => (
              <button key={role} type="button" onClick={() => toggleRole(role)}
                className={cn('px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors min-h-[36px]',
                  form.roles.includes(role) ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:bg-muted/80')}>
                {role}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-lg border border-border bg-background/60 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-medium text-muted-foreground">Access scope</label>
            <div className="flex rounded-md overflow-hidden border border-border text-[11px]">
              <button type="button" onClick={() => setScopeRestricted(false)}
                className={cn('px-2.5 py-1.5', !scopeRestricted ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground')}>
                All courses
              </button>
              <button type="button" onClick={() => setScopeRestricted(true)}
                className={cn('px-2.5 py-1.5', scopeRestricted ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground')}>
                Selected only
              </button>
            </div>
          </div>
          {!scopeRestricted ? (
            <p className="text-[11px] text-muted-foreground">
              This user can open every course their tenant has access to.
            </p>
          ) : (
            <>
              <input
                value={scopeSearch}
                onChange={e => setScopeSearch(e.target.value)}
                placeholder="Search courses…"
                className="w-full px-3 py-2 rounded-md bg-background border border-border text-sm min-h-[40px]"
              />
              <div className="max-h-56 overflow-y-auto rounded-md border border-border divide-y divide-border/60">
                {visibleCourses.length === 0 && (
                  <p className="px-3 py-3 text-[11px] text-muted-foreground">No courses match.</p>
                )}
                {visibleCourses.map(c => {
                  const picked = scopeCourses.includes(c.id);
                  const courseTopics = topics.filter(t => t.course_id === c.id);
                  const open = expandedCourse === c.id;
                  return (
                    <div key={c.id}>
                      <div className="flex items-center gap-2 px-2 py-2">
                        <input type="checkbox" checked={picked} onChange={() => toggleScopeCourse(c.id)} className="h-4 w-4" />
                        <span className="flex-1 text-xs truncate" title={c.title}>{c.title}</span>
                        {picked && courseTopics.length > 0 && (
                          <button type="button" onClick={() => setExpandedCourse(open ? null : c.id)}
                            className="text-[10px] text-primary underline shrink-0">
                            {open ? 'hide topics' : `topics (${scopeTopics.filter(t => courseTopics.some(ct => ct.id === t)).length || 'all'})`}
                          </button>
                        )}
                      </div>
                      {picked && open && (
                        <div className="pl-8 pr-2 pb-2 space-y-1">
                          <p className="text-[10px] text-muted-foreground">Leave all unchecked to allow every topic in this course.</p>
                          {courseTopics.map(t => (
                            <label key={t.id} className="flex items-center gap-2 text-[11px]">
                              <input type="checkbox" checked={scopeTopics.includes(t.id)} onChange={() => toggleScopeTopic(t.id)} className="h-3.5 w-3.5" />
                              <span className="truncate" title={t.title}>{t.title}</span>
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              <p className="text-[11px] text-muted-foreground">
                {scopeCourses.length} course{scopeCourses.length === 1 ? '' : 's'} selected
                {scopeTopics.length > 0 ? ` · ${scopeTopics.length} topic${scopeTopics.length === 1 ? '' : 's'}` : ''}
              </p>
            </>
          )}
        </div>

        <div className={cn('grid gap-3', isMobile ? 'grid-cols-1' : 'grid-cols-2')}>
          <div>
            <label className="text-xs font-medium text-muted-foreground">AI Credits Limit</label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={0}
                value={form.ai_credits_limit}
                onChange={e => setForm(p => ({ ...p, ai_credits_limit: e.target.value }))}
                placeholder="Unlimited"
                disabled={form.ai_credits_limit === ''}
                className="flex-1 px-3 py-2 rounded-md bg-background border border-border text-sm min-h-[44px] disabled:opacity-60"
              />
              <label className="flex items-center gap-1.5 text-xs whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={form.ai_credits_limit === ''}
                  onChange={e => setForm(p => ({ ...p, ai_credits_limit: e.target.checked ? '' : '100' }))}
                  className="h-4 w-4"
                />
                Unlimited
              </label>
            </div>
            <p className="text-[10px] text-muted-foreground mt-1">AI requests per calendar month. Resets on the 1st.</p>
          </div>
          <div className="flex items-end">
            <label className="flex items-center gap-2 min-h-[44px]">
              <input type="checkbox" checked={form.is_super_admin} onChange={e => setForm(p => ({ ...p, is_super_admin: e.target.checked }))} className="h-4 w-4" />
              <span className="text-xs font-medium">Super Admin</span>
            </label>
          </div>
        </div>

        <div className="flex gap-2 pt-2">
          <button type="submit" disabled={saving} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium disabled:opacity-50 min-h-[44px]">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {user ? 'Update' : 'Create'}
          </button>
          <button type="button" onClick={onCancel} className="px-4 py-2 rounded-lg bg-muted text-sm min-h-[44px]">Cancel</button>
        </div>
      </form>
    </div>
  );
}
