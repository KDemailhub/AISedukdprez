/**
 * Write integrity helper.
 *
 * The problem this solves: PostgREST answers an UPDATE or DELETE that RLS
 * filtered to nothing with HTTP 200 and an empty body. `error` is null, so
 * every `if (error) throw` check in the app passes and the UI reports success
 * for a write that never happened.
 *
 * The only reliable signal is rows-affected, and the only way to get it is to
 * ask for the rows back (`.select('id')` → SQL RETURNING). `mutate()` does that
 * check in one place.
 *
 * TIERS
 * -----
 * Tier 1 — the user's authored work (courses, topics, frames, subframes, free
 * frames, presentation steps, media, albums, folders, tags, sentence links,
 * canvas, revisions). Goes through `mutate()`: verified, loud on failure, and
 * it is what drives the "Saved" indicator.
 *
 * Tier 2 — background bookkeeping (app_events, client_errors, audit_log,
 * podcast_plays, ai_usage). MUST NOT go through `mutate()`:
 *   - app_events / client_errors / audit_log allow INSERT to any authenticated
 *     user but restrict SELECT to super-admins. `.select()` compiles to
 *     RETURNING, which needs SELECT privilege on the returned row, so adding it
 *     would break telemetry and error logging for every non-super-admin.
 *   - podcast_plays INSERT requires can_write_tenant(admin_name), so a listener
 *     from another tenant playing a shared course legitimately cannot record a
 *     play. That must stay a quiet no-op, not an error toast mid-podcast.
 * Tier 2 writes stay fire-and-forget, are never surfaced, and never set "Saved".
 */
import { isNetworkError } from '@/lib/offline/state';

export type WriteOp = 'insert' | 'update' | 'delete' | 'upsert';

export interface WriteContext {
  /** Table being written, for diagnostics. */
  table: string;
  op: WriteOp;
  /** Row id when known. */
  id?: string;
  /** Human label for the thing being saved, e.g. "Topic" or "Slide order". */
  label: string;
}

/**
 * A write that the database accepted syntactically but applied to zero rows.
 *
 * Deliberately does NOT assert why. Zero rows means one of: permission denied
 * by a row policy, the row was already deleted, or the filter matched nothing.
 * The client cannot tell these apart and must not pretend otherwise.
 */
export class WriteRejectedError extends Error {
  readonly table: string;
  readonly op: WriteOp;
  readonly rowId?: string;
  readonly label: string;

  constructor(ctx: WriteContext) {
    super(
      `${ctx.label} was not saved. The database accepted the request but changed no rows — ` +
        `you may not have permission to change it, or it may no longer exist.`,
    );
    this.name = 'WriteRejectedError';
    this.table = ctx.table;
    this.op = ctx.op;
    this.rowId = ctx.id;
    this.label = ctx.label;
  }
}

export function isWriteRejected(err: unknown): err is WriteRejectedError {
  return err instanceof WriteRejectedError;
}

/* ------------------------------------------------------------------ *
 * Write status store — the source of truth for the header indicator.
 * ------------------------------------------------------------------ */

export interface WriteRejection {
  id: string;
  label: string;
  table: string;
  op: WriteOp;
  message: string;
  at: number;
}

interface WriteStatus {
  /** Timestamp of the last write the database confirmed by returning a row. */
  lastConfirmedAt: number | null;
  /** In-flight verified writes. */
  inFlight: number;
  /** Unacknowledged rejections, newest first, capped at 20. */
  rejections: WriteRejection[];
}

let status: WriteStatus = { lastConfirmedAt: null, inFlight: 0, rejections: [] };
const listeners = new Set<() => void>();

function emit() {
  status = { ...status };
  listeners.forEach((l) => l());
}

export function subscribeWriteStatus(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function getWriteStatus(): Readonly<WriteStatus> {
  return status;
}

export function clearWriteRejections() {
  status.rejections = [];
  emit();
}

export function dismissWriteRejection(id: string) {
  status.rejections = status.rejections.filter((r) => r.id !== id);
  emit();
}

function recordRejection(ctx: WriteContext, message: string) {
  status.rejections = [
    { id: crypto.randomUUID(), label: ctx.label, table: ctx.table, op: ctx.op, message, at: Date.now() },
    ...status.rejections,
  ].slice(0, 20);
  emit();
}

function recordConfirmed() {
  status.lastConfirmedAt = Date.now();
  emit();
}

/* ------------------------------------------------------------------ *
 * The helper itself.
 * ------------------------------------------------------------------ */

type Postgrestish<T> = PromiseLike<{ data: T[] | T | null; error: { message?: string; code?: string } | null }>;

/**
 * Runs a tier-1 write and verifies it actually changed something.
 *
 * The builder passed in MUST end in `.select(...)` so Postgres returns the
 * affected rows; without it there is nothing to verify.
 *
 * Throws:
 *  - the original PostgrestError for real failures (permission errors that do
 *    report themselves, constraint violations, network drops)
 *  - WriteRejectedError when the request succeeded but touched zero rows
 *
 * Network errors are deliberately NOT recorded as rejections — the offline
 * queue owns those, and double-reporting them would make the header lie in the
 * other direction.
 */
export async function mutate<T = { id: string }>(
  ctx: WriteContext,
  build: () => Postgrestish<T>,
): Promise<T[]> {
  status.inFlight += 1;
  emit();
  try {
    const { data, error } = await build();

    if (error) {
      if (!isNetworkError(error)) {
        recordRejection(ctx, error.message ?? 'Unknown database error');
      }
      throw error;
    }

    const rows = (Array.isArray(data) ? data : data == null ? [] : [data]) as T[];
    if (rows.length === 0) {
      const rejected = new WriteRejectedError(ctx);
      recordRejection(ctx, rejected.message);
      throw rejected;
    }

    recordConfirmed();
    return rows;
  } finally {
    status.inFlight = Math.max(0, status.inFlight - 1);
    emit();
  }
}

/**
 * Result of a multi-row reorder.
 *
 * Reorders are N independent UPDATEs. If some commit and others are refused,
 * the database is genuinely half-reordered — rolling the UI back would hide
 * that. Callers must refetch and tell the user the order is only partly saved.
 */
export interface ReorderOutcome {
  total: number;
  ok: number;
  rejected: number;
  partial: boolean;
}

export async function reorderAll(
  ctx: Omit<WriteContext, 'op' | 'id'>,
  builds: Array<() => Postgrestish<unknown>>,
): Promise<ReorderOutcome> {
  const results = await Promise.allSettled(
    builds.map((b) => mutate({ ...ctx, op: 'update' }, b)),
  );
  const ok = results.filter((r) => r.status === 'fulfilled').length;
  const rejected = results.length - ok;
  return { total: results.length, ok, rejected, partial: rejected > 0 && ok > 0 };
}

/** Tables the `reorder_sequence` database function knows how to reorder. */
export type ReorderTable =
  | 'topic_frames'
  | 'topic_subframes'
  | 'presentation_steps'
  | 'topic_media'
  | 'album_media';

interface RpcClient {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message?: string; code?: string } | null }>;
}

