/**
 * Single guarded registrar for the app-shell service worker.
 *
 * The worker is only ever registered in the real published app. Dev servers,
 * iframe previews and the `?sw=off` kill switch actively unregister any stale
 * app worker so a cached shell can never strand a user on an old build.
 *
 * Messaging workers (push) are deliberately untouched — only `/sw.js` matches.
 */
const APP_SW_URL = '/sw.js';
const UPDATE_CHECK_INTERVAL_MS = 15 * 60 * 1000;
let appRegistration: ServiceWorkerRegistration | null = null;
let lastUpdateCheck = 0;
let updateReady = false;
const updateListeners = new Set<() => void>();

function announceUpdate() {
  if (updateReady) return;
  updateReady = true;
  updateListeners.forEach((listener) => listener());
}

export function subscribeToAppUpdate(listener: () => void): () => void {
  updateListeners.add(listener);
  if (updateReady) queueMicrotask(listener);
  return () => updateListeners.delete(listener);
}

export async function checkForAppUpdate(force = false): Promise<'updated' | 'current' | 'unavailable'> {
  if (!shouldRegisterServiceWorker()) return 'unavailable';
  const registration = appRegistration ?? await navigator.serviceWorker.getRegistration('/');
  if (!registration) return 'unavailable';
  appRegistration = registration;
  const now = Date.now();
  if (!force && now - lastUpdateCheck < 60_000) return updateReady ? 'updated' : 'current';
  lastUpdateCheck = now;
  try {
    await registration.update();
    const installing = registration.installing;
    if (installing && installing.state !== 'installed' && installing.state !== 'redundant') {
      await new Promise<void>((resolve) => {
        const timeout = window.setTimeout(resolve, 10_000);
        const onState = () => {
          if (installing.state === 'installed' || installing.state === 'redundant') {
            window.clearTimeout(timeout);
            installing.removeEventListener('statechange', onState);
            resolve();
          }
        };
        installing.addEventListener('statechange', onState);
      });
    }
    if (registration.waiting) announceUpdate();
    return updateReady ? 'updated' : 'current';
  } catch {
    return 'unavailable';
  }
}

function isPreviewHost(hostname: string): boolean {
  return (
    hostname.startsWith('id-preview--') ||
    hostname.startsWith('preview--') ||
    hostname === 'lovableproject.com' ||
    hostname.endsWith('.lovableproject.com') ||
    hostname === 'lovableproject-dev.com' ||
    hostname.endsWith('.lovableproject-dev.com') ||
    hostname === 'beta.lovable.dev' ||
    hostname.endsWith('.beta.lovable.dev')
  );
}

export function shouldRegisterServiceWorker(): boolean {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return false;
  if (!import.meta.env.PROD) return false;
  if (window.self !== window.top) return false;
  if (isPreviewHost(window.location.hostname)) return false;
  if (new URLSearchParams(window.location.search).has('sw') &&
      new URLSearchParams(window.location.search).get('sw') === 'off') return false;
  return true;
}

async function unregisterAppWorkers() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.allSettled(
      regs
        .filter((r) => {
          const url = r.active?.scriptURL || r.installing?.scriptURL || r.waiting?.scriptURL || '';
          return url.endsWith(APP_SW_URL);
        })
        .map((r) => r.unregister()),
    );
  } catch {
    /* nothing we can do; never block app start */
  }
}

export async function setupServiceWorker(): Promise<void> {
  if (!shouldRegisterServiceWorker()) {
    await unregisterAppWorkers();
    return;
  }
  try {
    const reg = await navigator.serviceWorker.register(APP_SW_URL, { scope: '/' });
    appRegistration = reg;
    if (reg.waiting) announceUpdate();
    reg.addEventListener('updatefound', () => {
      const next = reg.installing;
      if (!next) return;
      next.addEventListener('statechange', () => {
        if (next.state === 'installed' && navigator.serviceWorker.controller) {
          announceUpdate();
        }
      });
    });
    // With skipWaiting+clientsClaim a new worker activates immediately, so
    // `registration.waiting` is usually never set. The controller swap is the
    // reliable signal that the page is now running against a newer build.
    let hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController) announceUpdate();
      hadController = true;
    });
    const check = () => { void checkForAppUpdate(); };
    window.addEventListener('online', check);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') check();
    });
    window.setInterval(check, UPDATE_CHECK_INTERVAL_MS);
    await checkForAppUpdate(true);
  } catch (err) {
    console.warn('[pwa] service worker registration failed', err);
  }
}
