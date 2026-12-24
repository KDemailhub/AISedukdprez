import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import { ensureAndLoadActor, loadActorByUid, type ActorContext } from '../server/bootstrap.ts';
import {
  isAccessExpired,
  isAccessSessionToken,
  verifyAccessSessionToken,
} from '../server/accessCode.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken | { uid: string; email?: string; name?: string };
  actor?: ActorContext;
}

const TOKEN_CACHE_TTL_MS = 60_000;
const verifiedTokenCache = new Map<string, { decoded: DecodedIdToken; expiresAt: number }>();

async function verifyIdTokenCached(token: string): Promise<DecodedIdToken> {
  const now = Date.now();
  const hit = verifiedTokenCache.get(token);
  if (hit && hit.expiresAt > now) {
    return hit.decoded;
  }
  const decoded = await adminAuth.verifyIdToken(token);
  const jwtExpMs = typeof decoded.exp === 'number' ? decoded.exp * 1000 : now + TOKEN_CACHE_TTL_MS;
  const expiresAt = Math.min(now + TOKEN_CACHE_TTL_MS, jwtExpMs - 5_000);
  if (expiresAt > now) {
    if (verifiedTokenCache.size > 500) {
      const oldestKey = verifiedTokenCache.keys().next().value;
      if (oldestKey) verifiedTokenCache.delete(oldestKey);
    }
    verifiedTokenCache.set(token, { decoded, expiresAt });
  }
  return decoded;
}

export async function resolveTokenToActor(token: string): Promise<{
  ok: boolean;
  status?: number;
  error?: string;
  code?: string;
  user?: DecodedIdToken | { uid: string; email?: string; name?: string };
  actor?: ActorContext;
}> {
  if (!token) {
    return { ok: false, status: 401, error: 'Unauthorized: Empty token' };
  }

  // 1. Access-Code HMAC Session Token (`inkd-ac.*`)
  if (isAccessSessionToken(token)) {
    const payload = verifyAccessSessionToken(token);
    if (!payload) {
      return { ok: false, status: 401, error: 'Session expired or invalid. Please sign in again.' };
    }
    try {
      const actor = await loadActorByUid(payload.uid);
      if (!actor) {
        return { ok: false, status: 401, error: 'Account not found.' };
      }
      // Instant revocation whenever admin changes the user's access code
      if (actor.accessVersion !== payload.ver) {
        return {
          ok: false,
          status: 401,
          error: 'Your access code was updated by an administrator. Please sign in with your new code.',
          code: 'ACCESS_CODE_ROTATED',
        };
      }
      if (!actor.isSuperAdmin && isAccessExpired(actor.accessExpiresAt)) {
        return {
          ok: false,
          status: 403,
          error: 'Your access period has expired. Please contact your administrator.',
          code: 'ACCESS_EXPIRED',
        };
      }
      return {
        ok: true,
        user: { uid: actor.uid, email: actor.email, name: actor.displayName ?? undefined },
        actor,
      };
    } catch (error) {
      console.error('Transient error loading Access Code actor:', error);
      return { ok: false, status: 503, error: 'Temporarily unable to verify session. Please retry.' };
    }
  }

  // 2. Firebase Auth ID Token (Google Sign-In / Email+Password)
  try {
    const decoded = await verifyIdTokenCached(token);
    const actor = await ensureAndLoadActor(decoded);
    if (!actor.isSuperAdmin && isAccessExpired(actor.accessExpiresAt)) {
      return {
        ok: false,
        status: 403,
        error: 'Your access period has expired. Please contact your administrator.',
        code: 'ACCESS_EXPIRED',
      };
    }
    return { ok: true, user: decoded, actor };
  } catch (error: any) {
    const code = typeof error?.code === 'string' ? error.code : '';
    const isAuthError = code.startsWith('auth/');
    console.error('Error verifying Firebase ID token:', error);
    return {
      ok: false,
      status: isAuthError ? 401 : 503,
      error: isAuthError ? 'Unauthorized: Invalid token' : 'Temporarily unable to reach the database. Please retry.',
    };
  }
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Unauthorized: Missing token' });
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    const resolved = await resolveTokenToActor(token);
    if (!resolved.ok || !resolved.actor) {
      res.status(resolved.status || 401).json({ error: resolved.error || 'Unauthorized', code: resolved.code });
      return;
    }

    req.user = resolved.user;
    req.actor = resolved.actor;
    next();
  } catch (err) {
    console.error('Unhandled error in requireAuth:', err);
    res.status(503).json({ error: 'Temporarily unable to verify session. Please retry.' });
  }
};

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice('Bearer '.length).trim();
      if (token) {
        const resolved = await resolveTokenToActor(token);
        if (resolved.ok && resolved.actor) {
          req.user = resolved.user;
          req.actor = resolved.actor;
        }
      }
    }
  } catch (err) {
    console.error('Unhandled error in optionalAuth:', err);
  }
  next();
};
