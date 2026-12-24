/**
 * AccessRequestsPanel — super-admin inbox for public /request-access sign-ups.
 * Supports rich approval grants: tenant(s), module roles, course/topic/album
 * content scope, duration-wise expiry, and auto-generated or custom Access Codes.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useToastContext } from '@/hooks/useToast.tsx';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import {
  Inbox,
  Check,
  X,
  RefreshCw,
  ShieldCheck,
  MailCheck,
  Copy,
  CheckCircle2,
  KeyRound,
  CalendarClock,
  Loader2,
} from 'lucide-react';

interface AccessRequest {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  designation: string | null;
  mobile: string | null;
  address: string | null;
  pin_code: string | null;
  status: 'pending_otp' | 'pending_review' | 'approved' | 'denied' | 'expired';
  verification_method?: 'google_verified' | 'email_form' | null;
  mx_verified?: boolean | null;
  reviewer_notes: string | null;
  verified_at: string | null;
  created_at: string;
}

interface TenantLite {
  id: string;
  slug: string;
  display_name: string;
}

interface CourseLite {
  id: string;
  title: string;
}

interface TopicLite {
  id: string;
  title: string;
  course_id: string;
}

interface AlbumLite {
  id: string;
  name: string;
}

interface ApprovedCredentials {
  name: string;
  email: string;
  accessCode: string;
  expiresAt: string | null;
}

const ROLE_OPTIONS = ['presenter', 'podcast', 'media', 'editor', 'uploader'] as const;

const DURATION_PRESETS: Array<{ label: string; days: number | null }> = [
  { label: 'Unlimited', days: null },
  { label: '7 days', days: 7 },
  { label: '30 days', days: 30 },
  { label: '90 days', days: 90 },
  { label: '180 days', days: 180 },
  { label: '1 year', days: 365 },
];

function computeExpiryIso(presetDays: number | null, customDate: string): string | null {
  if (customDate) {
    const d = new Date(`${customDate}T23:59:59.000Z`);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (presetDays == null) return null;
  return new Date(Date.now() + presetDays * 24 * 60 * 60 * 1000).toISOString();
}

export function AccessRequestsPanel() {
  const { addToast } = useToastContext();
  const [rows, setRows] = useState<AccessRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Catalog for the rich Approve & Grant Access modal
  const [tenants, setTenants] = useState<TenantLite[]>([]);
  const [courses, setCourses] = useState<CourseLite[]>([]);
  const [topics, setTopics] = useState<TopicLite[]>([]);
  const [albums, setAlbums] = useState<AlbumLite[]>([]);

  const [approvingReq, setApprovingReq] = useState<AccessRequest | null>(null);
  const [issuedCredentials, setIssuedCredentials] = useState<ApprovedCredentials | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await (supabase as any)
      .from('access_requests')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200);
    if (error) addToast(error.message, 'error');
    setRows((data ?? []) as AccessRequest[]);
    setLoading(false);
  }, [addToast]);

  const loadCatalog = useCallback(async () => {
    const [{ data: tData }, { data: cData }, { data: tpData }, { data: aData }] = await Promise.all([
      supabase.functions.invoke('manage-users', { body: { action: 'list_tenants' } }),
      supabase.from('courses').select('id,title').eq('is_deleted', false).order('title').limit(500),
      supabase.from('topics').select('id,title,course_id').eq('is_deleted', false).order('title').limit(2000),
      supabase.from('albums').select('id,name').order('name').limit(500),
    ]);
    setTenants((tData?.tenants ?? []) as TenantLite[]);
    setCourses((cData ?? []) as CourseLite[]);
    setTopics((tpData ?? []) as TopicLite[]);
    setAlbums((aData ?? []) as AlbumLite[]);
  }, []);

  useEffect(() => {
    void load();
    void loadCatalog();
  }, [load, loadCatalog]);

  // Live SSE updates when new external requests arrive
  useEffect(() => {
    const channel = supabase
      .channel('access-requests-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'access_requests' }, () => {
        void load();
      })
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [load]);

  const denyRequest = async (id: string) => {
    setBusyId(id);
    const { data: userRes } = await supabase.auth.getUser();
    const { error } = await (supabase as any)
      .from('access_requests')
      .update({
        status: 'denied',
        reviewer_id: userRes.user?.id ?? null,
        reviewed_at: new Date().toISOString(),
      })
      .eq('id', id);
    setBusyId(null);
    if (error) {
      addToast(error.message, 'error');
      return;
    }
    addToast('Request denied', 'success');
    void load();
  };

  const copyCredentials = async (creds: ApprovedCredentials) => {
    const expiryLine = creds.expiresAt
      ? `Valid until: ${new Date(creds.expiresAt).toLocaleDateString()}`
      : 'Valid until: Unlimited';
    const text = [
      `inKD Access Approved for ${creds.name}`,
      `Sign-in URL: ${window.location.origin}/`,
      `Email: ${creds.email}`,
      `Access Code: ${creds.accessCode}`,
      expiryLine,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      addToast('Access credentials copied to clipboard', 'success');
      setTimeout(() => setCopied(false), 2500);
    } catch {
      addToast('Could not copy automatically — please select and copy the code.', 'error');
    }
  };

  const pending = rows.filter((r) => r.status === 'pending_review' || r.status === 'pending_otp');
  const resolved = rows.filter((r) => !['pending_review', 'pending_otp'].includes(r.status));

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
          Access requests
        </h2>
        <button onClick={load} className="text-xs flex items-center gap-1.5 hover:underline">
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {issuedCredentials && (
        <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 font-semibold text-sm">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>Access Granted — Share Credentials Once</span>
            </div>
            <button
              type="button"
              onClick={() => setIssuedCredentials(null)}
              className="p-1 rounded hover:bg-muted text-muted-foreground"
              aria-label="Dismiss credentials banner"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <p className="text-xs text-muted-foreground">
            For security, this Access Code is only shown once. Copy and send it to{' '}
            <span className="font-medium text-foreground">{issuedCredentials.name}</span>. You can rotate it anytime in User Management.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 rounded-xl bg-background/80 border border-border/60 p-3 text-xs">
            <div>
              <span className="text-muted-foreground block">Email</span>
              <span className="font-mono font-medium break-all">{issuedCredentials.email}</span>
            </div>
            <div>
              <span className="text-muted-foreground block">Access Code</span>
              <span className="font-mono font-bold text-primary text-sm tracking-wider">
                {issuedCredentials.accessCode}
              </span>
            </div>
            <div>
              <span className="text-muted-foreground block">Access Duration</span>
              <span className="font-medium">
                {issuedCredentials.expiresAt
                  ? `Until ${new Date(issuedCredentials.expiresAt).toLocaleDateString()}`
                  : 'Unlimited'}
              </span>
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => void copyCredentials(issuedCredentials)}
              className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-medium inline-flex items-center gap-1.5 hover:opacity-90"
            >
              <Copy className="h-3.5 w-3.5" />
              {copied ? 'Copied!' : 'Copy Credentials'}
            </button>
          </div>
        </div>
      )}

      {rows.length === 0 && !loading && (
        <div className="rounded-2xl border border-border/40 bg-card p-8 text-center text-sm text-muted-foreground">
          <Inbox className="h-8 w-8 mx-auto mb-2 opacity-50" />
          No requests yet. External users can apply at <code>/request-access</code>.
        </div>
      )}

      {pending.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-medium text-primary">Pending ({pending.length})</div>
          {pending.map((r) => (
            <RequestRow
              key={r.id}
              r={r}
              busy={busyId === r.id}
              onApprove={() => setApprovingReq(r)}
              onDeny={() => void denyRequest(r.id)}
            />
          ))}
        </div>
      )}

      {resolved.length > 0 && (
        <details className="rounded-2xl border border-border/40 bg-card">
          <summary className="cursor-pointer px-4 py-3 text-sm font-medium">Resolved ({resolved.length})</summary>
          <div className="px-2 pb-2 space-y-2">
            {resolved.map((r) => (
              <RequestRow key={r.id} r={r} busy={false} readOnly />
            ))}
          </div>
        </details>
      )}

      {approvingReq && (
        <ApproveRequestDialog
          request={approvingReq}
          tenants={tenants}
          courses={courses}
          topics={topics}
          albums={albums}
          onClose={() => setApprovingReq(null)}
          onApproved={(creds) => {
            setApprovingReq(null);
            setIssuedCredentials(creds);
            setCopied(false);
            addToast(`Approved ${creds.email} and issued Access Code`, 'success');
            void load();
          }}
        />
      )}
    </section>
  );
}

function ApproveRequestDialog({
  request,
  tenants,
  courses,
  topics,
  albums,
  onClose,
  onApproved,
}: {
  request: AccessRequest;
  tenants: TenantLite[];
  courses: CourseLite[];
  topics: TopicLite[];
  albums: AlbumLite[];
  onClose: () => void;
  onApproved: (creds: ApprovedCredentials) => void;
}) {
  const { addToast } = useToastContext();
  const [tenantId, setTenantId] = useState<string>(tenants[0]?.id ?? '');
  const [extraTenantIds, setExtraTenantIds] = useState<string[]>([]);
  const [roles, setRoles] = useState<string[]>(['presenter', 'podcast']);

  // Content scope
  const [scopeMode, setScopeMode] = useState<'all' | 'selected'>('all');
  const [selectedCourses, setSelectedCourses] = useState<string[]>([]);
  const [selectedTopics, setSelectedTopics] = useState<string[]>([]);
  const [selectedAlbums, setSelectedAlbums] = useState<string[]>([]);
  const [courseSearch, setCourseSearch] = useState('');
  const [expandedCourse, setExpandedCourse] = useState<string | null>(null);

  // Duration
  const [durationDays, setDurationDays] = useState<number | null>(90);
  const [customDate, setCustomDate] = useState('');

  // Access code
  const [codeMode, setCodeMode] = useState<'auto' | 'custom'>('auto');
  const [customCode, setCustomCode] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const toggleRole = (role: string) =>
    setRoles((prev) => (prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]));

  const toggleExtraTenant = (id: string) =>
    setExtraTenantIds((prev) => (prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id]));

  const toggleCourse = (id: string) =>
    setSelectedCourses((prev) => {
      if (prev.includes(id)) {
        setSelectedTopics((ts) => ts.filter((tid) => topics.find((x) => x.id === tid)?.course_id !== id));
        return prev.filter((c) => c !== id);
      }
      return [...prev, id];
    });

  const toggleTopic = (id: string) =>
    setSelectedTopics((prev) => (prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id]));

  const toggleAlbum = (id: string) =>
    setSelectedAlbums((prev) => (prev.includes(id) ? prev.filter((a) => a !== id) : [...prev, id]));

  const filteredCourses = useMemo(
    () =>
      courses.filter(
        (c) => !courseSearch.trim() || c.title.toLowerCase().includes(courseSearch.trim().toLowerCase()),
      ),
    [courses, courseSearch],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (roles.length === 0) {
      addToast('Select at least one module role', 'error');
      return;
    }
    if (codeMode === 'custom' && customCode.trim().length < 6) {
      addToast('Custom access code must be at least 6 characters', 'error');
      return;
    }
    if (scopeMode === 'selected' && selectedCourses.length === 0 && selectedAlbums.length === 0) {
      addToast('Select at least one course or album, or switch to All tenant content', 'error');
      return;
    }

    setSubmitting(true);
    const expiresAt = computeExpiryIso(durationDays, customDate);
    const { data, error } = await supabase.functions.invoke('manage-users', {
      body: {
        action: 'approve_request',
        requestId: request.id,
        tenant_id: tenantId || null,
        extra_tenant_ids: extraTenantIds.filter((t) => t !== tenantId),
        roles,
        allowed_course_ids: scopeMode === 'selected' && selectedCourses.length > 0 ? selectedCourses : null,
        allowed_topic_ids: scopeMode === 'selected' && selectedTopics.length > 0 ? selectedTopics : null,
        album_ids: scopeMode === 'selected' ? selectedAlbums : [],
        access_expires_at: expiresAt,
        access_code: codeMode === 'custom' ? customCode.trim() : null,
        reviewer_notes: notes.trim() || null,
      },
    });
    setSubmitting(false);

    if (error || !data?.ok) {
      addToast(error?.message || data?.error || 'Failed to approve request', 'error');
      return;
    }

    onApproved({
      name: `${request.first_name} ${request.last_name}`.trim(),
      email: data.email || request.email,
      accessCode: data.accessCode,
      expiresAt: data.access_expires_at ?? null,
    });
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Approve & Grant Access</DialogTitle>
          <DialogDescription>
            Configure tenant scope, module roles, content visibility, access duration, and Access Code for{' '}
            <span className="font-medium text-foreground">
              {request.first_name} {request.last_name}
            </span>{' '}
            ({request.email}).
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-2">
          {/* Tenant assignment */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-muted-foreground block mb-1">Primary Tenant</label>
              <select
                value={tenantId}
                onChange={(e) => setTenantId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm min-h-[40px]"
              >
                <option value="">— No primary tenant —</option>
                {tenants.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.display_name} (@{t.slug})
                  </option>
                ))}
              </select>
            </div>

            {tenants.length > 1 && (
              <div>
                <label className="text-xs font-medium text-muted-foreground block mb-1">
                  Additional Shared Tenants (optional)
                </label>
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto p-2 rounded-lg border border-border bg-muted/30">
                  {tenants
                    .filter((t) => t.id !== tenantId)
                    .map((t) => {
                      const active = extraTenantIds.includes(t.id);
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => toggleExtraTenant(t.id)}
                          className={cn(
                            'px-2 py-1 rounded text-[11px] font-medium transition-colors',
                            active ? 'bg-primary text-primary-foreground' : 'bg-background border border-border text-muted-foreground',
                          )}
                        >
                          @{t.slug}
                        </button>
                      );
                    })}
                </div>
              </div>
            )}
          </div>

          {/* Module Roles */}
          <div>
            <label className="text-xs font-medium text-muted-foreground block mb-1.5">Module Access Roles *</label>
            <div className="flex flex-wrap gap-1.5">
              {ROLE_OPTIONS.map((role) => (
                <button
                  key={role}
                  type="button"
                  onClick={() => toggleRole(role)}
                  className={cn(
                    'px-3 py-1.5 rounded-lg text-xs font-medium transition-colors',
                    roles.includes(role)
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted text-muted-foreground hover:bg-muted/80',
                  )}
                >
                  {role}
                </button>
              ))}
            </div>
          </div>

          {/* Duration */}
          <div className="rounded-xl border border-border bg-muted/20 p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <CalendarClock className="h-3.5 w-3.5" />
              <span>Access Duration</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {DURATION_PRESETS.map((p) => {
                const active = !customDate && durationDays === p.days;
                return (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => {
                      setDurationDays(p.days);
                      setCustomDate('');
                    }}
                    className={cn(
                      'px-2.5 py-1 rounded-md text-xs font-medium transition-colors',
                      active
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-background border border-border text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {p.label}
                  </button>
                );
              })}
              <input
                type="date"
                value={customDate}
                min={new Date().toISOString().slice(0, 10)}
                onChange={(e) => setCustomDate(e.target.value)}
                aria-label="Custom expiry date"
                className="px-2.5 py-1 rounded-md bg-background border border-border text-xs"
              />
            </div>
          </div>

          {/* Content Scope */}
          <div className="rounded-xl border border-border bg-muted/20 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-medium text-muted-foreground">Content Scope</label>
              <div className="flex rounded-md overflow-hidden border border-border text-[11px]">
                <button
                  type="button"
                  onClick={() => setScopeMode('all')}
                  className={cn(
                    'px-2.5 py-1',
                    scopeMode === 'all' ? 'bg-primary text-primary-foreground' : 'bg-background text-muted-foreground',
                  )}
                >
                  All tenant content
                </button>
                <button
                  type="button"
                  onClick={() => setScopeMode('selected')}
                  className={cn(
                    'px-2.5 py-1',
                    scopeMode === 'selected' ? 'bg-primary text-primary-foreground' : 'bg-background text-muted-foreground',
                  )}
                >
                  Selected courses / albums
                </button>
              </div>
            </div>

            {scopeMode === 'all' ? (
              <p className="text-[11px] text-muted-foreground">
                User will see all courses, topics, albums, and linked media available to their assigned tenant(s).
              </p>
            ) : (
              <div className="space-y-2.5">
                <input
                  value={courseSearch}
                  onChange={(e) => setCourseSearch(e.target.value)}
                  placeholder="Search courses..."
                  className="w-full px-3 py-1.5 rounded-md bg-background border border-border text-xs"
                />
                <div className="max-h-40 overflow-y-auto rounded-md border border-border bg-background divide-y divide-border/50">
                  {filteredCourses.length === 0 ? (
                    <p className="px-3 py-2 text-[11px] text-muted-foreground">No courses available.</p>
                  ) : (
                    filteredCourses.map((c) => {
                      const picked = selectedCourses.includes(c.id);
                      const courseTopics = topics.filter((t) => t.course_id === c.id);
                      const open = expandedCourse === c.id;
                      return (
                        <div key={c.id}>
                          <div className="flex items-center gap-2 px-2.5 py-1.5">
                            <input
                              type="checkbox"
                              checked={picked}
                              onChange={() => toggleCourse(c.id)}
                              className="h-3.5 w-3.5"
                            />
                            <span className="flex-1 text-xs truncate">{c.title}</span>
                            {picked && courseTopics.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setExpandedCourse(open ? null : c.id)}
                                className="text-[10px] text-primary underline shrink-0"
                              >
                                {open
                                  ? 'hide topics'
                                  : `topics (${selectedTopics.filter((tid) => courseTopics.some((ct) => ct.id === tid)).length || 'all'})`}
                              </button>
                            )}
                          </div>
                          {picked && open && (
                            <div className="pl-7 pr-2 pb-2 space-y-1">
                              {courseTopics.map((t) => (
                                <label key={t.id} className="flex items-center gap-2 text-[11px]">
                                  <input
                                    type="checkbox"
                                    checked={selectedTopics.includes(t.id)}
                                    onChange={() => toggleTopic(t.id)}
                                    className="h-3 w-3"
                                  />
                                  <span className="truncate">{t.title}</span>
                                </label>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>

                {albums.length > 0 && (
                  <div className="space-y-1">
                    <span className="text-[11px] font-medium text-muted-foreground">Albums (optional)</span>
                    <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto p-2 rounded-md border border-border bg-background">
                      {albums.map((a) => {
                        const active = selectedAlbums.includes(a.id);
                        return (
                          <button
                            key={a.id}
                            type="button"
                            onClick={() => toggleAlbum(a.id)}
                            className={cn(
                              'px-2 py-0.5 rounded text-[11px]',
                              active ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
                            )}
                          >
                            {a.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Access Code */}
          <div className="rounded-xl border border-border bg-muted/20 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <KeyRound className="h-3.5 w-3.5" />
                <span>Access Code</span>
              </div>
              <div className="flex rounded-md overflow-hidden border border-border text-[11px]">
                <button
                  type="button"
                  onClick={() => setCodeMode('auto')}
                  className={cn(
                    'px-2.5 py-1',
                    codeMode === 'auto' ? 'bg-primary text-primary-foreground' : 'bg-background text-muted-foreground',
                  )}
                >
                  Auto-generate
                </button>
                <button
                  type="button"
                  onClick={() => setCodeMode('custom')}
                  className={cn(
                    'px-2.5 py-1',
                    codeMode === 'custom' ? 'bg-primary text-primary-foreground' : 'bg-background text-muted-foreground',
                  )}
                >
                  Custom code
                </button>
              </div>
            </div>

            {codeMode === 'auto' ? (
              <p className="text-[11px] text-muted-foreground">
                A strong, unique code (e.g. <code>KD-XXXX-XXXX</code>) will be generated, securely hashed, and shown once for you to share.
              </p>
            ) : (
              <input
                type="text"
                value={customCode}
                onChange={(e) => setCustomCode(e.target.value)}
                minLength={6}
                maxLength={128}
                placeholder="Enter custom access code (min 6 characters)"
                autoComplete="off"
                className="w-full px-3 py-2 rounded-md bg-background border border-border text-sm font-mono"
              />
            )}
          </div>

          <div>
            <label className="text-xs font-medium text-muted-foreground block mb-1">Reviewer Notes (optional)</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Batch 2026 workshop attendee"
              maxLength={240}
              className="w-full px-3 py-2 rounded-lg bg-background border border-border text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-muted text-sm font-medium min-h-[40px]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium min-h-[40px] inline-flex items-center gap-2 disabled:opacity-50"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              Approve & Issue Access Code
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RequestRow({
  r,
  busy,
  onApprove,
  onDeny,
  readOnly,
}: {
  r: AccessRequest;
  busy: boolean;
  onApprove?: () => void;
  onDeny?: () => void;
  readOnly?: boolean;
}) {
  const badge =
    r.status === 'approved'
      ? 'bg-emerald-500/15 text-emerald-500'
      : r.status === 'denied'
        ? 'bg-destructive/15 text-destructive'
        : r.status === 'pending_otp'
          ? 'bg-amber-500/15 text-amber-500'
          : r.status === 'expired'
            ? 'bg-muted text-muted-foreground'
            : 'bg-primary/15 text-primary';

  return (
    <div className="rounded-xl border border-border/40 bg-background p-3 flex flex-wrap items-start gap-3">
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-medium text-sm">
            {r.first_name} {r.last_name}
          </span>
          <span className={`text-[10px] px-2 py-0.5 rounded-full uppercase tracking-wide ${badge}`}>
            {r.status.replace('_', ' ')}
          </span>
          {r.verification_method === 'google_verified' ? (
            <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-medium">
              <ShieldCheck className="h-3 w-3" /> Google Verified
            </span>
          ) : r.mx_verified ? (
            <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-600 dark:text-sky-400 font-medium">
              <MailCheck className="h-3 w-3" /> Domain Verified
            </span>
          ) : r.verified_at ? (
            <span className="text-[10px] text-emerald-500">OTP verified</span>
          ) : null}
        </div>
        <div className="text-xs text-muted-foreground truncate mt-0.5">
          {r.email}
          {r.mobile ? ` · ${r.mobile}` : ''}
          {r.designation ? ` · ${r.designation}` : ''}
        </div>
        {(r.address || r.pin_code) && (
          <div className="text-xs text-muted-foreground truncate">
            {[r.address, r.pin_code].filter(Boolean).join(' · ')}
          </div>
        )}
        {r.reviewer_notes && (
          <div className="text-[11px] text-muted-foreground italic mt-0.5">Note: {r.reviewer_notes}</div>
        )}
      </div>
      {!readOnly && (
        <div className="flex gap-1.5">
          <button
            onClick={onDeny}
            disabled={busy}
            className="px-2.5 py-1.5 rounded-lg text-xs border border-border/40 hover:bg-destructive/10 hover:text-destructive disabled:opacity-50 inline-flex items-center gap-1"
          >
            <X className="h-3 w-3" /> Deny
          </button>
          <button
            onClick={onApprove}
            disabled={busy}
            className="px-2.5 py-1.5 rounded-lg text-xs bg-primary text-primary-foreground disabled:opacity-50 inline-flex items-center gap-1"
          >
            <Check className="h-3 w-3" /> Approve & Grant
          </button>
        </div>
      )}
    </div>
  );
}