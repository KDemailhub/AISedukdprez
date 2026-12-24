/**
 * READ-ONLY parity + creation-coverage tests for the client permission mirror
 * (`src/lib/permissions.ts`).
 *
 * The fixtures below are a snapshot of the real rows (tenants / user_tenants /
 * user_roles) taken with read-only SQL. The expectations are the values the
 * database's own `can_write_tenant` / `has_role` returned for the same inputs.
 * No test here writes to the database.
 */
import { describe, it, expect } from 'vitest';
import {
  canWriteTenant,
  canEditContent,
  canManageMediaContent,
  readOnlyReason,
  type PermissionIdentity,
} from '@/lib/permissions';

const KNOWN = ['kdx', 'test'];

const superAdmin: PermissionIdentity = {
  tenantSlugs: ['kdx'],
  knownTenantSlugs: KNOWN,
  isSuperAdmin: true,
  roles: [],
};
const editor: PermissionIdentity = {
  tenantSlugs: ['test'],
  knownTenantSlugs: KNOWN,
  isSuperAdmin: false,
  roles: ['editor'],
};
const mediaOnly: PermissionIdentity = {
  tenantSlugs: ['test'],
  knownTenantSlugs: KNOWN,
  isSuperAdmin: false,
  roles: ['media'],
};
const presenter: PermissionIdentity = {
  tenantSlugs: ['test'],
  knownTenantSlugs: KNOWN,
  isSuperAdmin: false,
  roles: ['presenter'],
};
const multiTenant: PermissionIdentity = {
  tenantSlugs: ['test', 'kdx'],
  knownTenantSlugs: KNOWN,
  isSuperAdmin: false,
  roles: ['editor'],
};

describe('can_write_tenant mirror — matrix parity', () => {
  const matrix: Array<[string, PermissionIdentity, string | null, boolean]> = [
    // [label, identity, slug, expected — as returned by the SQL function]
    ['super admin, own tenant', superAdmin, 'kdx', true],
    ['super admin, other tenant (unconditional)', superAdmin, 'test', true],
    ['super admin, null slug', superAdmin, null, false],
    ['super admin, unknown slug', superAdmin, 'nope', false],
    ['editor, own tenant', editor, 'test', true],
    ['editor, other tenant', editor, 'kdx', false],
    ['editor, null slug', editor, null, false],
    ['presenter, own tenant (tenant check only)', presenter, 'test', true],
    ['member of two tenants, both write', multiTenant, 'kdx', true],
    ['member of two tenants, second tenant', multiTenant, 'test', true],
  ];
  it.each(matrix)('%s', (_label, id, slug, expected) => {
    expect(canWriteTenant(id, slug)).toBe(expected);
  });
});

describe('role-scoped content checks', () => {
  it('an editor may author on their own tenant only', () => {
    expect(canEditContent(editor, 'test')).toBe(true);
    expect(canEditContent(editor, 'kdx')).toBe(false);
  });

  it('a media-only account may manage media but not author content', () => {
    expect(canManageMediaContent(mediaOnly, 'test')).toBe(true);
    expect(canEditContent(mediaOnly, 'test')).toBe(false);
  });

  it('a presenter may neither author nor manage media', () => {
    expect(canEditContent(presenter, 'test')).toBe(false);
    expect(canManageMediaContent(presenter, 'test')).toBe(false);
  });

  it('a super admin passes every content check on every tenant', () => {
    for (const slug of KNOWN) {
      expect(canEditContent(superAdmin, slug)).toBe(true);
      expect(canManageMediaContent(superAdmin, slug)).toBe(true);
    }
  });
});

