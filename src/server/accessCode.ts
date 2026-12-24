import crypto from 'node:crypto';
import dns from 'node:dns/promises';

const SESSION_TOKEN_PREFIX = 'inkd-ac.';
const SESSION_SECRET = crypto
  .createHash('sha256')
  .update(
    `${process.env['SQL_PASSWORD'] || ''}:${process.env['GEMINI_API_KEY'] || ''}:inkd-access-session-v1`,
  )
  .digest();

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const DISPOSABLE_EMAIL_DOMAINS = new Set([
  'mailinator.com',
  'guerrillamail.com',
  'guerrillamail.org',
  'guerrillamail.net',
  'sharklasers.com',
  'grr.la',
  'tempmail.com',
  'temp-mail.org',
  'yopmail.com',
  'yopmail.fr',
  '10minutemail.com',
  '10minutemail.net',
  'throwawaymail.com',
  'maildrop.cc',
  'dispostable.com',
  'getnada.com',
  'trashmail.com',
  'trashmail.net',
  'fakeinbox.com',
  'mintemail.com',
  'mohmal.com',
  'emailondeck.com',
  'burnermail.io',
  'tempail.com',
  'nada.email',
]);

export function hashAccessCode(rawCode: string): { hash: string; salt: string } {
  const normalized = rawCode.trim();
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(normalized, salt, 64).toString('hex');
  return { hash: derived, salt };
}

