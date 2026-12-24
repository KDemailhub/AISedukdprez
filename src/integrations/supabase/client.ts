/**
 * Google Cloud-backed data, storage, auth, and AI functions client.
 *
 * Exposes the familiar query/storage/auth/functions interface backed 100% by
 * Firebase Authentication, Google Cloud SQL (via Express /api/db & /api/rpc),
 * Cloud SQL media storage (/api/storage), and Google Gemini (/api/functions).
 */
import {
  onAuthStateChanged,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  auth,
  getFirebaseIdToken,
  getStoredAccessSession,
  clearAccessSession,
  onAccessSessionChange,
  signInWithAccessCode,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  updatePassword,
  updateProfile,
  logOut,
  type AccessCodeSession,
} from '@/lib/firebase';

export interface CompatUser {
  id: string;
  email?: string;
  user_metadata: { display_name?: string; full_name?: string; avatar_url?: string };
  app_metadata: Record<string, unknown>;
  created_at?: string;
}

export interface CompatSession {
  access_token: string;
  refresh_token: string;
  expires_at?: number;
  token_type: 'bearer';
  user: CompatUser;
}

function mapFirebaseUser(u: FirebaseUser | null): CompatUser | null {
  if (!u) return null;
  return {
    id: u.uid,
    email: u.email ?? undefined,
    user_metadata: {
      display_name: u.displayName ?? undefined,
      full_name: u.displayName ?? undefined,
      avatar_url: u.photoURL ?? undefined,
    },
    app_metadata: { provider: u.providerData[0]?.providerId ?? 'google' },
    created_at: u.metadata.creationTime,
  };
}

function mapAccessSession(ac: AccessCodeSession | null): CompatSession | null {
  if (!ac) return null;
  return {
    access_token: ac.access_token,
    refresh_token: '',
    expires_at: ac.expires_at,
    token_type: 'bearer',
    user: {
      id: ac.user.id,
      email: ac.user.email,
      user_metadata: {
        display_name: ac.user.display_name ?? undefined,
        full_name: ac.user.display_name ?? undefined,
      },
      app_metadata: { provider: 'access_code' },
    },
  };
}

async function buildCompatSession(u: FirebaseUser | null): Promise<CompatSession | null> {
  if (u) {
    const token = await u.getIdToken();
    return {
      access_token: token,
      refresh_token: '',
      expires_at: Math.floor(Date.now() / 1000) + 3300,
      token_type: 'bearer',
      user: mapFirebaseUser(u)!,
    };
  }
  return mapAccessSession(getStoredAccessSession());
}

const PUBLIC_FUNCTIONS = new Set([
  'access-request-submit',
  'access-request-otp',
  'access-request-verify',
  'healthcheck',
]);

type QueryError = { message: string; code?: string; statusCode?: number; context?: { status?: number } };
type QueryResult<T = any> = { data: T; error: QueryError | null; count?: number | null };

interface FilterClause {
  op: string;
  column: string;
  value: unknown;
  subOp?: string;
}

class CloudQueryBuilder<T = any> implements PromiseLike<QueryResult<T>> {
  private table: string;
  private op: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
  private selectSpec?: string;
  private filters: FilterClause[] = [];
  private orders: Array<{ column: string; ascending?: boolean; nullsFirst?: boolean }> = [];
  private limitVal?: number;
  private rangeVal?: [number, number];
  private countMode?: 'exact' | 'planned' | 'estimated';
  private headOnly = false;
  private isSingle = false;
  private isMaybeSingle = false;
  private returning = false;
  private payload?: unknown;
  private onConflict?: string;
  private ignoreDuplicates?: boolean;

  constructor(table: string) {
    this.table = table;
  }

  select(columns = '*', options?: { count?: 'exact' | 'planned' | 'estimated'; head?: boolean }): this {
    if (this.op !== 'select') {
      this.returning = true;
      this.selectSpec = columns;
    } else {
      this.selectSpec = columns;
      if (options?.count) this.countMode = options.count;
      if (options?.head) this.headOnly = true;
    }
    return this;
  }

  insert(values: Record<string, unknown> | Record<string, unknown>[]): this {
    this.op = 'insert';
    this.payload = values;
    return this;
  }

  update(values: Record<string, unknown>): this {
    this.op = 'update';
    this.payload = values;
    return this;
  }

