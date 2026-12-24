import { describe, expect, it, beforeEach, vi } from 'vitest';
import { isAuthDegradedError, isOffline, setOfflineState } from '@/lib/offline/state';

const putOutboxEntry = vi.fn(async () => {});
vi.mock('@/lib/offline/db', () => ({
  putOutboxEntry: (...args: unknown[]) => putOutboxEntry(...(args as [])),
}));

const { offlineWrite } = await import('@/lib/offline/mutations');

describe('offline write funnel', () => {
  beforeEach(() => {
    putOutboxEntry.mockClear();
    setOfflineState({ writeEnabled: true, userId: 'u1', adminName: 'inkd', online: true });
  });

  it('detects an auth-degraded failure (expired token → anonymous request)', () => {
    expect(isAuthDegradedError({ code: '42501', message: 'permission denied for function can_see_course' })).toBe(true);
    expect(isAuthDegradedError({ code: '23505', message: 'duplicate key' })).toBe(false);
  });

  it('queues instead of running when the app state says offline', async () => {
    setOfflineState({ online: false });
    expect(isOffline()).toBe(true);
    const run = vi.fn(async () => 'sent');
    const res = await offlineWrite({ entity: 'topic', op: 'insert', entityId: 't1', patch: { title: 'x' } }, run);
    expect(run).not.toHaveBeenCalled();
    expect(res.queued).toBe(true);
    expect(putOutboxEntry).toHaveBeenCalledTimes(1);
  });

  it('queues when the request fails because the session degraded', async () => {
    const res = await offlineWrite(
      { entity: 'course', op: 'update', entityId: 'c1', patch: { title: 'y' } },
      async () => { throw { code: '42501', message: 'permission denied for function can_write_course' }; },
    );
    expect(res.queued).toBe(true);
    expect(putOutboxEntry).toHaveBeenCalledTimes(1);
  });

  it('still throws for genuine errors', async () => {
    await expect(
      offlineWrite(
        { entity: 'course', op: 'update', entityId: 'c1', patch: {} },
        async () => { throw { code: '23514', message: 'check constraint violated' }; },
      ),
    ).rejects.toBeTruthy();
    expect(putOutboxEntry).not.toHaveBeenCalled();
  });

  it('does not queue when offline authoring is not enabled', async () => {
    setOfflineState({ writeEnabled: false, online: false });
    await expect(
      offlineWrite({ entity: 'topic', op: 'insert', entityId: 't2', patch: {} }, async () => 'sent'),
    ).resolves.toBeTruthy();
    expect(putOutboxEntry).not.toHaveBeenCalled();
  });
});
