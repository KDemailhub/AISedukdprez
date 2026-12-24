import test from 'node:test';
import assert from 'node:assert/strict';
import type { ActorContext } from './bootstrap.ts';
import {
  isAllowedTable,
  canReadTable,
  canWriteTable,
  sanitizeStoragePath,
  parseSelectColumns,
  pickValidColumns,
} from './rbac.ts';
import {
  buildCourseVisibilitySql,
  buildTopicVisibilitySql,
  buildMediaVisibilitySql,
  buildSelectVisibilityClauses,
  buildWriteVisibilityClauses,
} from './visibility.ts';

function makeActor(overrides: Partial<ActorContext> = {}): ActorContext {
  return {
    uid: 'firebase_uid_123',
    email: 'user@example.com',
    displayName: 'Test User',
    tenantId: 'tenant-1',
    tenantSlug: 'inkd',
    tenantIds: ['tenant-1'],
    tenantSlugs: ['inkd'],
    roles: [],
    rolesByTenant: {},
    globalRoles: [],
    isSuperAdmin: false,
    scopes: null,
    scopeTenantIds: null,
    allowedCourseIds: null,
    allowedTopicIds: null,
    aiCreditsLimit: 50,
    accessExpiresAt: null,
    hasAccessCode: false,
    accessVersion: 1,
    ...overrides,
  };
}

test('isAllowedTable permits public app tables and rejects internal or injected names', () => {
  assert.equal(isAllowedTable('courses'), true);
  assert.equal(isAllowedTable('media_items'), true);
  assert.equal(isAllowedTable('watermark_settings'), true);
  assert.equal(isAllowedTable('media_blobs'), false);
  assert.equal(isAllowedTable('courses; DROP TABLE courses--'), false);
  assert.equal(isAllowedTable('pg_catalog'), false);
});

test('canReadTable enforces super-admin-only and unassigned-user boundaries', () => {
  const superAdmin = makeActor({ isSuperAdmin: true, roles: ['super_admin', 'editor'] });
  const editor = makeActor({ roles: ['editor'], rolesByTenant: { inkd: ['editor'] } });
  const unassigned = makeActor({ roles: [] });

  assert.equal(canReadTable(superAdmin, 'audit_log'), true);
  assert.equal(canReadTable(superAdmin, 'access_requests'), true);
  assert.equal(canReadTable(editor, 'audit_log'), false);
  assert.equal(canReadTable(editor, 'access_requests'), false);
  assert.equal(canReadTable(editor, 'courses'), true);

  // Unassigned user can read own identity/bootstrap tables, but never content tables
  assert.equal(canReadTable(unassigned, 'profiles'), true);
  assert.equal(canReadTable(unassigned, 'user_roles'), true);
  assert.equal(canReadTable(unassigned, 'user_resource_access'), true);
  assert.equal(canReadTable(unassigned, 'courses'), false);
  assert.equal(canReadTable(unassigned, 'media_items'), false);
});

test('canWriteTable enforces role permissions and blocks cross-tenant IDOR writes', () => {
  const superAdmin = makeActor({ isSuperAdmin: true, roles: ['super_admin'] });
  const editor = makeActor({
    tenantSlugs: ['inkd'],
    roles: ['editor'],
    rolesByTenant: { inkd: ['editor'] },
  });
  const mediaMgr = makeActor({
    tenantSlugs: ['inkd'],
    roles: ['media'],
    rolesByTenant: { inkd: ['media'] },
  });
  const presenter = makeActor({
    tenantSlugs: ['inkd'],
    roles: ['presenter'],
    rolesByTenant: { inkd: ['presenter'] },
  });

  // Super-admin can write governance tables
  assert.equal(canWriteTable(superAdmin, 'tenants', 'insert'), true);
  assert.equal(canWriteTable(superAdmin, 'user_roles', 'update'), true);

  // Editor cannot write governance tables or another tenant's courses
  assert.equal(canWriteTable(editor, 'user_roles', 'insert'), false);
  assert.equal(canWriteTable(editor, 'courses', 'insert', 'inkd'), true);
  assert.equal(canWriteTable(editor, 'courses', 'update', 'other-clinic'), false);

  // Media manager can write media tables in own tenant, not courses
  assert.equal(canWriteTable(mediaMgr, 'media_items', 'insert', 'inkd'), true);
  assert.equal(canWriteTable(mediaMgr, 'media_items', 'delete', 'other-clinic'), false);
  assert.equal(canWriteTable(mediaMgr, 'courses', 'insert', 'inkd'), false);

  // Presenter is read-only for authoring tables, but can insert self-telemetry / podcast plays
  assert.equal(canWriteTable(presenter, 'courses', 'update', 'inkd'), false);
  assert.equal(canWriteTable(presenter, 'media_items', 'delete', 'inkd'), false);
  assert.equal(canWriteTable(presenter, 'podcast_plays', 'insert', 'inkd'), true);
  assert.equal(canWriteTable(presenter, 'podcast_plays', 'delete', 'inkd'), false);
});

