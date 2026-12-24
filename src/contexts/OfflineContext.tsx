import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { useLicense } from '@/contexts/LicenseContext';

import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { clearOfflineData, getMeta, listOutbox, type OutboxEntry } from '@/lib/offline/db';
import { setOfflineState } from '@/lib/offline/state';
import { resolveConflict, retryFailed, syncOutbox, type ConflictChoice } from '@/lib/offline/sync';

interface OfflineContextValue {
  online: boolean;
  /** Offline authoring is available on this device (super-admin, verified session). */
  offlineWriteEnabled: boolean;
  pending: OutboxEntry[];
  pendingCount: number;
  conflicts: OutboxEntry[];
  failedCount: number;
  syncing: boolean;
  lastSyncAt: number | null;
  syncNow: () => Promise<void>;
  retry: () => Promise<void>;
  resolve: (entryId: string, choice: ConflictChoice) => Promise<void>;
  clearCache: () => Promise<void>;
}

const OfflineCtx = createContext<OfflineContextValue | null>(null);

export function OfflineProvider({ children }: { children: React.ReactNode }) {
  const online = useOnlineStatus();
  const { isSuperAdmin, adminName, user, isLicenseValid } = useLicense() as unknown as {
    isSuperAdmin: boolean; adminName: string | null; user?: { id: string } | null; isLicenseValid: boolean;
  };
  const userId = user?.id ?? null;

  const [pending, setPending] = useState<OutboxEntry[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(null);

  const offlineWriteEnabled = !!(isSuperAdmin && isLicenseValid && userId);

  // Publish runtime state for the plain data hooks.
  useEffect(() => {
    setOfflineState({
      writeEnabled: offlineWriteEnabled,
      userId: userId ?? null,
      adminName: adminName ?? null,
      online,
    });
  }, [offlineWriteEnabled, userId, adminName, online]);

  const refresh = useCallback(async () => {
    if (!userId) { setPending([]); return; }
    setPending(await listOutbox(userId));
    setLastSyncAt(await getMeta<number>('lastSyncAt'));
  }, [userId]);

  useEffect(() => { refresh(); }, [refresh]);

  useEffect(() => {
    const handler = () => refresh();
    window.addEventListener('offline-outbox-changed', handler);
    return () => window.removeEventListener('offline-outbox-changed', handler);
  }, [refresh]);

  // Reassure the author that work stored on the device is not lost.
  useEffect(() => {
    let last = 0;
    const onQueued = (e: Event) => {
      const now = Date.now();
      if (now - last < 4000) return; // don't spam during rapid autosaves
      last = now;
      const label = (e as CustomEvent<{ label?: string }>).detail?.label;
      toast.success('Saved on this device', {
        description: label
          ? `"${label}" will sync automatically when you reconnect.`
          : 'This change will sync automatically when you reconnect.',
      });
    };
    window.addEventListener('offline-write-queued', onQueued);
    return () => window.removeEventListener('offline-write-queued', onQueued);
  }, []);


  const syncNow = useCallback(async () => {
    if (!offlineWriteEnabled || !online) return;
    setSyncing(true);
    try {
      await syncOutbox();
    } finally {
      setSyncing(false);
      await refresh();
    }
  }, [offlineWriteEnabled, online, refresh]);

  // Replay on reconnect and when the app regains focus.
  useEffect(() => {
    if (online) void syncNow();
  }, [online, syncNow]);

  useEffect(() => {
    const onFocus = () => { if (document.visibilityState === 'visible') void syncNow(); };
    document.addEventListener('visibilitychange', onFocus);
    return () => document.removeEventListener('visibilitychange', onFocus);
  }, [syncNow]);

  const value = useMemo<OfflineContextValue>(() => ({
    online,
    offlineWriteEnabled,
    pending,
    pendingCount: pending.filter((p) => p.state !== 'conflict').length,
    conflicts: pending.filter((p) => p.state === 'conflict'),
    failedCount: pending.filter((p) => p.state === 'failed').length,
    syncing,
    lastSyncAt,
    syncNow,
    retry: async () => { setSyncing(true); try { await retryFailed(); } finally { setSyncing(false); await refresh(); } },
    resolve: async (id, choice) => { await resolveConflict(id, choice); await refresh(); },
    clearCache: async () => { if (userId) { await clearOfflineData(userId); } },
  }), [online, offlineWriteEnabled, pending, syncing, lastSyncAt, syncNow, refresh, userId]);

  return <OfflineCtx.Provider value={value}>{children}</OfflineCtx.Provider>;
}

export function useOffline(): OfflineContextValue {
  const ctx = useContext(OfflineCtx);
  if (!ctx) {
    return {
      online: true,
      offlineWriteEnabled: false,
      pending: [],
      pendingCount: 0,
      conflicts: [],
      failedCount: 0,
      syncing: false,
      lastSyncAt: null,
      syncNow: async () => {},
      retry: async () => {},
      resolve: async () => {},
      clearCache: async () => {},
    };
  }
  return ctx;
}
