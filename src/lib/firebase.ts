import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  updatePassword,
  updateProfile,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

export interface AccessCodeSession {
  access_token: string;
  expires_at: number; // unix seconds
  user: {
    id: string;
    email: string;
    display_name?: string | null;
  };
}

const ACCESS_SESSION_KEY = 'inkd_access_session';
const accessSessionListeners = new Set<(session: AccessCodeSession | null) => void>();

function notifyAccessSessionListeners(session: AccessCodeSession | null) {
  for (const listener of accessSessionListeners) {
    try {
      listener(session);
    } catch {
      /* ignore listener errors */
    }
  }
}

export function onAccessSessionChange(listener: (session: AccessCodeSession | null) => void): () => void {
  accessSessionListeners.add(listener);
  return () => {
    accessSessionListeners.delete(listener);
  };
}

export function getStoredAccessSession(): AccessCodeSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(ACCESS_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AccessCodeSession;
    if (!parsed?.access_token || !parsed?.user?.id || !parsed?.expires_at) {
      window.sessionStorage.removeItem(ACCESS_SESSION_KEY);
      return null;
    }
    if (parsed.expires_at * 1000 <= Date.now()) {
      window.sessionStorage.removeItem(ACCESS_SESSION_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function setStoredAccessSession(session: AccessCodeSession | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!session) {
      window.sessionStorage.removeItem(ACCESS_SESSION_KEY);
    } else {
      window.sessionStorage.setItem(ACCESS_SESSION_KEY, JSON.stringify(session));
    }
  } catch {
    /* ignore storage quota errors */
  }
  notifyAccessSessionListeners(session);
}

export function clearAccessSession(): void {
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem(ACCESS_SESSION_KEY);
      // Clear any master unlock markers on sign-out
      const toRemove: string[] = [];
      for (let i = 0; i < window.sessionStorage.length; i++) {
        const key = window.sessionStorage.key(i);
        if (key && key.startsWith('inkd_master_unlocked:')) {
          toRemove.push(key);
        }
      }
      for (const k of toRemove) window.sessionStorage.removeItem(k);
    } catch {
      /* ignore */
    }
  }
  notifyAccessSessionListeners(null);
}

export async function signInWithAccessCode(
  email: string,
  accessCode: string,
): Promise<{ session: AccessCodeSession | null; error: string | null; code?: string }> {
  try {
    const resp = await fetch('/api/auth/access-code-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.trim(), accessCode: accessCode.trim() }),
    });
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok || !json.access_token) {
      return {
        session: null,
        error: json?.error || 'Invalid email or access code.',
        code: json?.code,
      };
    }
    const session: AccessCodeSession = {
      access_token: json.access_token,
      expires_at: json.expires_at,
      user: json.user,
    };
    // Ensure any stale Firebase session is cleared so there is one unambiguous active identity
    if (auth.currentUser) {
      await signOut(auth).catch(() => {});
    }
    setStoredAccessSession(session);
    return { session, error: null };
  } catch (err: any) {
    return { session: null, error: err?.message || 'Network error. Please try again.' };
  }
}

export const signInWithGoogle = () => signInWithPopup(auth, googleAuthProvider);

export const logOut = async () => {
  clearAccessSession();
  await signOut(auth).catch(() => {});
};

export {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  updatePassword,
  updateProfile,
};

export async function getFirebaseIdToken(forceRefresh = false): Promise<string | null> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (user) {
    return user.getIdToken(forceRefresh);
  }
  const acSession = getStoredAccessSession();
  return acSession?.access_token ?? null;
}

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const token = await getFirebaseIdToken();
  if (!token) {
    throw new Error('User must be signed in.');
  }
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}