/** The RPC does not exist yet (older deploy) — caller falls back to row-by-row. */
class ReorderUnavailableError extends Error {}

/**
 * Atomic reorder: one database call, one transaction.
 *
 * `reorder_sequence` renumbers every row or raises, so a reorder can no longer
 * half-save. It is NOT security definer, so row rules apply to the caller
 * exactly as they do for a direct UPDATE; a refused row aborts the whole call
 * and nothing is written.
 *
 * Returns a `ReorderOutcome` for call-site compatibility — but `partial` is
 * always false by construction.
 */
export async function reorderAtomic(
  ctx: Omit<WriteContext, 'op' | 'id'>,
  table: ReorderTable,
  ids: string[],
  scopeId?: string,
  client?: RpcClient,
): Promise<ReorderOutcome> {
  if (ids.length === 0) return { total: 0, ok: 0, rejected: 0, partial: false };
  const supa = client ?? ((await import('@/integrations/supabase/client')).supabase as unknown as RpcClient);

  status.inFlight += 1;
  emit();
  try {
    const { data, error } = await supa.rpc('reorder_sequence', {
      _table: table,
      _ids: ids,
      _scope_id: scopeId ?? null,
    });

    if (error) {
      // Function missing on this deployment — let the caller degrade instead
      // of telling the user their reorder failed.
      const msg = error.message ?? '';
      if (error.code === 'PGRST202' || /reorder_sequence.*does not exist|schema cache/i.test(msg)) {
        throw new ReorderUnavailableError(msg);
      }
      if (!isNetworkError(error)) recordRejection({ ...ctx, op: 'update' }, msg || 'Order was not saved');
      throw error;
    }

    const n = typeof data === 'number' ? data : Number(data ?? 0);
    if (n !== ids.length) {
      const rejected = new WriteRejectedError({ ...ctx, op: 'update' });
      recordRejection({ ...ctx, op: 'update' }, rejected.message);
      throw rejected;
    }
    recordConfirmed();
    return { total: ids.length, ok: n, rejected: 0, partial: false };
  } finally {
    status.inFlight = Math.max(0, status.inFlight - 1);
    emit();
  }
}

/**
 * Atomic reorder with a row-by-row fallback, for deployments where the
 * database function is not present yet.
 */
export async function reorderSequence(
  ctx: Omit<WriteContext, 'op' | 'id'>,
  table: ReorderTable,
  ids: string[],
  scopeId: string | undefined,
  fallback: () => Promise<ReorderOutcome>,
): Promise<ReorderOutcome> {
  try {
    return await reorderAtomic(ctx, table, ids, scopeId);
  } catch (err) {
    if (err instanceof ReorderUnavailableError) return await fallback();
    throw err;
  }
}


/**
 * One-call reorder for feature hooks.
 *
 * Tries the atomic database function first (all-or-nothing). Falls back to the
 * row-by-row path only when the function is absent. On failure it refetches so
 * the screen shows what the database actually holds, then throws a message the
 * UI can put in front of the user.
 */
export async function commitReorder(opts: {
  ctx: Omit<WriteContext, 'op' | 'id'>;
  table: ReorderTable;
  ids: string[];
  scopeId?: string;
  fallbackBuilds: Array<() => Postgrestish<unknown>>;
  refetch: () => Promise<void> | void;
}): Promise<void> {
  const { ctx, table, ids, scopeId, fallbackBuilds, refetch } = opts;
  let outcome: ReorderOutcome;
  try {
    outcome = await reorderSequence(ctx, table, ids, scopeId, () =>
      reorderAll(ctx, fallbackBuilds),
    );
  } catch (err) {
    await refetch();
    if (isNetworkError(err as { message?: string })) throw err;
    throw new Error(
      `${ctx.label} was not saved — nothing was changed. Showing what the database actually has.`,
    );
  }
  if (outcome.rejected > 0) {
    await refetch();
    throw new Error(
      outcome.partial
        ? `${ctx.label} only partly saved (${outcome.ok} of ${outcome.total}). Showing what the database actually has.`
        : `${ctx.label} was not saved.`,
    );
  }
}
