import { useState } from 'react';
import { getOrCreateWorkspaceUserId, WorkspaceIdentityStorage } from '@/lib/workspaceIdentity';

interface WorkspaceIdentity {
  userId: string;
  storage: WorkspaceIdentityStorage;
}

export function useWorkspaceUserId(): WorkspaceIdentity {
  // Use useState with lazy initializer so the value is computed once and cached.
  const [identity] = useState<WorkspaceIdentity>(() => {
    try {
      return getOrCreateWorkspaceUserId();
    } catch {
      // Ultimate fallback if everything fails
      const fallbackId =
        typeof crypto !== 'undefined' && typeof (crypto as any).randomUUID === 'function'
          ? (crypto as any).randomUUID()
          : `fallback-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      return { userId: fallbackId, storage: 'memory' as const };
    }
  });
  return identity;
}
