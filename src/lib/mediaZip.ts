/**
 * Builds a ZIP of library files, honestly and fast.
 *
 * Every byte comes from `fetchMediaBlob`, which refuses empty reads, so a file
 * either lands in the archive intact or is reported as skipped — never a
 * silent zero-byte entry. Downloads run with 6x bounded concurrency and media
 * files are stored without redundant DEFLATE recompression.
 */
import JSZip from 'jszip';
import { fetchMediaBlob, type MediaBytesSource } from '@/lib/mediaBytes';
import { runWithConcurrency } from '@/lib/mediaOptimize';

export interface ZipMediaItem extends MediaBytesSource {
  name?: string | null;
  display_name?: string | null;
  type?: string;
  tags?: string[];
}

export interface MediaZipProgress {
  completed: number;
  total: number;
  currentName: string;
}

export interface MediaZipResult {
  zip: JSZip;
  added: number;
  failed: number;
  failedNames: string[];
}

export function zipEntryName(media: ZipMediaItem, taken: Set<string>): string {
  const extension = media.name?.split('.').pop() || (media.type === 'image' ? 'jpg' : 'mp4');
  const baseName = (media.display_name || media.name || 'file').replace(/[^a-zA-Z0-9\-_]/g, '_');
  let tagSuffix = '';
  if (media.tags && media.tags.length > 0) {
    tagSuffix = `_${media.tags.slice(0, 10).map((t) => t.replace(/[^a-zA-Z0-9\-_]/g, '_')).join('_')}`;
  }
  let candidate = `${baseName}${tagSuffix}.${extension}`;
  let n = 2;
  while (taken.has(candidate)) candidate = `${baseName}${tagSuffix}-${n++}.${extension}`;
  taken.add(candidate);
  return candidate;
}

export async function buildMediaZip(
  items: ZipMediaItem[],
  onProgress?: (progress: MediaZipProgress) => void,
): Promise<MediaZipResult> {
  const zip = new JSZip();
  const taken = new Set<string>();
  const plan = items.map((media) => ({
    media,
    entryName: zipEntryName(media, taken),
    label: media.display_name || media.name || 'file',
  }));

  let completed = 0;
  let added = 0;
  const failedNames: string[] = [];

  await runWithConcurrency(plan, 6, async ({ media, entryName, label }) => {
    try {
      const blob = await fetchMediaBlob(media);
      zip.file(entryName, blob, { compression: 'STORE' });
      added += 1;
    } catch (err) {
      console.error('Download failed for', label, err);
      failedNames.push(label);
    } finally {
      completed += 1;
      onProgress?.({ completed, total: plan.length, currentName: label });
    }
  });

  return { zip, added, failed: failedNames.length, failedNames };
}