export function verifyAccessCode(
  rawCode: string,
  storedHash: string | null | undefined,
  storedSalt: string | null | undefined,
): boolean {
  if (!rawCode || !storedHash || !storedSalt) return false;
  try {
    const derived = crypto.scryptSync(rawCode.trim(), storedSalt, 64);
    const expected = Buffer.from(storedHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function verifyDestructiveConfirmation(
  rawInput: string,
  storedHash: string | null | undefined,
  storedSalt: string | null | undefined,
): { ok: boolean; codeRequired: boolean; error?: string } {
  const trimmed = rawInput.trim();
  if (storedHash && storedSalt) {
    if (verifyAccessCode(trimmed, storedHash, storedSalt)) {
      return { ok: true, codeRequired: true };
    }
    return { ok: false, codeRequired: true, error: 'Incorrect Access Code.' };
  }
  if (trimmed.toUpperCase() === 'DELETE') {
    return { ok: true, codeRequired: false };
  }
  return {
    ok: false,
    codeRequired: false,
    error: 'Type DELETE to confirm (or set an Access Code in Settings).',
  };
}

export function generateAccessCode(): string {
  const seg = (len: number) => {
    const bytes = crypto.randomBytes(len);
    let out = '';
    for (let i = 0; i < len; i++) {
      out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    }
    return out;
  };
  return `KD-${seg(4)}-${seg(4)}`;
}

export interface AccessSessionPayload {
  uid: string;
  email: string;
  ver: number;
  exp: number; // unix seconds
}

export function isAccessSessionToken(token: string): boolean {
  return token.startsWith(SESSION_TOKEN_PREFIX);
}

export function mintAccessSessionToken(
  payload: Omit<AccessSessionPayload, 'exp'>,
  ttlSeconds = 60 * 60 * 24 * 7, // 7 days default, capped by accessExpiresAt if shorter
  accessExpiresAtIso?: string | null,
): { token: string; expiresAt: number } {
  const nowSec = Math.floor(Date.now() / 1000);
  let exp = nowSec + Math.max(300, ttlSeconds);
  if (accessExpiresAtIso) {
    const accessExpSec = Math.floor(new Date(accessExpiresAtIso).getTime() / 1000);
    if (Number.isFinite(accessExpSec) && accessExpSec > nowSec) {
      exp = Math.min(exp, accessExpSec);
    }
  }
  const fullPayload: AccessSessionPayload = { ...payload, exp };
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return {
    token: `${SESSION_TOKEN_PREFIX}${encoded}.${sig}`,
    expiresAt: exp,
  };
}

export function verifyAccessSessionToken(token: string): AccessSessionPayload | null {
  if (!isAccessSessionToken(token)) return null;
  const rest = token.slice(SESSION_TOKEN_PREFIX.length);
  const dot = rest.indexOf('.');
  if (dot <= 0) return null;
  const encoded = rest.slice(0, dot);
  const sig = rest.slice(dot + 1);
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');

  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as AccessSessionPayload;
    if (
      typeof parsed.uid !== 'string' ||
      typeof parsed.email !== 'string' ||
      typeof parsed.ver !== 'number' ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (parsed.exp * 1000 <= Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function isAccessExpired(expiresAtIso: string | null | undefined, nowMs = Date.now()): boolean {
  if (!expiresAtIso) return false;
  const ts = Date.parse(expiresAtIso);
  if (Number.isNaN(ts)) return false;
  return ts <= nowMs;
}

export function capSignedUrlTtl(
  requestedTtlSec: number,
  accessExpiresAtIso: string | null | undefined,
  nowMs = Date.now(),
): number {
  const safeReq = Math.min(Math.max(60, requestedTtlSec), 60 * 60 * 24 * 7);
  if (!accessExpiresAtIso) return safeReq;
  const ts = Date.parse(accessExpiresAtIso);
  if (Number.isNaN(ts)) return safeReq;
  const remainingSec = Math.floor((ts - nowMs) / 1000);
  if (remainingSec <= 0) return 0;
  return Math.min(safeReq, Math.max(60, remainingSec));
}

export function isDisposableEmail(email: string): boolean {
  const at = email.lastIndexOf('@');
  if (at < 1) return true;
  const domain = email.slice(at + 1).trim().toLowerCase();
  if (!domain || !domain.includes('.')) return true;
  if (DISPOSABLE_EMAIL_DOMAINS.has(domain)) return true;
  for (const d of DISPOSABLE_EMAIL_DOMAINS) {
    if (domain.endsWith(`.${d}`)) return true;
  }
  return false;
}

export async function verifyEmailDomainMx(email: string, timeoutMs = 3500): Promise<boolean> {
  const at = email.lastIndexOf('@');
  if (at < 1) return false;
  const domain = email.slice(at + 1).trim().toLowerCase();
  if (!domain || !domain.includes('.')) return false;

  try {
    const records = await Promise.race([
      dns.resolveMx(domain),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('mx_timeout')), timeoutMs)),
    ]);
    return Array.isArray(records) && records.length > 0;
  } catch (err: any) {
    // ENOTFOUND / ENODATA clearly indicate a non-existent mail domain; timeout fails open as unverified
    if (err?.code === 'ENOTFOUND' || err?.code === 'ENODATA' || err?.code === 'ENOTIMP') {
      return false;
    }
    // Fallback check for A record if MX lookup timed out
    try {
      const addrs = await Promise.race([
        dns.resolve4(domain),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('a_timeout')), 1500)),
      ]);
      return Array.isArray(addrs) && addrs.length > 0;
    } catch {
      return false;
    }
  }
}

export function validateAntiSpamSubmission(params: {
  honeypot?: unknown;
  formLoadedAt?: unknown;
  nowMs?: number;
}): { ok: boolean; reason?: string } {
  if (typeof params.honeypot === 'string' && params.honeypot.trim().length > 0) {
    return { ok: false, reason: 'bot_honeypot' };
  }
  const now = params.nowMs ?? Date.now();
  const loaded = Number(params.formLoadedAt);
  if (Number.isFinite(loaded) && loaded > 0) {
    const elapsedMs = now - loaded;
    // Reject superhuman instant submissions (< 2 seconds)
    if (elapsedMs < 2000) {
      return { ok: false, reason: 'submitted_too_fast' };
    }
  }
  return { ok: true };
}
