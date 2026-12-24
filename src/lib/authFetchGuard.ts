export interface SessionLike {
  user?: {
    id?: string | null;
  } | null;
}

export interface SharedIdentityParams {
  userId: string | null;
  adminName: string | null;
  isSuperAdmin: boolean;
  viewableAdmins: string[] | null;
  isLicenseValid: boolean;
}

/**
 * Returns true only when a Supabase session contains an authenticated user.
 * Prevents PostgREST queries from running as the `anon` role, which lacks
 * EXECUTE permission on tenant-scoped RLS helper functions (`can_see_*`).
 */
export function hasAuthenticatedSession(session: SessionLike | null | undefined): boolean {
  return Boolean(session?.user?.id);
}

/**
 * Determines whether a data-fetching hook should wait for auth hydration,
 * clear local state (signed out), or execute its Supabase fetch.
 */
export function shouldRunHookFetch(
  authLoading: boolean,
  isAuthenticated: boolean,
): 'wait' | 'clear' | 'fetch' {
  if (authLoading) return 'wait';
  return isAuthenticated ? 'fetch' : 'clear';
}

/**
 * Builds a stable identity key for authenticated users, or returns null when
 * unauthenticated so SharedDataProvider never triggers anonymous fetches.
 */
export function buildSharedDataIdentityKey(params: SharedIdentityParams): string | null {
  if (!params.isLicenseValid || !params.userId) {
    return null;
  }
  const admins = (params.viewableAdmins ?? []).join(',');
  return `${params.userId}|${params.adminName ?? ''}|${params.isSuperAdmin}|${admins}`;
}

/**
 * Returns true when SharedDataProvider should refresh shared datasets for a
 * newly authenticated or changed identity.
 */
export function shouldTriggerSharedDataFetch(
  prevIdentityKey: string | null,
  nextIdentityKey: string | null,
): boolean {
  if (!nextIdentityKey) return false;
  return nextIdentityKey !== prevIdentityKey;
}