  upsert(
    values: Record<string, unknown> | Record<string, unknown>[],
    options?: { onConflict?: string; ignoreDuplicates?: boolean },
  ): this {
    this.op = 'upsert';
    this.payload = values;
    this.onConflict = options?.onConflict;
    this.ignoreDuplicates = options?.ignoreDuplicates;
    return this;
  }

  delete(): this {
    this.op = 'delete';
    return this;
  }

  eq(column: string, value: unknown): this {
    this.filters.push({ op: 'eq', column, value });
    return this;
  }

  neq(column: string, value: unknown): this {
    this.filters.push({ op: 'neq', column, value });
    return this;
  }

  gt(column: string, value: unknown): this {
    this.filters.push({ op: 'gt', column, value });
    return this;
  }

  gte(column: string, value: unknown): this {
    this.filters.push({ op: 'gte', column, value });
    return this;
  }

  lt(column: string, value: unknown): this {
    this.filters.push({ op: 'lt', column, value });
    return this;
  }

  lte(column: string, value: unknown): this {
    this.filters.push({ op: 'lte', column, value });
    return this;
  }

  like(column: string, pattern: string): this {
    this.filters.push({ op: 'like', column, value: pattern });
    return this;
  }

  ilike(column: string, pattern: string): this {
    this.filters.push({ op: 'ilike', column, value: pattern });
    return this;
  }

  is(column: string, value: null | boolean): this {
    this.filters.push({ op: 'is', column, value });
    return this;
  }

  in(column: string, values: unknown[]): this {
    this.filters.push({ op: 'in', column, value: values });
    return this;
  }

  contains(column: string, value: unknown): this {
    this.filters.push({ op: 'contains', column, value });
    return this;
  }

  not(column: string, subOp: string, value: unknown): this {
    this.filters.push({ op: 'not', column, subOp, value });
    return this;
  }

  order(column: string, options?: { ascending?: boolean; nullsFirst?: boolean }): this {
    this.orders.push({
      column,
      ascending: options?.ascending ?? true,
      nullsFirst: options?.nullsFirst,
    });
    return this;
  }

  limit(count: number): this {
    this.limitVal = count;
    return this;
  }

  range(from: number, to: number): this {
    this.rangeVal = [from, to];
    return this;
  }

  single(): this {
    this.isSingle = true;
    return this;
  }

  maybeSingle(): this {
    this.isMaybeSingle = true;
    return this;
  }

