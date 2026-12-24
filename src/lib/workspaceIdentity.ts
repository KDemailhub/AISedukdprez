export type WorkspaceIdentityStorage = 'localStorage' | 'sessionStorage' | 'memory';

const WORKSPACE_USER_ID_KEY = 'inkd_workspace_user_id';

const memoryStore = new Map<string, string>();

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function generateUuid(): string {
  // Browser-safe UUID generator
  try {
    const c = typeof globalThis !== 'undefined' ? (globalThis as any).crypto : undefined;
    if (c && typeof c.randomUUID === 'function') {
      return c.randomUUID();
    }

    const bytes = new Uint8Array(16);
    if (c && typeof c.getRandomValues === 'function') {
      c.getRandomValues(bytes);
    } else {
      for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
    }

    // Set version + variant bits
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;

    const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  } catch {
    // Ultimate fallback
    return `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`;
  }
}

function canUseStorage(storageType: 'localStorage' | 'sessionStorage'): boolean {
  try {
    if (typeof window === 'undefined') return false;
    const storage = storageType === 'localStorage' ? window.localStorage : window.sessionStorage;
    if (!storage) return false;
    const testKey = '__inkd_storage_test__';
    storage.setItem(testKey, '1');
    storage.removeItem(testKey);
    return true;
  } catch {
    return false;
  }
}

function getFirstAvailableStorage(): WorkspaceIdentityStorage {
  if (typeof window === 'undefined') return 'memory';
  if (canUseStorage('localStorage')) return 'localStorage';
  if (canUseStorage('sessionStorage')) return 'sessionStorage';
  return 'memory';
}

function readFrom(backend: WorkspaceIdentityStorage): string | null {
  try {
    if (typeof window === 'undefined') return memoryStore.get(WORKSPACE_USER_ID_KEY) ?? null;
    if (backend === 'localStorage') return window.localStorage.getItem(WORKSPACE_USER_ID_KEY);
    if (backend === 'sessionStorage') return window.sessionStorage.getItem(WORKSPACE_USER_ID_KEY);
    return memoryStore.get(WORKSPACE_USER_ID_KEY) ?? null;
  } catch {
    return memoryStore.get(WORKSPACE_USER_ID_KEY) ?? null;
  }
}

function writeTo(backend: WorkspaceIdentityStorage, value: string): void {
  try {
    if (typeof window === 'undefined') {
      memoryStore.set(WORKSPACE_USER_ID_KEY, value);
      return;
    }
    if (backend === 'localStorage') {
      window.localStorage.setItem(WORKSPACE_USER_ID_KEY, value);
    } else if (backend === 'sessionStorage') {
      window.sessionStorage.setItem(WORKSPACE_USER_ID_KEY, value);
    } else {
      memoryStore.set(WORKSPACE_USER_ID_KEY, value);
    }
  } catch {
    // If persistence is blocked (sandboxed iframes), fall back to memory.
    memoryStore.set(WORKSPACE_USER_ID_KEY, value);
  }
}

/**
 * Returns a stable UUID to use as the app's workspace identity when Supabase Auth session is missing.
 * This fixes uploads/creates when running in embeds/custom domains where Auth may not be present.
 */
export function getOrCreateWorkspaceUserId(): { userId: string; storage: WorkspaceIdentityStorage } {
  try {
    const storage = getFirstAvailableStorage();
    const existing = readFrom(storage);
    if (existing && isUuid(existing)) {
      return { userId: existing, storage };
    }

    const userId = generateUuid();
    writeTo(storage, userId);
    return { userId, storage };
  } catch {
    // Complete fallback
    const userId = generateUuid();
    memoryStore.set(WORKSPACE_USER_ID_KEY, userId);
    return { userId, storage: 'memory' };
  }
}
