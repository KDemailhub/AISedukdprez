import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSharedDataIdentityKey,
  hasAuthenticatedSession,
  shouldRunHookFetch,
  shouldTriggerSharedDataFetch,
} from './authFetchGuard';

test('hasAuthenticatedSession rejects null, undefined, and sessions without user id', () => {
  assert.equal(hasAuthenticatedSession(null), false);
  assert.equal(hasAuthenticatedSession(undefined), false);
  assert.equal(hasAuthenticatedSession({}), false);
  assert.equal(hasAuthenticatedSession({ user: null }), false);
  assert.equal(hasAuthenticatedSession({ user: { id: '' } }), false);
  assert.equal(hasAuthenticatedSession({ user: { id: 'user-123' } }), true);
});

test('shouldRunHookFetch waits while auth is loading and only fetches when authenticated', () => {
  assert.equal(shouldRunHookFetch(true, false), 'wait');
  assert.equal(shouldRunHookFetch(true, true), 'wait');
  assert.equal(shouldRunHookFetch(false, false), 'clear');
  assert.equal(shouldRunHookFetch(false, true), 'fetch');
});

test('buildSharedDataIdentityKey returns null when unauthenticated or invalid license', () => {
  assert.equal(
    buildSharedDataIdentityKey({
      userId: null,
      adminName: 'tenant-a',
      isSuperAdmin: false,
      viewableAdmins: null,
      isLicenseValid: true,
    }),
    null,
  );
  assert.equal(
    buildSharedDataIdentityKey({
      userId: 'user-1',
      adminName: 'tenant-a',
      isSuperAdmin: false,
      viewableAdmins: null,
      isLicenseValid: false,
    }),
    null,
  );
});

test('buildSharedDataIdentityKey differentiates users, tenants, and super-admin scopes', () => {
  const keyA = buildSharedDataIdentityKey({
    userId: 'user-1',
    adminName: 'tenant-a',
    isSuperAdmin: false,
    viewableAdmins: null,
    isLicenseValid: true,
  });
  const keyB = buildSharedDataIdentityKey({
    userId: 'user-1',
    adminName: 'tenant-b',
    isSuperAdmin: false,
    viewableAdmins: null,
    isLicenseValid: true,
  });
  const keySA = buildSharedDataIdentityKey({
    userId: 'user-1',
    adminName: 'tenant-a',
    isSuperAdmin: true,
    viewableAdmins: ['tenant-a', 'tenant-b'],
    isLicenseValid: true,
  });

  assert.ok(keyA);
  assert.notEqual(keyA, keyB);
  assert.notEqual(keyA, keySA);
});

test('shouldTriggerSharedDataFetch handles sign-in, tenant switch, and sign-out then sign-in', () => {
  const userKey = buildSharedDataIdentityKey({
    userId: 'user-1',
    adminName: 'tenant-a',
    isSuperAdmin: false,
    viewableAdmins: null,
    isLicenseValid: true,
  });

  // Unauthenticated mount: never fetch
  assert.equal(shouldTriggerSharedDataFetch(null, null), false);

  // Sign-in: fetch
  assert.equal(shouldTriggerSharedDataFetch(null, userKey), true);

  // Same identity re-render: do not refetch
  assert.equal(shouldTriggerSharedDataFetch(userKey, userKey), false);

  // Sign-out: do not fetch
  assert.equal(shouldTriggerSharedDataFetch(userKey, null), false);

  // Same user signs back in after prevIdentityKey was reset to null: fetch again
  assert.equal(shouldTriggerSharedDataFetch(null, userKey), true);
});
