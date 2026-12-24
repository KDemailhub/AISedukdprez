import { useEffect, useCallback, useMemo } from 'react';
import { useWriteStatus } from '@/hooks/useWriteStatus';

/**
 * Honest save status.
 *
 * This used to run two `count/head` queries against `courses` and
 * `media_items` and, if they came back, claim "Synced". That was a
 * reachability probe: it proved the database was up, not that anything the
 * user wrote had been stored. It also fired a `sendBeacon` at
 * `/rest/v1/rpc/ping`, a function that does not exist.
 *
 * Both are gone. `lastSyncedAt` is now the moment the database last confirmed
 * a tier-1 write by returning the affected row, and `syncError` is set while
 * any write rejection is unacknowledged. Nothing here talks to the network.
 */
export function useAutoSync() {
  const { lastConfirmedAt, inFlight, rejections } = useWriteStatus();

  const lastSyncedAt = useMemo(
    () => (lastConfirmedAt ? new Date(lastConfirmedAt) : null),
    [lastConfirmedAt],
  );

  const unsaved = rejections.length > 0;

  // Warn before leaving with work the database refused. This is the one case
  // where the browser's own dialog is the right tool.
  useEffect(() => {
    if (!unsaved) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [unsaved]);

  // Kept so existing callers compile; there is nothing to poll any more.
  const triggerSync = useCallback(() => {}, []);

  return {
    triggerSync,
    lastSyncedAt,
    isSyncing: inFlight > 0,
    syncError: unsaved
      ? `${rejections.length} change${rejections.length === 1 ? '' : 's'} not saved`
      : null,
    unsavedCount: rejections.length,
  };
}
