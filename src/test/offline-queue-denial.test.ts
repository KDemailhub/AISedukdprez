import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Proof 3 — a queued offline change must SURVIVE an RLS-refused replay.
 *
 * The fake database below behaves exactly like PostgREST under row-level
 * security: the UPDATE/DELETE is accepted (HTTP 200, error null) but affects
 * zero rows, so `.select('id')` returns an empty array.
 */

const serverRows: Record<string, any[]> = { topics: [], topic_frames: [] };
let denyWrites = true;

function builderResult(rowsAffected: any[]) {
  return {
    select: async () => ({ data: rowsAffected, error: null }),
  };
}

function table(name: string) {
  const t = serverRows[name];
  return {
    select: () => {
      const filters: Array<[string, unknown]> = [];
      const chain: any = {
        eq: (c: string, v: unknown) => { filters.push([c, v]); return chain; },
        maybeSingle: async () => ({ data: t.find((r) => filters.every(([c, v]) => r[c] === v)) ?? null, error: null }),
      };
      return chain;
    },
    update: (patch: any) => ({
      eq: (_c: string, v: string) => {
        if (denyWrites) return builderResult([]); // RLS drops it: 200, zero rows
        const r = t.find((x) => x.id === v);
        if (r) Object.assign(r, patch, { updated_at: new Date().toISOString() });
        return builderResult(r ? [{ id: v }] : []);
      },
    }),
    delete: () => ({ eq: (_c: string, v: string) => builderResult(denyWrites ? [] : [{ id: v }]) }),
    insert: async () => ({ error: null }),
  };
}

vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: (n: string) => table(n) } }));

let outbox: any[] = [];
vi.mock('@/lib/offline/db', () => ({
  listOutbox: async () => [...outbox].sort((a, b) => a.createdAt - b.createdAt),
  putOutboxEntry: async (e: any) => {
    const i = outbox.findIndex((x) => x.id === e.id);
    if (i >= 0) outbox[i] = e; else outbox.push(e);
  },
  deleteOutboxEntry: async (id: string) => { outbox = outbox.filter((e) => e.id !== id); },
  setMeta: async () => {},
}));

import { setOfflineState } from '@/lib/offline/state';
import { syncOutbox, retryFailed } from '@/lib/offline/sync';

const QUEUED_PATCH = { title: 'Bonding — rewritten offline on the train', content: '<p>90 minutes of work</p>' };

function queuedEntry() {
  return {
    id: 'outbox-1',
    entity: 'topic',
    op: 'update',
    entityId: 't1',
    patch: { ...QUEUED_PATCH },
    baseUpdatedAt: null,
    userId: 'u1',
    createdAt: Date.now(),
    state: 'pending',
    attempts: 0,
    label: 'Topic "Bonding"',
  };
}

beforeEach(() => {
  serverRows.topics = [{ id: 't1', title: 'Bonding', is_deleted: false, updated_at: new Date().toISOString() }];
  outbox = [queuedEntry()];
  denyWrites = true;
  setOfflineState({ writeEnabled: true, userId: 'u1', adminName: 'kdx', online: true });
});

describe('offline queue: RLS-refused replay', () => {
  it('keeps the entry, marks it failed, and preserves the payload verbatim', async () => {
    const before = structuredClone(outbox[0]);
    expect(before.state).toBe('pending');
    expect(before.attempts).toBe(0);

    const report = await syncOutbox();

    expect(report.applied).toBe(0);
    expect(report.failed).toBe(1);

    // The entry is still there — this is the bug that used to destroy it.
    expect(outbox).toHaveLength(1);
    const after = outbox[0];
    expect(after.id).toBe(before.id);
    expect(after.state).toBe('failed');
    expect(after.attempts).toBe(1);
    expect(after.lastError).toMatch(/changed nothing/i);
    expect(after.patch).toEqual(QUEUED_PATCH);      // payload intact, byte for byte
    expect(after.entityId).toBe('t1');
    expect(after.baseUpdatedAt).toBe(before.baseUpdatedAt);

    // And the server was genuinely not modified.
    expect(serverRows.topics[0].title).toBe('Bonding');
  });

  it('is retryable: once permission exists the same queued payload applies', async () => {
    await syncOutbox();
    expect(outbox[0].state).toBe('failed');

    denyWrites = false;                     // e.g. the admin grants access
    const report = await retryFailed();

    expect(report.applied).toBe(1);
    expect(outbox).toHaveLength(0);
    expect(serverRows.topics[0].title).toBe(QUEUED_PATCH.title);
  });

  it('keeps a refused soft-delete queued instead of reporting it applied', async () => {
    outbox = [{ ...queuedEntry(), op: 'delete', patch: { deleted_by: 'admin' } }];
    const report = await syncOutbox();
    expect(report.applied).toBe(0);
    expect(outbox[0].state).toBe('failed');
    expect(serverRows.topics[0].is_deleted).toBe(false);
  });
});
