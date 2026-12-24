/**
 * permissions.ts — CLIENT MIRROR of the database write policies.
 *
 * ⚠ This file duplicates server logic on purpose (so the UI can disable a
 * control instead of letting a save fail). It is only safe while it agrees
 * with the database. `src/test/permission-parity.test.ts` runs a matrix of
 * (user × tenant) through BOTH this mirror and the real SQL functions and
 * fails on any disagreement.
 *
 * WHEN `has_role` OR THE WRITE POLICIES CHANGE, THIS FILE CHANGES IN THE SAME
 * TURN. See roadmap.md → "Permission mirror".
 *
 * The mirrored function is:
 *
 *   can_write_tenant(_uid, _slug) :=
 *     _slug IS NOT NULL AND EXISTS(
 *       SELECT 1 FROM tenants t WHERE t.slug = _slug AND (
 *         EXISTS(SELECT 1 FROM user_tenants WHERE user_id=_uid AND tenant_id=t.id)
 *         OR is_super_admin(_uid)))
 *
 * Note it is MEMBERSHIP based (`user_tenants`, a list) — NOT the single
 * primary tenant on `profiles.tenant_id` — and a super admin passes for every
 * tenant with no scope condition at all (`super_admin_scopes` is a read /
 * visibility concept and must not appear here).
 */
import type { LicenseRole } from '@/lib/license';

export interface PermissionIdentity {
  /** Slugs of every tenant the user belongs to (from `user_tenants`). */
  tenantSlugs: string[];
  /** Slugs that exist in `tenants`; a slug outside this set can never be written. */
  knownTenantSlugs?: string[] | null;
  isSuperAdmin: boolean;
  /**
   * Roles the user holds. Kept for global checks (menus, mode availability) and
   * as the fallback when `rolesByTenant` is not known.
   */
  roles: LicenseRole[];
  /**
   * Workspace-scoped roles, mirroring `has_role_in(uid, role, slug)`:
   * `rolesByTenant[slug]` = roles held IN that workspace. Role rows with no
   * tenant_id (legacy / bootstrap) are global and live in `globalRoles`.
   * When undefined the mirror falls back to `roles` (pre-turn-7 behaviour).
   */
  rolesByTenant?: Record<string, LicenseRole[]> | null;
  /** Roles from role rows with no workspace — valid everywhere. */
  globalRoles?: LicenseRole[] | null;
  /**
   * True when the identity snapshot may be stale (restored from the offline
   * cache, or the app is offline). The mirror then fails PERMISSIVE: controls
   * stay enabled and the write-rejection chip reports any real refusal.
   * Blocking legitimate work on your own content because a cache went stale is
   * worse than the mispredicted-control problem this mirror solves.
   */
  degraded?: boolean;
}

/** Pure mirror of `can_write_tenant(auth.uid(), slug)`. */
export function canWriteTenant(id: PermissionIdentity, slug: string | null | undefined): boolean {
  if (id.degraded) return true; // fail permissive — see PermissionIdentity.degraded
  if (!slug) return false; // `_slug IS NOT NULL`
  // `EXISTS (SELECT 1 FROM tenants t WHERE t.slug = _slug ...)`
  if (id.knownTenantSlugs && !id.knownTenantSlugs.includes(slug)) return false;
  if (id.isSuperAdmin) return true; // unconditional, no scope check
  return id.tenantSlugs.includes(slug);
}

/** Global role check (super admin passes everything — mirrors `has_role`). */
export function hasRole(id: PermissionIdentity, role: LicenseRole): boolean {
  return id.isSuperAdmin || id.roles.includes(role);
}

/** Pure mirror of `has_role_in(auth.uid(), role, slug)`. */
export function hasRoleIn(
  id: PermissionIdentity,
  role: LicenseRole,
  slug: string | null | undefined,
): boolean {
  if (id.isSuperAdmin) return true;
  if (id.degraded) return true; // fail permissive, same rationale as canWriteTenant
  if ((id.globalRoles ?? []).includes(role)) return true; // tenant_id IS NULL row
  if (!id.rolesByTenant) return id.roles.includes(role); // unknown scoping → legacy behaviour
  if (!slug) return false;
  return (id.rolesByTenant[slug] ?? []).includes(role);
}

/** Can this user author content owned by `adminName`? */
export function canEditContent(id: PermissionIdentity, adminName: string | null | undefined): boolean {
  return hasRoleIn(id, 'editor', adminName) && canWriteTenant(id, adminName);
}

/** Can this user manage media owned by `adminName`? */
export function canManageMediaContent(id: PermissionIdentity, adminName: string | null | undefined): boolean {
  const roleOk =
    hasRoleIn(id, 'media', adminName) ||
    hasRoleIn(id, 'uploader', adminName) ||
    hasRoleIn(id, 'editor', adminName);
  return roleOk && canWriteTenant(id, adminName);
}

/**
 * Human explanation for a disabled control, or null when it should be enabled.
 * `roleOk` lets each surface state which role it needs.
 */
export function readOnlyReason(
  id: PermissionIdentity,
  adminName: string | null | undefined,
  roleOk: boolean,
): string | null {
  if (!roleOk) return 'Your account does not have permission to edit this';
  if (canWriteTenant(id, adminName)) return null;
  if (adminName) return `Shared from ${adminName} — read-only`;
  return 'Read-only';
}