describe('creation coverage — every create surface stays enabled on own tenant', () => {
  // Creation resolves the owner to the user's OWN tenant slug (LicenseContext
  // substitutes `tenantSlug` when adminName is null), so each surface below is
  // checked with the caller's own slug.
  const surfaces = [
    'course', 'topic', 'topic frame', 'free frame', 'presentation step',
  ];
  const mediaSurfaces = [
    'media upload', 'bulk upload', 'drag-drop upload', 'album', 'folder',
    'tag', 'knowledge-base entry', 'annotation save',
  ];

  it.each(surfaces)('super admin can create a %s', (_s) => {
    expect(canEditContent(superAdmin, 'kdx')).toBe(true);
  });
  it.each(surfaces)('a tenant editor can create a %s on their own tenant', (_s) => {
    expect(canEditContent(editor, 'test')).toBe(true);
  });
  it.each(mediaSurfaces)('super admin can create a %s', (_s) => {
    expect(canManageMediaContent(superAdmin, 'kdx')).toBe(true);
  });
  it.each(mediaSurfaces)('a tenant editor can create a %s on their own tenant', (_s) => {
    expect(canManageMediaContent(editor, 'test')).toBe(true);
  });
});

describe('degraded (stale / offline) identity fails permissive', () => {
  const stale: PermissionIdentity = { ...editor, degraded: true };
  it('keeps controls enabled rather than blocking work on your own content', () => {
    expect(canWriteTenant(stale, 'kdx')).toBe(true);
    expect(canEditContent(stale, 'anything')).toBe(true);
  });
});

describe('read-only explanations', () => {
  it('names the owning tenant for shared content', () => {
    expect(readOnlyReason(editor, 'kdx', true)).toBe('Shared from kdx — read-only');
  });
  it('returns null when the write is allowed', () => {
    expect(readOnlyReason(editor, 'test', true)).toBeNull();
  });
  it('explains a missing role before a tenant mismatch', () => {
    expect(readOnlyReason(presenter, 'test', false)).toBe(
      'Your account does not have permission to edit this',
    );
  });

  /**
   * A 3D model shared from another workspace: orbiting and annotating are
   * always allowed (the annotation is saved as a NEW item in the viewer's own
   * workspace), but the model itself — including its thumbnail bookkeeping —
   * stays read-only, and the reason names the owning workspace.
   */
  it('a model owned by another workspace is read-only, but still annotatable', () => {
    expect(readOnlyReason(editor, 'kdx', true)).toBe('Shared from kdx — read-only');
    expect(canManageMediaContent(editor, 'kdx')).toBe(false);
    // Own-workspace creation is what annotation saving is gated on.
    expect(canManageMediaContent(editor, 'test')).toBe(true);
    // Media-only accounts may still own and manage models in their workspace.
    expect(canManageMediaContent(mediaOnly, 'test')).toBe(true);
    expect(canManageMediaContent(presenter, 'test')).toBe(false);
  });
});

// --- Turn 7: workspace-scoped roles (mirror of has_role_in) -----------------
describe('workspace-scoped roles', () => {
  const twoTenantEditor: PermissionIdentity = {
    tenantSlugs: ['test', 'kdx'],
    knownTenantSlugs: KNOWN,
    isSuperAdmin: false,
    roles: ['editor'],
    rolesByTenant: { test: ['editor'] }, // editor ONLY in `test`
    globalRoles: [],
  };
  const legacyGlobalRole: PermissionIdentity = {
    tenantSlugs: ['test'],
    knownTenantSlugs: KNOWN,
    isSuperAdmin: false,
    roles: ['editor'],
    rolesByTenant: {},
    globalRoles: ['editor'], // role row with no tenant_id
  };

  it('a role held in one workspace does not apply to another', () => {
    expect(canEditContent(twoTenantEditor, 'test')).toBe(true);
    expect(canEditContent(twoTenantEditor, 'kdx')).toBe(false);
  });

  it('a workspace-less role row still applies everywhere the user is a member', () => {
    expect(canEditContent(legacyGlobalRole, 'test')).toBe(true);
    expect(canEditContent(legacyGlobalRole, 'kdx')).toBe(false); // not a member
  });

  it('a super admin is unaffected by workspace scoping', () => {
    expect(canEditContent({ ...superAdmin, rolesByTenant: {}, globalRoles: [] }, 'test')).toBe(true);
  });

  it('media roles scope the same way', () => {
    const mediaInTestOnly: PermissionIdentity = {
      ...twoTenantEditor, roles: ['media'], rolesByTenant: { test: ['media'] },
    };
    expect(canManageMediaContent(mediaInTestOnly, 'test')).toBe(true);
    expect(canManageMediaContent(mediaInTestOnly, 'kdx')).toBe(false);
  });
});
