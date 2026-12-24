import { describe, it, expect, beforeEach } from 'vitest';
import {
  mutate,
  reorderAll,
  isWriteRejected,
  getWriteStatus,
  clearWriteRejections,
} from '@/lib/db/write';

/**
 * These tests reproduce the exact PostgREST shapes the app sees:
 *  - success: { data: [{id}], error: null }
 *  - RLS-filtered write: { data: [], error: null }   <- HTTP 200, no error
 *  - real failure: { data: null, error: { message } }
 */
const ok = () => Promise.resolve({ data: [{ id: 'r1' }], error: null });
const denied = () => Promise.resolve({ data: [], error: null });
const failed = () => Promise.resolve({ data: null, error: { message: 'boom', code: '42501' } });

beforeEach(() => clearWriteRejections());

describe('mutate()', () => {
  it('accepts a write the database confirmed with a returned row', async () => {
    const rows = await mutate({ table: 'topics', op: 'update', label: 'Topic' }, ok);
    expect(rows).toHaveLength(1);
    expect(getWriteStatus().lastConfirmedAt).toBeTypeOf('number');
    expect(getWriteStatus().rejections).toHaveLength(0);
  });

  it('THROWS on a 200-with-zero-rows write (the silent RLS drop)', async () => {
    await expect(
      mutate({ table: 'topics', op: 'update', id: 't1', label: 'Topic "Bonding"' }, denied),
    ).rejects.toSatisfy(isWriteRejected);
  });

  it('records the zero-row write as an unresolved rejection the header can show', async () => {
    await mutate({ table: 'topics', op: 'update', id: 't1', label: 'Topic "Bonding"' }, denied).catch(() => {});
    const [r] = getWriteStatus().rejections;
    expect(r.label).toBe('Topic "Bonding"');
    expect(r.table).toBe('topics');
    expect(r.op).toBe('update');
    expect(r.message).toMatch(/was not saved/);
  });

  it('does not mark anything as saved when the write was refused', async () => {
    clearWriteRejections();
    const before = getWriteStatus().lastConfirmedAt;
    await mutate({ table: 'topics', op: 'update', label: 'Topic' }, denied).catch(() => {});
    expect(getWriteStatus().lastConfirmedAt).toBe(before);
  });

  it('rethrows genuine database errors and records them too', async () => {
    await expect(mutate({ table: 'topics', op: 'update', label: 'Topic' }, failed)).rejects.toMatchObject({ code: '42501' });
    expect(getWriteStatus().rejections).toHaveLength(1);
  });

  it('leaves no in-flight writes counted after success or failure', async () => {
    await mutate({ table: 'topics', op: 'update', label: 'T' }, ok);
    await mutate({ table: 'topics', op: 'update', label: 'T' }, denied).catch(() => {});
    expect(getWriteStatus().inFlight).toBe(0);
  });
});

describe('reorderAll()', () => {
  it('reports a partial reorder honestly when row 9 of 9 is refused', async () => {
    const builds = Array.from({ length: 9 }, (_, i) => (i === 8 ? denied : ok));
    const outcome = await reorderAll({ table: 'presentation_steps', label: 'Step order' }, builds);
    expect(outcome).toEqual({ total: 9, ok: 8, rejected: 1, partial: true });
    expect(getWriteStatus().rejections).toHaveLength(1);
  });

  it('reports a fully refused reorder as not partial', async () => {
    const outcome = await reorderAll({ table: 'topics', label: 'Topic order' }, [denied, denied]);
    expect(outcome).toEqual({ total: 2, ok: 0, rejected: 2, partial: false });
  });
});
