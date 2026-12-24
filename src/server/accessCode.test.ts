import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hashAccessCode,
  verifyAccessCode,
  verifyDestructiveConfirmation,
  generateAccessCode,
  mintAccessSessionToken,
  verifyAccessSessionToken,
  isAccessExpired,
  capSignedUrlTtl,
  isDisposableEmail,
  validateAntiSpamSubmission,
} from './accessCode.ts';

test('hashAccessCode + verifyAccessCode uses unique salts and verifies exact matches only', () => {
  const first = hashAccessCode('KD-9X4B-2M7P');
  const second = hashAccessCode('KD-9X4B-2M7P');
  assert.notEqual(first.salt, second.salt);
  assert.notEqual(first.hash, second.hash);
  assert.equal(verifyAccessCode('KD-9X4B-2M7P', first.hash, first.salt), true);
  assert.equal(verifyAccessCode('  KD-9X4B-2M7P  ', first.hash, first.salt), true);
  assert.equal(verifyAccessCode('KD-9X4B-2M7Q', first.hash, first.salt), false);
  assert.equal(verifyAccessCode('', first.hash, first.salt), false);
  assert.equal(verifyAccessCode('KD-9X4B-2M7P', null, first.salt), false);
});

test('verifyDestructiveConfirmation checks Access Code when configured or DELETE when not configured', () => {
  const { hash, salt } = hashAccessCode('KD-7777-8888');
  assert.deepEqual(verifyDestructiveConfirmation('KD-7777-8888', hash, salt), {
    ok: true,
    codeRequired: true,
  });
  assert.equal(verifyDestructiveConfirmation('DELETE', hash, salt).ok, false);
  assert.equal(verifyDestructiveConfirmation('wrong', hash, salt).ok, false);

  // Google-only user with no Access Code configured yet
  assert.deepEqual(verifyDestructiveConfirmation('delete', null, null), {
    ok: true,
    codeRequired: false,
  });
  assert.deepEqual(verifyDestructiveConfirmation(' DELETE ', null, null), {
    ok: true,
    codeRequired: false,
  });
  assert.equal(verifyDestructiveConfirmation('random', null, null).ok, false);
  assert.equal(verifyDestructiveConfirmation('', null, null).ok, false);
});

test('generateAccessCode produces strong KD-XXXX-XXXX codes without ambiguous chars', () => {
  const c1 = generateAccessCode();
  const c2 = generateAccessCode();
  assert.match(c1, /^KD-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.doesNotMatch(c1, /[01OI]/);
  assert.notEqual(c1, c2);
});

test('mintAccessSessionToken + verifyAccessSessionToken enforces signature, expiry, and accessExpiresAt cap', () => {
  const soonIso = new Date(Date.now() + 600_000).toISOString(); // 10 min
  const { token, expiresAt } = mintAccessSessionToken(
    { uid: 'user-42', email: 'dr@clinic.org', ver: 3 },
    60 * 60 * 24 * 7,
    soonIso,
  );
  assert.ok(token.startsWith('inkd-ac.'));
  assert.ok(expiresAt <= Math.ceil(Date.parse(soonIso) / 1000) + 1);

  const verified = verifyAccessSessionToken(token);
  assert.ok(verified);
  assert.equal(verified.uid, 'user-42');
  assert.equal(verified.email, 'dr@clinic.org');
  assert.equal(verified.ver, 3);

  // Tampering with payload or signature must fail verification
  const tampered = `${token.slice(0, -2)}XX`;
  assert.equal(verifyAccessSessionToken(tampered), null);
  assert.equal(verifyAccessSessionToken('not-an-access-token'), null);
});

test('isAccessExpired and capSignedUrlTtl enforce duration-wise access bounds', () => {
  const now = Date.parse('2026-12-24T12:00:00.000Z');
  assert.equal(isAccessExpired(null, now), false);
  assert.equal(isAccessExpired('2026-12-25T00:00:00.000Z', now), false);
  assert.equal(isAccessExpired('2026-12-24T11:59:59.000Z', now), true);

  // Requested 8h signed URL is capped to remaining 10 minutes before expiry
  const tenMinLater = new Date(now + 600_000).toISOString();
  assert.equal(capSignedUrlTtl(28800, tenMinLater, now), 600);
  // Already expired returns 0
  assert.equal(capSignedUrlTtl(28800, '2026-12-24T11:00:00.000Z', now), 0);
  // Unlimited access preserves requested TTL
  assert.equal(capSignedUrlTtl(28800, null, now), 28800);
});

test('isDisposableEmail and validateAntiSpamSubmission block disposable domains, honeypot, and bots', () => {
  assert.equal(isDisposableEmail('spam@mailinator.com'), true);
  assert.equal(isDisposableEmail('bot@sub.yopmail.com'), true);
  assert.equal(isDisposableEmail('invalid-email'), true);
  assert.equal(isDisposableEmail('dr.smith@outlook.com'), false);
  assert.equal(isDisposableEmail('faculty@dentalhospital.org'), false);

  const now = 1_700_000_005_000;
  assert.deepEqual(validateAntiSpamSubmission({ honeypot: 'http://spam.link', formLoadedAt: now - 5000, nowMs: now }), {
    ok: false,
    reason: 'bot_honeypot',
  });
  assert.deepEqual(validateAntiSpamSubmission({ honeypot: '', formLoadedAt: now - 500, nowMs: now }), {
    ok: false,
    reason: 'submitted_too_fast',
  });
  assert.deepEqual(validateAntiSpamSubmission({ honeypot: '', formLoadedAt: now - 4500, nowMs: now }), {
    ok: true,
  });
});
