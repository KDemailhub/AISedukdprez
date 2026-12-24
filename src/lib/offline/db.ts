import { openDB, type IDBPDatabase } from 'idb';

export type OfflineEntity = 'course' | 'topic' | 'course_canvas' | 'topic_frame' | 'topic_media' | 'sentence_media_link';
export type OfflineOp = 'insert' | 'update' | 'delete';
export type OutboxState = 'pending' | 'conflict' | 'failed';

export interface OutboxEntry {
  /** Unique id of this queued change — makes replay idempotent. */
  id: string;
  entity: OfflineEntity;
  op: OfflineOp;
  /** Primary key of the affected row (client-generated for inserts). */
  entityId: string;
  /** Only the fields that were actually touched. */
  patch: Record<string, unknown>;
  /** `updated_at` of the row as this device last saw it (null for inserts). */
  baseUpdatedAt: string | null;
  userId: string;
  createdAt: number;
  state: OutboxState;
  attempts: number;
  lastError?: string;
  /** Server row captured when a conflict was detected. */
  serverRow?: Record<string, unknown> | null;
  /** Human label used in the conflict UI. */
  label?: string;
}

interface SnapshotRecord {
  key: string;
  userId: string;
  data: unknown;
  savedAt: number;
}

const DB_NAME = 'edukd-offline';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase> | null = null;

function getDb() {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('snapshot')) {
          db.createObjectStore('snapshot', { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains('outbox')) {
          const s = db.createObjectStore('outbox', { keyPath: 'id' });
          s.createIndex('createdAt', 'createdAt');
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'key' });
        }
      },
    });
  }
  return dbPromise;
}

export function isOfflineStorageAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

/* ---------------------------------- snapshot --------------------------------- */

export async function saveSnapshot(userId: string, name: string, data: unknown) {
  if (!isOfflineStorageAvailable() || !userId) return;
  try {
    const db = await getDb();
    const rec: SnapshotRecord = { key: `${userId}:${name}`, userId, data, savedAt: Date.now() };
    await db.put('snapshot', rec);
  } catch (e) {
    console.warn('[offline] snapshot save failed', e);
  }
}

export async function readSnapshot<T>(userId: string, name: string): Promise<T | null> {
  if (!isOfflineStorageAvailable() || !userId) return null;
  try {
    const db = await getDb();
    const rec = (await db.get('snapshot', `${userId}:${name}`)) as SnapshotRecord | undefined;
    return (rec?.data as T) ?? null;
  } catch {
    return null;
  }
}

/* ----------------------------------- outbox ---------------------------------- */

export async function putOutboxEntry(entry: OutboxEntry) {
  const db = await getDb();
  await db.put('outbox', entry);
}

export async function listOutbox(userId?: string): Promise<OutboxEntry[]> {
  if (!isOfflineStorageAvailable()) return [];
  try {
    const db = await getDb();
    const all = (await db.getAll('outbox')) as OutboxEntry[];
    return all
      .filter((e) => !userId || e.userId === userId)
      .sort((a, b) => a.createdAt - b.createdAt);
  } catch {
    return [];
  }
}

export async function deleteOutboxEntry(id: string) {
  const db = await getDb();
  await db.delete('outbox', id);
}

export async function clearOfflineData(userId: string) {
  const db = await getDb();
  const snaps = (await db.getAll('snapshot')) as SnapshotRecord[];
  await Promise.all(
    snaps.filter((s) => s.userId === userId).map((s) => db.delete('snapshot', s.key)),
  );
}

/* ------------------------------------ meta ----------------------------------- */

export async function setMeta(key: string, value: unknown) {
  const db = await getDb();
  await db.put('meta', { key, value });
}

export async function getMeta<T>(key: string): Promise<T | null> {
  if (!isOfflineStorageAvailable()) return null;
  try {
    const db = await getDb();
    const rec = (await db.get('meta', key)) as { value: T } | undefined;
    return rec?.value ?? null;
  } catch {
    return null;
  }
}
