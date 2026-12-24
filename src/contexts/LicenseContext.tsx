/**
 * LicenseContext — native cloud auth shim.
 *
 * Preserves the legacy `useLicense()` API surface so the rest of the codebase
 * keeps working unchanged. Internally it derives identity from `supabase.auth`
 * plus the `profiles`, `user_roles`, and `tenants` tables.
 */
import { createContext, useContext, useState, useEffect, useCallback, useMemo, ReactNode } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { authFetch } from '@/lib/firebase';
import { setCurrentLicense, type LicenseData, type LicenseRole } from '@/lib/license';
import { getMeta, setMeta } from '@/lib/offline/db';
import {
  canWriteTenant as mirrorCanWriteTenant,
  canEditContent as mirrorCanEditContent,
  canManageMediaContent as mirrorCanManageMediaContent,
  readOnlyReason as mirrorReadOnlyReason,
  hasRoleIn as mirrorHasRoleIn,
  type PermissionIdentity,
} from '@/lib/permissions';
import type { Session, User } from '@supabase/supabase-js';

/** Snapshot of the resolved identity, cached so the app keeps working offline. */
interface CachedIdentity {
  userId: string;
  profile: ProfileRow | null;
  tenantSlug: string | null;
  /** Every tenant the user belongs to (`user_tenants`) — what write policies check. */
  tenantSlugs: string[];
  knownTenantSlugs: string[] | null;
  roles: LicenseRole[];
  rolesByTenant: Record<string, LicenseRole[]> | null;
  globalRoles: LicenseRole[];
  isSuperAdmin: boolean;
  scopes: string[] | null;
  savedAt: number;
}

const IDENTITY_CACHE_KEY = 'identity';


interface LicenseContextType {
  license: LicenseData | null;
  isLicenseValid: boolean;
  setLicense: (license: LicenseData, rawPassword?: string) => void;
  clearLicense: () => void;
  rawPassword: string | null;
  hasRole: (role: LicenseRole) => boolean;
  /** Client mirror of `can_write_tenant(auth.uid(), slug)`. See src/lib/permissions.ts. */
  canWriteTenant: (slug: string | null | undefined) => boolean;
  /** True when the user could actually author content owned by `adminName`. */
  canEditContent: (adminName?: string | null) => boolean;
  /** True when the user could actually manage media owned by `adminName`. */
  canManageMediaContent: (adminName?: string | null) => boolean;
  /** Reason a control is read-only, or null when it should be enabled. */
  readOnlyReason: (adminName?: string | null, kind?: 'edit' | 'media') => string | null;
  /** Every tenant slug the user belongs to (`user_tenants`). */
  tenantSlugs: string[];
  canAccessCourse: (courseId: string, courseName?: string) => boolean;
  canAccessTopic: (topicId: string, topicName?: string) => boolean;
  aiCreditsLimit: number | null;
  canEdit: boolean;
  canManageMedia: boolean;
  canPresent: boolean;
  canPodcast: boolean;
  canUpload: boolean;
  isUploaderOnly: boolean;
  isPresenterOnly: boolean;
  isPodcastOnly: boolean;
  adminName: string | null;
  defaultAdminName: string | null;
  isSuperAdmin: boolean;
  viewableAdmins: string[] | null;
  verifyPassword: (password: string) => Promise<boolean>;
  // Extras exposed for new auth screens / management:
  session: Session | null;
  user: User | null;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
  accessExpiresAt: string | null;
  /**
   * 'unknown'  — not resolved yet
   * 'loaded'   — freshly fetched from the server (authoritative)
   * 'cached'   — restored from the offline snapshot (server unreachable)
   * 'error'    — server unreachable and no snapshot available
   */
  identityStatus: 'unknown' | 'loaded' | 'cached' | 'error';
}


const LicenseContext = createContext<LicenseContextType | undefined>(undefined);

interface ProfileRow {
  user_id: string;
  email: string | null;
  display_name: string | null;
  tenant_id: string | null;
  ai_credits_limit: number | null;
  allowed_course_ids: string[] | null;
  allowed_topic_ids: string[] | null;
  access_expires_at?: string | null;
}

