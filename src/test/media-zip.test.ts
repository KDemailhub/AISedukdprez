import { describe, it, expect, vi, beforeEach } from 'vitest';

const download = vi.fn();
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { storage: { from: () => ({ download }) } },
}));

import { buildMediaZip } from '@/lib/mediaZip';
import { fetchMediaBlob } from '@/lib/mediaBytes';

const item = (n: string, extra: Record<string, unknown> = {}) => ({
  name: `${n}.png`,
  display_name: n,
  type: 'image',
  storage_path: `kdx/u1/${n}.png`,
  url: `https://example.test/${n}.png`,
  ...extra,
});

describe('media downloads never zip empty bytes', () => {
  beforeEach(() => {
    download.mockReset();
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404 })) as any);
  });

  it('reads bytes through storage, not the poisoned image cache', async () => {
    download.mockResolvedValue({ data: new Blob(['abc']), error: null });
    const blob = await fetchMediaBlob(item('a'));
    expect(blob.size).toBe(3);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('treats a zero-byte read as a failure', async () => {
    download.mockResolvedValue({ data: new Blob([]), error: null });
    await expect(fetchMediaBlob(item('a'))).rejects.toThrow();
  });

  it('reports partial failures and still builds the zip', async () => {
    download
      .mockResolvedValueOnce({ data: new Blob(['ok']), error: null })
      .mockResolvedValueOnce({ data: new Blob([]), error: null });
    const res = await buildMediaZip([item('good'), item('bad')]);
    expect(res.added).toBe(1);
    expect(res.failed).toBe(1);
    expect(res.failedNames).toEqual(['bad']);
    expect(Object.keys(res.zip.files)).toEqual(['good.png']);
  });

  it('adds nothing when every file fails', async () => {
    download.mockResolvedValue({ data: null, error: { message: 'gone' } });
    const res = await buildMediaZip([item('a'), item('b')]);
    expect(res.added).toBe(0);
    expect(res.failed).toBe(2);
    expect(Object.keys(res.zip.files)).toEqual([]);
  });

  it('does not collide on duplicate names', async () => {
    download.mockResolvedValue({ data: new Blob(['x']), error: null });
    const res = await buildMediaZip([item('dup'), item('dup')]);
    expect(Object.keys(res.zip.files)).toEqual(['dup.png', 'dup-2.png']);
  });
});
