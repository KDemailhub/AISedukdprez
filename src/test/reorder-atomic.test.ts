/**
 * Reordering must be all-or-nothing.
 *
 * Before: N independent UPDATEs, so a refusal halfway through left the
 * database genuinely half-reordered. Now one database call in one transaction:
 * it either renumbers every row or writes nothing at all.
 */
import { describe, it, expect, vi } from 'vitest';
import { reorderAtomic, commitReorder, WriteRejectedError } from '@/lib/db/write';

const ids = ['a', 'b', 'c'];
const ctx = { table: 'topic_frames', label: 'Slide order' } as const;

describe('reorderAtomic', () => {
  it('sends one call for the whole order', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: 3, error: null });
    const out = await reorderAtomic(ctx, 'topic_frames', ids, undefined, { rpc });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('reorder_sequence', {
      _table: 'topic_frames',
      _ids: ids,
      _scope_id: null,
    });
    expect(out).toEqual({ total: 3, ok: 3, rejected: 0, partial: false });
  });

  it('passes the parent id for junction tables', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: 3, error: null });
    await reorderAtomic({ table: 'album_media', label: 'Album order' }, 'album_media', ids, 'album-1', { rpc });
    expect(rpc.mock.calls[0][1]._scope_id).toBe('album-1');
  });

  it('never reports a partial save', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: 2, error: null });
    await expect(reorderAtomic(ctx, 'topic_frames', ids, undefined, { rpc }))
      .rejects.toBeInstanceOf(WriteRejectedError);
  });

  it('does nothing at all for an empty order', async () => {
    const rpc = vi.fn();
    const out = await reorderAtomic(ctx, 'topic_frames', [], undefined, { rpc });
    expect(rpc).not.toHaveBeenCalled();
    expect(out.total).toBe(0);
  });

  it('surfaces a refusal as an error, not a silent success', async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: null,
      error: { code: '42501', message: 'only 1 of 3 rows could be reordered' },
    });
    await expect(reorderAtomic(ctx, 'topic_frames', ids, undefined, { rpc })).rejects.toBeTruthy();
  });
});

describe('commitReorder', () => {
  it('refetches and explains when the order is refused', async () => {
    const refetch = vi.fn();
    vi.doMock('@/integrations/supabase/client', () => ({
      supabase: { rpc: vi.fn().mockResolvedValue({ data: null, error: { code: '42501', message: 'refused' } }) },
    }));
    await expect(
      commitReorder({
        ctx,
        table: 'topic_frames',
        ids,
        fallbackBuilds: [],
        refetch,
      }),
    ).rejects.toThrow(/not saved/i);
    expect(refetch).toHaveBeenCalled();
    vi.doUnmock('@/integrations/supabase/client');
  });
});