test('hierarchical media visibility includes tenant share, per-user grant, and transitive course/podcast/album/canvas access', () => {
  const podcastLearner = makeActor({
    uid: 'learner_uid_99',
    tenantIds: ['clinic-b-id'],
    tenantSlugs: ['clinic-b'],
    roles: ['podcast'],
  });
  const params: unknown[] = [];
  const mediaSql = buildMediaVisibilitySql(podcastLearner, params);

  assert.match(mediaSql, /media_tenants/);
  assert.match(mediaSql, /user_resource_access/);
  assert.match(mediaSql, /topic_media/);
  assert.match(mediaSql, /sentence_media_links/);
  assert.match(mediaSql, /album_media/);
  assert.ok(params.includes('learner_uid_99'));
  assert.ok(params.some((p) => Array.isArray(p) && p.includes('clinic-b-id')));
});

test('topic visibility inherits parent course sharing and explicit course grants', () => {
  const guest = makeActor({ uid: 'guest_uid', tenantIds: [], tenantSlugs: [], roles: ['presenter'] });
  const params: unknown[] = [];
  const topicSql = buildTopicVisibilitySql(guest, params);

  assert.match(topicSql, /FROM "courses" c_vis/);
  assert.match(topicSql, /resource_type" = 'course'/);
  assert.match(topicSql, /resource_type" = 'topic'/);
});

test('scoped super-admin is restricted to scoped tenants while unscoped super-admin sees all', () => {
  const unscopedSA = makeActor({ isSuperAdmin: true, scopes: null, scopeTenantIds: null });
  const scopedSA = makeActor({
    isSuperAdmin: true,
    scopes: ['clinic-a'],
    scopeTenantIds: ['tid-clinic-a'],
  });

  assert.equal(buildCourseVisibilitySql(unscopedSA, []), 'TRUE');

  const scopedParams: unknown[] = [];
  const scopedSql = buildCourseVisibilitySql(scopedSA, scopedParams);
  assert.notEqual(scopedSql, 'TRUE');
  assert.match(scopedSql, /course_tenants/);
  assert.ok(scopedParams.some((p) => Array.isArray(p) && p.includes('clinic-a')));
  assert.ok(scopedParams.some((p) => Array.isArray(p) && p.includes('tid-clinic-a')));
});

test('sub-resource tables inherit parent visibility and write rules block transitive-only media mutation', () => {
  const user = makeActor({ uid: 'u1', tenantIds: ['t1'], tenantSlugs: ['clinic-1'], roles: ['editor'] });
  const selParams: unknown[] = [];
  const subClauses = buildSelectVisibilityClauses(
    user,
    'topic_script_translations',
    new Set(['id', 'topic_id', 'admin_name']),
    selParams,
  );
  assert.equal(subClauses.length, 1);
  assert.match(subClauses[0], /FROM "topics" tp_p/);

  // Write visibility for media_items checks primary tenant + media_tenants ONLY (never transitive podcast/topic view)
  const writeParams: unknown[] = [];
  const writeClauses = buildWriteVisibilityClauses(
    user,
    'media_items',
    new Set(['id', 'admin_name']),
    writeParams,
  );
  assert.equal(writeClauses.length, 1);
  assert.match(writeClauses[0], /media_tenants/);
  assert.doesNotMatch(writeClauses[0], /sentence_media_links/);
  assert.doesNotMatch(writeClauses[0], /topic_media/);
});

test('sanitizeStoragePath allows nested valid keys and blocks traversal / injection', () => {
  assert.equal(sanitizeStoragePath('inkd/cases/case-01.png'), 'inkd/cases/case-01.png');
  assert.equal(sanitizeStoragePath('/leading/slash//double.jpg'), 'leading/slash/double.jpg');
  assert.equal(sanitizeStoragePath('../etc/passwd'), null);
  assert.equal(sanitizeStoragePath('inkd/..%2Fsecret.png'), null);
  assert.equal(sanitizeStoragePath('inkd/file\0.png'), null);
  assert.equal(sanitizeStoragePath('inkd\\windows\\path.png'), null);
  assert.equal(sanitizeStoragePath(''), null);
});

test('parseSelectColumns filters strictly to valid table columns', () => {
  const valid = new Set(['id', 'title', 'admin_name', 'created_at']);
  assert.deepEqual(parseSelectColumns('id, title', valid), ['id', 'title']);
  assert.deepEqual(
    parseSelectColumns('id, title; DROP TABLE courses--', valid),
    ['id'],
  );
  assert.equal(parseSelectColumns('*', valid).length, 4);
  // If every requested column is invalid, safely falls back to valid columns only
  assert.equal(parseSelectColumns('nonexistent_col', valid).length, 4);
});

test('pickValidColumns strips unknown and forbidden privileged columns', () => {
  const valid = new Set(['user_id', 'display_name', 'voice_prefs', 'tenant_id']);
  const forbidden = new Set(['user_id', 'tenant_id']);
  const cleaned = pickValidColumns(
    {
      user_id: 'hijack',
      tenant_id: 'other-tenant',
      display_name: 'Dr. Kartik',
      voice_prefs: { rate: 1.1 },
      injected_sql: '1=1',
    },
    valid,
    forbidden,
  );
  assert.deepEqual(cleaned, {
    display_name: 'Dr. Kartik',
    voice_prefs: { rate: 1.1 },
  });
});
