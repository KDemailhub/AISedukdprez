import { supabase } from '@/integrations/supabase/client';
import { isAuthDegradedError } from '@/lib/offline/state';

/**
 * Recovery for a lapsed sign-in.
 *
 * When the access token has expired, the request reaches the database as an
 * anonymous one and every permission check refuses it. That surfaced to people
 * as broken course, topic, album and media areas with no explanation.
 *
 * On the first such failure we try to renew the session once. If renewal fails
 * the session is cleared, which drops the person on the sign-in screen instead
 * of leaving them staring at empty panels.
 *
 * Returns true when a renewal succeeded and the caller should retry its read.
 */
let inFlight: Promise<boolean> | null = null;
let lastAttempt = 0;

export async function recoverLapsedSession(err: unknown): Promise<boolean> {
  if (!isAuthDegradedError(err)) return false;
  // Never hammer the auth endpoint: at most one attempt every 10 seconds.
  const now = Date.now();
  if (inFlight) return inFlight;
  if (now - lastAttempt < 10_000) return false;
  lastAttempt = now;

  inFlight = (async () => {
    try {
      const { data } = await supabase.auth.refreshSession();
      if (data?.session) return true;
    } catch {
      /* fall through to sign-out */
    }
    try {
      const { data } = await supabase.auth.getSession();
      if (!data.session) return false;
      await supabase.auth.signOut();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('inkd-session-expired'));
      }
    } catch {
      /* nothing further we can do */
    }
    return false;
  })();

  try {
    return await inFlight;
  } finally {
    inFlight = null;
  }
}
