import { putOutboxEntry, type OfflineEntity, type OfflineOp, type OutboxEntry } from './db';
import {
  canQueueWrites,
  emitOutboxChanged,
  emitWriteQueued,
  getOfflineState,
  isAuthDegradedError,
  isNetworkError,
  isOffline,
} from './state';


export interface OfflineWriteDescriptor {
  entity: OfflineEntity;
  op: OfflineOp;
  /** Row id. For inserts this MUST be generated on the device (crypto.randomUUID). */
  entityId: string;
  patch: Record<string, unknown>;
  /** `updated_at` value the device based this edit on. */
  baseUpdatedAt?: string | null;
  label?: string;
}

export interface OfflineWriteResult<T> {
  queued: boolean;
  data: T | null;
}

async function enqueue(d: OfflineWriteDescriptor) {
  const { userId } = getOfflineState();
  const entry: OutboxEntry = {
    id: crypto.randomUUID(),
    entity: d.entity,
    op: d.op,
    entityId: d.entityId,
    patch: d.patch,
    baseUpdatedAt: d.baseUpdatedAt ?? null,
    userId: userId as string,
    createdAt: Date.now(),
    state: 'pending',
    attempts: 0,
    label: d.label,
  };
  await putOutboxEntry(entry);
  emitOutboxChanged();
  emitWriteQueued(d.label);
}


/**
 * Single write funnel. Performs the write online when possible; when the device
 * is offline (or the request fails with a network error) the change is queued
 * for a later, idempotent replay instead of surfacing an error to the user.
 *
 * Throws for real (non-network) errors — permission failures must never be
 * silently swallowed into the queue.
 */
export async function offlineWrite<T>(
  d: OfflineWriteDescriptor,
  run: () => Promise<T>,
): Promise<OfflineWriteResult<T>> {
  if (isOffline() && canQueueWrites()) {
    await enqueue(d);
    return { queued: true, data: null };
  }

  try {
    const data = await run();
    return { queued: false, data };
  } catch (err) {
    // Network failure, or a token that expired mid-flight so the request went
    // out anonymous — both mean "not really online", so keep the user's work.
    if (canQueueWrites() && (isNetworkError(err) || isAuthDegradedError(err))) {
      await enqueue(d);
      return { queued: true, data: null };
    }
    throw err;
  }

}

/** New rows always get their final id on the device so replay can't duplicate. */
export function newId(): string {
  return crypto.randomUUID();
}
