/**
 * applyAdminFilter — Legacy compatibility shim.
 *
 * Tenant filtering is now enforced server-side by RLS using
 * `can_see_tenant(auth.uid(), admin_name)`. This helper is therefore a
 * pass-through and is kept only so existing call-sites compile unchanged.
 */
export function getAdminFilter(): {
  adminName: string | null;
  isSuperAdmin: boolean;
  viewableAdmins: string[] | null;
} {
  return { adminName: null, isSuperAdmin: false, viewableAdmins: null };
}

export function applyAdminFilter<T>(query: T, _column = 'admin_name'): T {
  return query;
}