export function LicenseProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [tenantSlug, setTenantSlug] = useState<string | null>(null);
  const [roles, setRoles] = useState<LicenseRole[]>([]);
  const [rolesByTenant, setRolesByTenant] = useState<Record<string, LicenseRole[]> | null>(null);
  const [globalRoles, setGlobalRoles] = useState<LicenseRole[]>([]);
  const [isSA, setIsSA] = useState(false);
  const [scopes, setScopes] = useState<string[] | null>(null);
  const [tenantSlugs, setTenantSlugs] = useState<string[]>([]);
  const [knownTenantSlugs, setKnownTenantSlugs] = useState<string[] | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [identityStatus, setIdentityStatus] = useState<'unknown' | 'loaded' | 'cached' | 'error'>('unknown');

  const applyCached = useCallback(async (u: User): Promise<boolean> => {
    const cached = await getMeta<CachedIdentity>(IDENTITY_CACHE_KEY);
    if (!cached || cached.userId !== u.id) {
      setIdentityStatus('error');
      return false;
    }
    setProfile(cached.profile);
    setTenantSlug(cached.tenantSlug);
    setTenantSlugs(cached.tenantSlugs ?? (cached.tenantSlug ? [cached.tenantSlug] : []));
    setKnownTenantSlugs(cached.knownTenantSlugs ?? null);
    setRoles(cached.roles);
    setRolesByTenant(cached.rolesByTenant ?? null);
    setGlobalRoles(cached.globalRoles ?? []);
    setIsSA(cached.isSuperAdmin);
    setScopes(cached.scopes);
    setIdentityStatus('cached');
    return true;
  }, []);

  const loadIdentity = useCallback(async (u: User | null) => {
    if (!u) {
      setProfile(null); setTenantSlug(null); setTenantSlugs([]); setRoles([]); setRolesByTenant(null); setGlobalRoles([]); setIsSA(false); setScopes(null);
      setIdentityStatus('unknown');
      return;
    }

    // Offline: don't even try — restore the last known identity so the app
    // opens normally instead of looking like an unassigned account.
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      await applyCached(u);
      return;
    }

    try {
      // Parallel fetch
      const [{ data: prof, error: profErr }, { data: roleRows, error: roleErr }] = await Promise.all([
        supabase.from('profiles').select('user_id,email,display_name,tenant_id,ai_credits_limit,allowed_course_ids,allowed_topic_ids,access_expires_at').eq('user_id', u.id).maybeSingle(),
        supabase.from('user_roles').select('role,tenant_id').eq('user_id', u.id),
      ]);
      // A transport failure must never be read as "this user has no roles".
      if (profErr || roleErr) throw profErr ?? roleErr;

      const nextProfile = (prof as ProfileRow | null) ?? null;
      setProfile(nextProfile);

      const all = (roleRows ?? []).map((r: any) => r.role as string);
      const superAdmin = all.includes('super_admin');
      const nextRoles = all.filter(r => r !== 'super_admin') as LicenseRole[];
      setIsSA(superAdmin);
      setRoles(nextRoles);

      // Tenant slug
      let slug: string | null = null;
      if (nextProfile?.tenant_id) {
        const { data: t } = await supabase.from('tenants').select('slug').eq('id', nextProfile.tenant_id).maybeSingle();
        slug = (t as any)?.slug ?? null;
      }
      setTenantSlug(slug);

      // Full tenant MEMBERSHIP list — this, not the primary tenant above, is
      // what `can_write_tenant` checks. Also fetch the slugs that exist so the
      // mirror can reproduce the function's `EXISTS(... FROM tenants)` clause.
      const [{ data: membershipRows }, { data: allTenantRows }] = await Promise.all([
        supabase.from('user_tenants').select('tenant_id').eq('user_id', u.id),
        supabase.from('tenants').select('id,slug'),
      ]);
      const slugById = new Map<string, string>((allTenantRows ?? []).map((t: any) => [t.id, t.slug]));
      const nextKnownSlugs = (allTenantRows ?? []).map((t: any) => t.slug).filter(Boolean) as string[];
      const memberSlugs = (membershipRows ?? [])
        .map((r: any) => slugById.get(r.tenant_id))
        .filter(Boolean) as string[];
      // The primary tenant counts as membership even if the junction row is missing.
      const nextTenantSlugs = Array.from(new Set([...memberSlugs, ...(slug ? [slug] : [])]));
      setTenantSlugs(nextTenantSlugs);
      setKnownTenantSlugs(nextKnownSlugs.length ? nextKnownSlugs : null);

      // Workspace-scoped roles — mirrors `has_role_in`. A role row with no
      // tenant_id is global (legacy / bootstrap rows).
      const nextRolesByTenant: Record<string, LicenseRole[]> = {};
      const nextGlobalRoles: LicenseRole[] = [];
      for (const r of (roleRows ?? []) as any[]) {
        const role = r.role as string;
        if (role === 'super_admin') continue;
        if (!r.tenant_id) { nextGlobalRoles.push(role as LicenseRole); continue; }
        const rslug = slugById.get(r.tenant_id);
        if (!rslug) continue;
        (nextRolesByTenant[rslug] ??= []).push(role as LicenseRole);
      }
      setRolesByTenant(nextRolesByTenant);
      setGlobalRoles(nextGlobalRoles);


      // Super-admin scopes (optional whitelist of tenant slugs they can view).
      // No FK between super_admin_scopes and tenants, so fetch in two steps.
      let nextScopes: string[] | null = null;
      if (superAdmin) {
        const { data: scopeRows } = await supabase.from('super_admin_scopes').select('tenant_id').eq('user_id', u.id);
        const tenantIds = (scopeRows ?? []).map((r: any) => r.tenant_id).filter(Boolean);
        if (tenantIds.length > 0) {
          const { data: ts } = await supabase.from('tenants').select('slug').in('id', tenantIds);
          const slugs = (ts ?? []).map((r: any) => r.slug).filter(Boolean);
          nextScopes = slugs.length ? slugs : null;
        }
      }
      setScopes(nextScopes);
      setIdentityStatus('loaded');

      // Persist the snapshot so a later offline start knows who this is.
      const snapshot: CachedIdentity = {
        userId: u.id,
        profile: nextProfile,
        tenantSlug: slug,
        tenantSlugs: nextTenantSlugs,
        knownTenantSlugs: nextKnownSlugs.length ? nextKnownSlugs : null,
        roles: nextRoles,
        rolesByTenant: nextRolesByTenant,
        globalRoles: nextGlobalRoles,
        isSuperAdmin: superAdmin,
        scopes: nextScopes,
        savedAt: Date.now(),
      };
      setMeta(IDENTITY_CACHE_KEY, snapshot).catch(() => {});
    } catch {
      await applyCached(u);
    }
  }, [applyCached]);


  useEffect(() => {
    // Set listener BEFORE getSession
    const { data: { subscription } } = supabase.auth.onAuthStateChange((evt, sess) => {
      setSession(sess);
      setUser(sess?.user ?? null);
      // Hard-fail on refresh failure: if the refresh token is invalid or the
      // user was signed out server-side, clear local state so the LicenseGate
      // re-renders instead of the app running with silent RLS-empty results.
      if ((evt === 'TOKEN_REFRESHED' && !sess) || evt === 'SIGNED_OUT') {
        setProfile(null); setTenantSlug(null); setTenantSlugs([]); setRoles([]); setRolesByTenant(null); setGlobalRoles([]); setIsSA(false); setScopes(null);
        return;
      }
      // Defer to avoid blocking the auth callback
      setTimeout(() => { loadIdentity(sess?.user ?? null); }, 0);
    });
    supabase.auth.getSession().then(async ({ data: { session: sess } }) => {
      // If we have a session but it's expired, attempt refresh. If refresh
      // fails (e.g. refresh_token_not_found after a rotation), sign out so
      // the user sees the sign-in screen instead of an empty app.
      if (sess?.expires_at && sess.expires_at * 1000 < Date.now()) {
        const { error } = await supabase.auth.refreshSession();
        if (error) {
          await supabase.auth.signOut().catch(() => {});
          setSession(null); setUser(null); setHydrated(true);
          return;
        }
        const { data: { session: fresh } } = await supabase.auth.getSession();
        setSession(fresh);
        setUser(fresh?.user ?? null);
        await loadIdentity(fresh?.user ?? null);
        setHydrated(true);
        return;
      }
      setSession(sess);
      setUser(sess?.user ?? null);
      loadIdentity(sess?.user ?? null).finally(() => setHydrated(true));
    });
    return () => subscription.unsubscribe();
  }, [loadIdentity]);

  const refresh = useCallback(async () => { await loadIdentity(user); }, [loadIdentity, user]);

  const license: LicenseData | null = user && profile ? {
    version: '3.0',
    username: profile.email ?? user.email ?? '',
    passwordHash: '',
    passwordSalt: null,
    expiresAt: profile.access_expires_at ?? new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
    // No implicit ['presenter'] fallback: an account with no roles must land on
    // the explicit "no access yet" state, not a presenter-shaped UI.
    roles,
    defaultAdminName: tenantSlug,
    adminName: tenantSlug,
    adminDisplayName: profile.display_name ?? null,
    allowedCourseIds: profile.allowed_course_ids ?? null,
    allowedTopicIds: profile.allowed_topic_ids ?? null,
    allowedCourseNames: null,
    allowedTopicNames: null,
    aiCreditsLimit: profile.ai_credits_limit ?? null,
    isSuperAdmin: isSA,
    viewableAdmins: scopes,
    createdAt: new Date().toISOString(),
    issuerId: 'inkd-cloud',
    signature: 'native-auth',
  } : null;

  // Sync into module-level cache so synchronous helpers (e.g. getLicenseFromSession)
  // used by legacy hooks return the current identity.
  useEffect(() => { setCurrentLicense(license); }, [license]);

  const hasRoleFn = (role: LicenseRole) => isSA || roles.includes(role);

  /**
   * Inputs for the client-side mirror of `can_write_tenant`.
   * `degraded` = the identity may be stale (restored from cache, or offline):
   * the mirror then fails PERMISSIVE so legitimate offline work on your own
   * content is never blocked; the write-rejection chip remains the backstop.
   */
  const permissionIdentity: PermissionIdentity = useMemo(() => ({
    tenantSlugs,
    knownTenantSlugs,
    isSuperAdmin: isSA,
    roles,
    rolesByTenant,
    globalRoles,
    degraded:
      identityStatus === 'cached' ||
      identityStatus === 'error' ||
      (typeof navigator !== 'undefined' && navigator.onLine === false),
  }), [tenantSlugs, knownTenantSlugs, isSA, roles, rolesByTenant, globalRoles, identityStatus]);

  const canWriteTenantFn = useCallback(
    (slug: string | null | undefined) => mirrorCanWriteTenant(permissionIdentity, slug),
    [permissionIdentity],
  );
  /**
   * Content-scoped edit check. `adminName == null` means "not owned yet"
   * (a brand-new, unsaved item) — creation resolves to the user's own tenant
   * so create buttons stay enabled.
   */
  const canEditContentFn = useCallback(
    (adminName?: string | null) =>
      mirrorCanEditContent(permissionIdentity, adminName ?? tenantSlug),
    [permissionIdentity, tenantSlug],
  );
  const canManageMediaContentFn = useCallback(
    (adminName?: string | null) =>
      mirrorCanManageMediaContent(permissionIdentity, adminName ?? tenantSlug),
    [permissionIdentity, tenantSlug],
  );
  const readOnlyReasonFn = useCallback(
    (adminName?: string | null, kind: 'edit' | 'media' = 'edit') => {
      const owner = adminName ?? tenantSlug;
      const roleOk = kind === 'edit'
        ? mirrorHasRoleIn(permissionIdentity, 'editor', owner)
        : (mirrorHasRoleIn(permissionIdentity, 'media', owner) || mirrorHasRoleIn(permissionIdentity, 'uploader', owner) || mirrorHasRoleIn(permissionIdentity, 'editor', owner));
      return mirrorReadOnlyReason(permissionIdentity, adminName ?? tenantSlug, roleOk);
    },
    [permissionIdentity, tenantSlug],
  );

  const canAccessCourse = (courseId: string, _name?: string) => {
    if (isSA) return true; // super admin is exempt from the allow-lists
    const allowed = profile?.allowed_course_ids;
    if (!allowed || allowed.length === 0) return true; // empty list = all
    return allowed.includes(courseId);
  };
  const canAccessTopic = (topicId: string, _name?: string) => {
    if (isSA) return true;
    const allowed = profile?.allowed_topic_ids;
    if (!allowed || allowed.length === 0) return true;
    return allowed.includes(topicId);
  };

  const verifyPassword = async (code: string) => {
    const trimmed = code.trim();
    if (!user || !trimmed) return false;
    try {
      const resp = await authFetch('/api/auth/verify-master-code', {
        method: 'POST',
        body: JSON.stringify({ accessCode: trimmed, mode: 'destructive' }),
      });
      if (!resp.ok) return false;
      const json = await resp.json().catch(() => ({}));
      return Boolean(json?.ok);
    } catch {
      return false;
    }
  };

  /**
   * Sign out resiliently: a global sign-out needs the network, so when the
   * server is unreachable fall back to clearing the local session only.
   */
  const signOut = async () => {
    setMeta(IDENTITY_CACHE_KEY, null).catch(() => {});
    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
    } catch {
      try { await supabase.auth.signOut({ scope: 'local' }); } catch { /* already gone */ }
    }
    setProfile(null); setTenantSlug(null); setTenantSlugs([]); setRoles([]); setRolesByTenant(null); setGlobalRoles([]); setIsSA(false); setScopes(null);
    setIdentityStatus('unknown');
  };

  return (
    <LicenseContext.Provider value={{
      license,
      isLicenseValid: !!user && hydrated,
      setLicense: () => {}, // no-op (managed by supabase.auth)
      clearLicense: () => { void signOut(); },
      rawPassword: null,

      hasRole: hasRoleFn,
      canWriteTenant: canWriteTenantFn,
      canEditContent: canEditContentFn,
      canManageMediaContent: canManageMediaContentFn,
      readOnlyReason: readOnlyReasonFn,
      tenantSlugs,
      canAccessCourse,
      canAccessTopic,
      aiCreditsLimit: profile?.ai_credits_limit ?? null,
      canEdit: hasRoleFn('editor'),
      canManageMedia: hasRoleFn('media') || hasRoleFn('uploader') || hasRoleFn('editor'),
      canPresent: hasRoleFn('presenter') || hasRoleFn('editor'),
      canPodcast: hasRoleFn('podcast') || hasRoleFn('editor'),
      canUpload: hasRoleFn('uploader') || hasRoleFn('media') || hasRoleFn('editor'),
      isUploaderOnly: roles.includes('uploader') && !roles.includes('media') && !roles.includes('editor'),
      isPresenterOnly: roles.includes('presenter') && !roles.includes('podcast') && !roles.includes('editor') && !roles.includes('media') && !roles.includes('uploader'),
      isPodcastOnly: roles.includes('podcast') && !roles.includes('editor') && !roles.includes('media') && !roles.includes('uploader') && !roles.includes('presenter'),
      adminName: tenantSlug,
      defaultAdminName: tenantSlug,
      isSuperAdmin: isSA,
      viewableAdmins: scopes,
      verifyPassword,
      session,
      user,
      signOut,
      refresh,
      accessExpiresAt: profile?.access_expires_at ?? null,
      identityStatus,

    }}>
      {children}
    </LicenseContext.Provider>
  );
}

export function useLicense() {
  const context = useContext(LicenseContext);
  if (!context) throw new Error('useLicense must be used within a LicenseProvider');
  return context;
}

// --- Auth-named aliases (preferred going forward) ---
// LicenseContext is a back-compat shim over supabase.auth; new code should use these.
export { LicenseProvider as AuthProvider };
export { useLicense as useAuth };