  private async execute(): Promise<QueryResult<T>> {
    const maxAttempts = this.op === 'select' ? 3 : 1;
    let lastError: QueryError = { message: 'Network error' };

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        const token = await getFirebaseIdToken();
        if (!token) {
          if (this.op === 'select') {
            const empty = this.isSingle || this.isMaybeSingle || this.headOnly ? null : [];
            return { data: empty as T, error: null, count: this.countMode ? 0 : null };
          }
          return { data: null as T, error: { message: 'Not signed in', code: '401' } };
        }

        const resp = await fetch(`/api/db/${encodeURIComponent(this.table)}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            op: this.op,
            select: this.selectSpec,
            filters: this.filters,
            orders: this.orders,
            limit: this.limitVal,
            range: this.rangeVal,
            count: this.countMode,
            head: this.headOnly,
            single: this.isSingle,
            maybeSingle: this.isMaybeSingle,
            returning: this.returning,
            payload: this.payload,
            onConflict: this.onConflict,
            ignoreDuplicates: this.ignoreDuplicates,
          }),
        });

        // Retry transient gateway/cold-start 502/503/504 responses on idempotent reads
        if (
          this.op === 'select' &&
          (resp.status === 502 || resp.status === 503 || resp.status === 504) &&
          attempt < maxAttempts - 1
        ) {
          await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
          continue;
        }

        const json = await resp.json().catch(() => ({
          data: null,
          error: { message: `Request failed (${resp.status})` },
        }));

        // If an Access Code session expired or was revoked by code rotation, clear immediately
        if (
          (resp.status === 401 || (resp.status === 403 && json?.code === 'ACCESS_EXPIRED')) &&
          !auth.currentUser &&
          getStoredAccessSession()
        ) {
          clearAccessSession();
        }

        if (!resp.ok && !json.error) {
          return {
            data: null as T,
            error: { message: `Request failed (${resp.status})`, statusCode: resp.status },
          };
        }
        return {
          data: json.data ?? null,
          error: json.error ?? null,
          count: json.count ?? null,
        };
      } catch (err: any) {
        lastError = { message: err?.message || 'Network error' };
        if (this.op === 'select' && attempt < maxAttempts - 1) {
          await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
          continue;
        }
      }
    }

    return {
      data: null as T,
      error: lastError,
    };
  }

  then<TResult1 = QueryResult<T>, TResult2 = never>(
    onfulfilled?: ((value: QueryResult<T>) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }
}

function encodeStoragePath(path: string): string {
  return path
    .replace(/^\/+/, '')
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

function createStorageBucketClient(bucket: string) {
  return {
    async upload(
      path: string,
      fileBody: Blob | File | ArrayBuffer | Uint8Array | string,
      options?: { contentType?: string; upsert?: boolean; cacheControl?: string },
    ) {
      try {
        const token = await getFirebaseIdToken();
        if (!token) return { data: null, error: { message: 'Not signed in', statusCode: 401 } };

        const contentType =
          options?.contentType ||
          (fileBody instanceof Blob && fileBody.type ? fileBody.type : 'application/octet-stream');

        const resp = await fetch(
          `/api/storage/${encodeURIComponent(bucket)}/upload/${encodeStoragePath(path)}?upsert=${
            options?.upsert ? 'true' : 'false'
          }`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': contentType,
              'x-content-type': contentType,
              'x-upsert': options?.upsert ? 'true' : 'false',
            },
            body: fileBody as BodyInit,
          },
        );
        const json = await resp.json().catch(() => ({ error: { message: `Upload failed (${resp.status})` } }));
        if (!resp.ok) {
          return {
            data: null,
            error: {
              message: json?.error?.message || `Upload failed (${resp.status})`,
              statusCode: resp.status,
            },
          };
        }
        return { data: json.data, error: null };
      } catch (err: any) {
        return { data: null, error: { message: err?.message || 'Upload failed' } };
      }
    },

    getPublicUrl(path: string) {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      return {
        data: {
          publicUrl: `${origin}/api/storage/${encodeURIComponent(bucket)}/object/${encodeStoragePath(path)}`,
        },
      };
    },

    async createSignedUrl(path: string, expiresIn = 60 * 60 * 8) {
      try {
        const token = await getFirebaseIdToken();
        if (!token) return { data: null, error: { message: 'Not signed in' } };
        const resp = await fetch(`/api/storage/${encodeURIComponent(bucket)}/sign`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ path, expiresIn }),
        });
        const json = await resp.json();
        return { data: json.data ?? null, error: json.error ?? null };
      } catch (err: any) {
        return { data: null, error: { message: err?.message || 'Failed to sign URL' } };
      }
    },

    async createSignedUrls(paths: string[], expiresIn = 60 * 60 * 8) {
      try {
        const token = await getFirebaseIdToken();
        if (!token) return { data: [], error: null };
        const resp = await fetch(`/api/storage/${encodeURIComponent(bucket)}/sign-batch`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ paths, expiresIn }),
        });
        const json = await resp.json();
        return { data: json.data ?? [], error: json.error ?? null };
      } catch (err: any) {
        return { data: null, error: { message: err?.message || 'Failed to sign URLs' } };
      }
    },

    async list(prefix = '', options?: { limit?: number; offset?: number }) {
      try {
        const token = await getFirebaseIdToken();
        if (!token) return { data: [], error: null };
        const resp = await fetch(`/api/storage/${encodeURIComponent(bucket)}/list`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ prefix, limit: options?.limit ?? 100, offset: options?.offset ?? 0 }),
        });
        const json = await resp.json();
        return { data: json.data ?? [], error: json.error ?? null };
      } catch (err: any) {
        return { data: null, error: { message: err?.message || 'List failed' } };
      }
    },

    async remove(paths: string[]) {
      try {
        const token = await getFirebaseIdToken();
        if (!token) return { data: null, error: { message: 'Not signed in' } };
        const resp = await fetch(`/api/storage/${encodeURIComponent(bucket)}/remove`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ paths }),
        });
        const json = await resp.json();
        return { data: json.data ?? null, error: json.error ?? null };
      } catch (err: any) {
        return { data: null, error: { message: err?.message || 'Remove failed' } };
      }
    },

    async download(path: string) {
      try {
        const token = await getFirebaseIdToken();
        const resp = await fetch(
          `/api/storage/${encodeURIComponent(bucket)}/object/${encodeStoragePath(path)}`,
          {
            headers: token ? { Authorization: `Bearer ${token}` } : {},
          },
        );
        if (!resp.ok) {
          return { data: null, error: { message: `Download failed (${resp.status})` } };
        }
        const blob = await resp.blob();
        return { data: blob, error: null };
      } catch (err: any) {
        return { data: null, error: { message: err?.message || 'Download failed' } };
      }
    },
  };
}

const compatAuth = {
  onAuthStateChange(callback: (event: string, session: CompatSession | null) => void) {
    let initialized = false;
    const unsubscribeFb = onAuthStateChanged(auth, async (fbUser) => {
      const sess = await buildCompatSession(fbUser);
      const evt = !initialized
        ? 'INITIAL_SESSION'
        : sess
          ? 'SIGNED_IN'
          : 'SIGNED_OUT';
      initialized = true;
      callback(evt, sess);
    });
    const unsubscribeAc = onAccessSessionChange((acSession) => {
      if (auth.currentUser) return;
      const sess = mapAccessSession(acSession);
      callback(sess ? 'SIGNED_IN' : 'SIGNED_OUT', sess);
    });
    return {
      data: {
        subscription: {
          unsubscribe: () => {
            unsubscribeFb();
            unsubscribeAc();
          },
        },
      },
    };
  },

  async getSession() {
    await auth.authStateReady();
    const sess = await buildCompatSession(auth.currentUser);
    return { data: { session: sess }, error: null };
  },

  async getUser() {
    await auth.authStateReady();
    if (auth.currentUser) {
      return { data: { user: mapFirebaseUser(auth.currentUser) }, error: null };
    }
    const ac = mapAccessSession(getStoredAccessSession());
    return { data: { user: ac?.user ?? null }, error: null };
  },

  async refreshSession() {
    await auth.authStateReady();
    if (auth.currentUser) {
      try {
        const token = await auth.currentUser.getIdToken(true);
        const user = mapFirebaseUser(auth.currentUser)!;
        const session: CompatSession = {
          access_token: token,
          refresh_token: '',
          expires_at: Math.floor(Date.now() / 1000) + 3300,
          token_type: 'bearer',
          user,
        };
        return { data: { session, user }, error: null };
      } catch (err: any) {
        return { data: { session: null, user: null }, error: { message: err?.message || 'Refresh failed' } };
      }
    }
    const ac = mapAccessSession(getStoredAccessSession());
    if (ac) {
      return { data: { session: ac, user: ac.user }, error: null };
    }
    return { data: { session: null, user: null }, error: { message: 'No active session' } };
  },

  async signInWithAccessCode({ email, accessCode }: { email: string; accessCode: string }) {
    const res = await signInWithAccessCode(email, accessCode);
    if (res.error || !res.session) {
      return { data: { user: null, session: null }, error: { message: res.error || 'Invalid email or access code.', code: res.code } };
    }
    const session = mapAccessSession(res.session)!;
    return { data: { user: session.user, session }, error: null };
  },

  async signInWithPassword({ email, password }: { email: string; password: string }) {
    try {
      const cred = await signInWithEmailAndPassword(auth, email, password);
      const session = await buildCompatSession(cred.user);
      return { data: { user: session?.user ?? null, session }, error: null };
    } catch (err: any) {
      const msg =
        err?.code === 'auth/operation-not-allowed'
          ? 'Please use "Continue with Google" or your Access Code to sign in.'
          : err?.message || 'Sign-in failed';
      return { data: { user: null, session: null }, error: { message: msg } };
    }
  },

  async signUp({
    email,
    password,
    options,
  }: {
    email: string;
    password: string;
    options?: { emailRedirectTo?: string; data?: { display_name?: string } };
  }) {
    try {
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      if (options?.data?.display_name) {
        await updateProfile(cred.user, { displayName: options.data.display_name }).catch(() => {});
      }
      const session = await buildCompatSession(cred.user);
      return { data: { user: session?.user ?? null, session }, error: null };
    } catch (err: any) {
      const msg =
        err?.code === 'auth/operation-not-allowed'
          ? 'Please use "Continue with Google" or Request Access to join this workspace.'
          : err?.message || 'Sign-up failed';
      return { data: { user: null, session: null }, error: { message: msg } };
    }
  },

  async resetPasswordForEmail(email: string, _options?: { redirectTo?: string }) {
    try {
      await sendPasswordResetEmail(auth, email);
      return { data: {}, error: null };
    } catch (err: any) {
      return { data: null, error: { message: err?.message || 'Could not send reset email' } };
    }
  },

  async updateUser({ password }: { password?: string }) {
    await auth.authStateReady();
    if (!auth.currentUser) {
      return { data: { user: null }, error: { message: 'Not signed in' } };
    }
    try {
      if (password) {
        await updatePassword(auth.currentUser, password);
      }
      return { data: { user: mapFirebaseUser(auth.currentUser) }, error: null };
    } catch (err: any) {
      return { data: { user: null }, error: { message: err?.message || 'Failed to update password' } };
    }
  },

  async setSession(_tokens: unknown) {
    const sess = await buildCompatSession(auth.currentUser);
    return { data: { session: sess, user: sess?.user ?? null }, error: null };
  },

  async signOut(_options?: { scope?: 'global' | 'local' | 'others' }) {
    try {
      closeRealtimeHub();
      await logOut();
      return { error: null };
    } catch (err: any) {
      return { error: { message: err?.message || 'Sign out failed' } };
    }
  },

  mfa: {
    async getAuthenticatorAssuranceLevel() {
      return { data: { currentLevel: 'aal1', nextLevel: 'aal1' }, error: null };
    },
    async listFactors() {
      return { data: { totp: [], phone: [], all: [] }, error: null };
    },
    async enroll(_opts: unknown) {
      return {
        data: null,
        error: { message: 'Two-factor authentication is managed by your Google Account security settings.' },
      };
    },
    async challenge(_opts: unknown) {
      return { data: null, error: { message: 'Managed via Google Account 2-Step Verification.' } };
    },
    async verify(_opts: unknown) {
      return { data: null, error: { message: 'Managed via Google Account 2-Step Verification.' } };
    },
    async unenroll(_opts: unknown) {
      return { data: null, error: { message: 'Managed via Google Account 2-Step Verification.' } };
    },
  },

  oauth: {
    async getAuthorizationDetails(_id: string) {
      return { data: null, error: { message: 'External OAuth consent is not enabled on this deployment.' } };
    },
    async approveAuthorization(_id: string) {
      return { data: null, error: { message: 'External OAuth consent is not enabled.' } };
    },
    async denyAuthorization(_id: string) {
      return { data: null, error: { message: 'External OAuth consent is not enabled.' } };
    },
  },
};

// ---------------------------------------------------------------------------
// Live Multi-Device Sync: Single Shared SSE Stream + Tab-Focus Refresh
// ---------------------------------------------------------------------------
interface RealtimeListener {
  table?: string;
  event?: string;
  callback: (payload: { eventType: string; table?: string; new: Record<string, unknown>; old: Record<string, unknown> }) => void;
}

const activeChannels = new Map<object, RealtimeListener[]>();
let sseSource: EventSource | null = null;
let sseReconnectTimer: ReturnType<typeof setTimeout> | null = null;
let sseBackoffMs = 2000;
let visibilityBound = false;
let lastFocusBroadcast = 0;

function totalListeners(): number {
  let n = 0;
  for (const list of activeChannels.values()) n += list.length;
  return n;
}

function dispatchRealtimeEvent(table: string | undefined, eventType: string) {
  for (const listeners of activeChannels.values()) {
    for (const l of listeners) {
      const tableMatch = !table || !l.table || l.table === table;
      const eventMatch = !l.event || l.event === '*' || l.event.toUpperCase() === eventType.toUpperCase();
      if (tableMatch && eventMatch) {
        try {
          l.callback({ eventType, table, new: {}, old: {} });
        } catch {
          /* ignore subscriber errors */
        }
      }
    }
  }
}

function closeRealtimeHub() {
  if (sseReconnectTimer) {
    clearTimeout(sseReconnectTimer);
    sseReconnectTimer = null;
  }
  if (sseSource) {
    sseSource.close();
    sseSource = null;
  }
}

async function ensureRealtimeHub() {
  if (typeof window === 'undefined' || typeof EventSource === 'undefined') return;
  if (totalListeners() === 0) {
    closeRealtimeHub();
    return;
  }

  if (!visibilityBound) {
    visibilityBound = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && totalListeners() > 0) {
        const now = Date.now();
        if (now - lastFocusBroadcast > 5000) {
          lastFocusBroadcast = now;
          dispatchRealtimeEvent(undefined, 'UPDATE');
        }
        if (!sseSource || sseSource.readyState === EventSource.CLOSED) {
          void ensureRealtimeHub();
        }
      }
    });
  }

  if (sseSource && sseSource.readyState !== EventSource.CLOSED) return;

  const token = await getFirebaseIdToken();
  if (!token || totalListeners() === 0) return;

  try {
    const src = new EventSource(`/api/realtime/events?token=${encodeURIComponent(token)}`);
    sseSource = src;

    src.onopen = () => {
      sseBackoffMs = 2000;
    };

    src.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data);
        if (data?.table) {
          dispatchRealtimeEvent(data.table, data.eventType || '*');
        }
      } catch {
        /* ignore heartbeat/non-JSON frames */
      }
    };

    src.onerror = () => {
      src.close();
      if (sseSource === src) sseSource = null;
      if (totalListeners() > 0 && !sseReconnectTimer) {
        const delay = sseBackoffMs;
        sseBackoffMs = Math.min(sseBackoffMs * 2, 15000);
        sseReconnectTimer = setTimeout(() => {
          sseReconnectTimer = null;
          void ensureRealtimeHub();
        }, delay);
      }
    };
  } catch {
    /* SSE unavailable — tab-focus refresh still active */
  }
}

export const supabase = {
  auth: compatAuth,

  from<T = any>(table: string) {
    return new CloudQueryBuilder<T>(table);
  },

  async rpc<T = any>(fn: string, args: Record<string, unknown> = {}): Promise<QueryResult<T>> {
    try {
      const token = await getFirebaseIdToken();
      if (!token) {
        return { data: null as T, error: { message: 'Not signed in', code: '401' } };
      }
      const resp = await fetch(`/api/rpc/${encodeURIComponent(fn)}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(args),
      });
      const json = await resp.json().catch(() => ({ data: null, error: { message: `RPC failed (${resp.status})` } }));
      return { data: json.data ?? null, error: json.error ?? null };
    } catch (err: any) {
      return { data: null as T, error: { message: err?.message || 'RPC error' } };
    }
  },

  storage: {
    from(bucket: string) {
      return createStorageBucketClient(bucket);
    },
  },

  functions: {
    async invoke<T = any>(
      fnName: string,
      options?: { body?: unknown; headers?: Record<string, string> },
    ): Promise<{ data: T | null; error: QueryError | null }> {
      try {
        const token = await getFirebaseIdToken();
        if (!token && !PUBLIC_FUNCTIONS.has(fnName)) {
          return { data: null, error: { message: 'You must be signed in.', context: { status: 401 } } };
        }
        const headers: Record<string, string> = {
          ...(options?.headers ?? {}),
        };
        if (token) {
          headers['Authorization'] = `Bearer ${token}`;
        }
        let body: BodyInit | undefined;
        if (options?.body instanceof FormData) {
          body = options.body;
        } else if (options?.body !== undefined) {
          headers['Content-Type'] = 'application/json';
          body = JSON.stringify(options.body);
        }

        const resp = await fetch(`/api/functions/${encodeURIComponent(fnName)}`, {
          method: 'POST',
          headers,
          body,
        });

        const json = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          return {
            data: null,
            error: {
              message: json?.error || `Function '${fnName}' failed (${resp.status})`,
              context: { status: resp.status },
            },
          };
        }
        return { data: json as T, error: null };
      } catch (err: any) {
        return { data: null, error: { message: err?.message || 'Network error' } };
      }
    },
  },

  channel(_name: string) {
    const pending: RealtimeListener[] = [];
    const ch = {
      on(type: string, filterOrCb: any, maybeCb?: any) {
        if (type === 'postgres_changes') {
          const filter = typeof filterOrCb === 'object' && filterOrCb ? filterOrCb : {};
          const cb = typeof maybeCb === 'function' ? maybeCb : typeof filterOrCb === 'function' ? filterOrCb : null;
          if (cb) {
            pending.push({
              table: typeof filter.table === 'string' ? filter.table : undefined,
              event: typeof filter.event === 'string' ? filter.event : '*',
              callback: cb,
            });
          }
        }
        return ch;
      },
      subscribe(statusCb?: (status: string) => void) {
        activeChannels.set(ch, pending);
        void ensureRealtimeHub();
        statusCb?.('SUBSCRIBED');
        return ch;
      },
      unsubscribe() {
        activeChannels.delete(ch);
        if (totalListeners() === 0) closeRealtimeHub();
        return Promise.resolve('ok');
      },
    };
    return ch;
  },

  removeChannel(ch: unknown) {
    if (ch && typeof ch === 'object') {
      activeChannels.delete(ch);
      if (totalListeners() === 0) closeRealtimeHub();
    }
    return Promise.resolve('ok');
  },
} as any;
