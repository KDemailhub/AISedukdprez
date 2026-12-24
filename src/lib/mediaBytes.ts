/**
 * One place that turns a library item into real bytes.
 *
 * Why this exists: the browser has already loaded the same picture as a
 * thumbnail (a plain, non-CORS image request) and happily reuses that
 * *opaque* cached response for a later `fetch()`. The result reads as an
 * empty blob, which is how a "Download ZIP" could produce a ZIP full of
 * zero-byte files on the first click and correct files on the second.
 *
 * Reading through the storage API side-steps the image cache entirely; the
 * plain-URL path is only a fallback and always bypasses the cache. Empty or
 * failed reads throw instead of quietly yielding 0 bytes.
 */
import { supabase } from '@/integrations/supabase/client';

export interface MediaBytesSource {
  name?: string | null;
  display_name?: string | null;
  storage_path?: string | null;
  url?: string | null;
  public_url?: string | null;
}

export class MediaBytesError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MediaBytesError';
  }
}

/** Strip a full public URL down to the object key inside the `media` bucket. */
export function toBucketKey(source: MediaBytesSource): string | null {
  const extract = (u: string): string | null => {
    const clean = u.split('?')[0];
    for (const marker of ['/api/storage/media/object/', '/object/public/media/', '/object/sign/media/']) {
      const at = clean.indexOf(marker);
      if (at >= 0) {
        try {
          return decodeURIComponent(clean.slice(at + marker.length));
        } catch {
          return clean.slice(at + marker.length);
        }
      }
    }
    return null;
  };
  const raw = source.storage_path?.trim();
  if (raw) {
    const extracted = extract(raw);
    if (extracted) return extracted;
    if (!/^https?:\/\//i.test(raw)) return raw.replace(/^\/+/, '');
  }
  const url = source.public_url || source.url || '';
  return url ? extract(url) : null;
}

/**
 * Fetch the bytes for a library item. Throws `MediaBytesError` when the file
 * cannot be read or comes back empty — callers must never zip a 0-byte blob.
 */
export async function fetchMediaBlob(source: MediaBytesSource): Promise<Blob> {
  const label = source.display_name || source.name || 'file';
  const key = toBucketKey(source);

  if (key) {
    try {
      const { data, error } = await supabase.storage.from('media').download(key);
      if (!error && data && data.size > 0) return data;
    } catch {
      /* fall through to the URL path below */
    }
  }

  const url = source.url || source.public_url;
  if (!url) throw new MediaBytesError(`No file link for "${label}"`);

  let res: Response;
  try {
    // `cache: 'reload'` refuses the poisoned opaque entry and re-requests.
    res = await fetch(url, { mode: 'cors', credentials: 'omit', cache: 'reload' });
  } catch (err: any) {
    throw new MediaBytesError(`Could not reach "${label}": ${err?.message || 'network error'}`);
  }
  if (!res.ok) throw new MediaBytesError(`Could not read "${label}" (${res.status})`);
  const blob = await res.blob();
  if (!blob || blob.size === 0) throw new MediaBytesError(`"${label}" came back empty`);
  return blob;
}

/** Same read, as a same-origin data URL (used by the drawing exporter). */
export async function fetchMediaDataUrl(source: MediaBytesSource): Promise<string | null> {
  try {
    const blob = await fetchMediaBlob(source);
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}
