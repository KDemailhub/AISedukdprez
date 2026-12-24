/**
 * Module-level offline configuration so plain data hooks (useCourses, useMedia)
 * can participate in offline writes without importing React context.
 * The OfflineProvider is the only writer of this state.
 */
interface OfflineRuntimeState {
  /** Offline authoring is only enabled for a verified super-admin session. */
  writeEnabled: boolean;
  userId: string | null;
  adminName: string | null;
  online: boolean;
}

const state: OfflineRuntimeState = {
  writeEnabled: false,
  userId: null,
  adminName: null,
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
};

const listeners = new Set<() => void>();

export function getOfflineState(): Readonly<OfflineRuntimeState> {
  return state;
}

export function setOfflineState(patch: Partial<OfflineRuntimeState>) {
  Object.assign(state, patch);
  listeners.forEach((l) => l());
}

export function subscribeOfflineState(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** True when this device is allowed to queue offline writes at all. */
export function canQueueWrites(): boolean {
  return state.writeEnabled && !!state.userId;
}

/** The app considers itself offline (probe-based state OR the browser flag). */
export function isOffline(): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  return !state.online;
}

export function isNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  const msg = (err as { message?: string })?.message?.toLowerCase() ?? '';
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed') ||
    msg.includes('timeout') ||
    msg.includes('fetch failed')
  );
}

/**
 * A request that failed because the session token was missing/expired on the
 * wire (the request went out as anonymous) rather than because the user really
 * lacks permission. Only meaningful when a verified session exists on device.
 */
export function isAuthDegradedError(err: unknown): boolean {
  const e = err as { code?: string; status?: number; message?: string } | null;
  if (!e) return false;
  const code = e.code ?? '';
  const status = e.status ?? 0;
  const msg = (e.message ?? '').toLowerCase();
  return (
    code === '42501' ||
    code === 'PGRST301' ||
    status === 401 ||
    msg.includes('jwt expired') ||
    msg.includes('invalid claim') ||
    msg.includes('permission denied for function')
  );
}

/** Notify the app that the pending-change queue changed. */
export function emitOutboxChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('offline-outbox-changed'));
  }
}

/** Notify the app that a change was stored locally instead of sent. */
export function emitWriteQueued(label?: string) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('offline-write-queued', { detail: { label } }));
  }
}

