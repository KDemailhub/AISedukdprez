import { supabase } from '@/integrations/supabase/client';
import { getOfflineState } from './state';

let cached: string | null = null;

/**
 * Resolve the user id used to namespace offline snapshots.
 *
 * The offline runtime state is only populated once the provider has resolved
 * the identity, which can happen AFTER the first data fetch. Falling back to
 * the persisted Supabase session (readable offline) means the cache is written
 * and read from the very first render.
 */
export async function getSnapshotUserId(): Promise<string | null> {
  const { userId } = getOfflineState();
  if (userId) { cached = userId; return userId; }
  if (cached) return cached;
  try {
    const { data } = await supabase.auth.getSession();
    cached = data.session?.user?.id ?? null;
  } catch {
    cached = null;
  }
  return cached;
}

export function clearSnapshotUserId() {
  cached = null;
}
