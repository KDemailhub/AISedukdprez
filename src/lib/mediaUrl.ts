/**
 * One place that turns a stored file path into a viewable address.
 *
 * The `media` bucket is PRIVATE: a plain object URL returns "not authorised".
 * Every picture, video, document and model is therefore served through a
 * time-limited signed link, minted for the signed-in person and cached in
 * memory so a library of hundreds of files costs one round trip, not hundreds.
 *
 * Why signing and not RLS on the object URL: Storage only enforces row rules
 * on the API path, not on `/object/public/...`. A signed link is the supported
 * way to hand a private file to an <img> tag.
 *
 * Links last 8 hours — longer than any presentation — and are re-minted
 * automatically on the next load. Nothing is written to the database, so an
 * expired link can never become stale data.
 */
import { supabase } from '@/integrations/supabase/client';

const BUCKET = 'media';
/** 8 hours: comfortably longer than a teaching session. */
export const SIGNED_URL_TTL_SECONDS = 60 * 60 * 8;
/** Re-mint this long before expiry so an open page never blanks out. */
const REFRESH_MARGIN_MS = 30 * 60 * 1000;

const cache = new Map<string, { url: string; expiresAt: number }>();

function fresh(path: string): string | null {
  const hit = cache.get(path);
  if (hit && hit.expiresAt - REFRESH_MARGIN_MS > Date.now()) return hit.url;
  return null;
}

function remember(path: string, url: string) {
  cache.set(path, { url, expiresAt: Date.now() + SIGNED_URL_TTL_SECONDS * 1000 });
}

/** Seed the signed URL cache directly from an upload response (skips extra /sign round-trip). */
export function primeSignedMediaUrl(path: string | null | undefined, signedUrl: string | null | undefined) {
  if (!path || !signedUrl) return;
  remember(path, signedUrl);
}

/**
 * Recover the storage path from an address stored back when the bucket was
 * public. Older rows keep `public_url` / `poster_url` in that shape.
 */
export function storagePathFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const m =
    /\/api\/storage\/media\/object\/([^?]+)/.exec(url) ||
    /\/storage\/v1\/object\/(?:public|sign)\/media\/([^?]+)/.exec(url);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return m[1];
  }
}

/** Signed link for one file. Returns null when it cannot be minted. */
export async function signMediaUrl(path: string | null | undefined): Promise<string | null> {
  if (!path) return null;
  const hit = fresh(path);
  if (hit) return hit;
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(path, SIGNED_URL_TTL_SECONDS);
  if (error || !data?.signedUrl) return null;
  remember(path, data.signedUrl);
  return data.signedUrl;
}

/**
 * Signed links for many files at once, in chunks. Missing or refused files are
 * simply absent from the result — callers keep whatever fallback they had.
 */
export async function signMediaUrls(paths: (string | null | undefined)[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const wanted: string[] = [];
  for (const p of paths) {
    if (!p) continue;
    if (out.has(p) || wanted.includes(p)) continue;
    const hit = fresh(p);
    if (hit) out.set(p, hit);
    else wanted.push(p);
  }

  for (let i = 0; i < wanted.length; i += 100) {
    const chunk = wanted.slice(i, i + 100);
    const { data, error } = await supabase.storage
      .from(BUCKET)
      .createSignedUrls(chunk, SIGNED_URL_TTL_SECONDS);
    if (error || !data) continue;
    for (const row of data) {
      const p = (row as { path?: string | null }).path;
      const url = (row as { signedUrl?: string | null }).signedUrl;
      if (p && url) {
        remember(p, url);
        out.set(p, url);
      }
    }
  }
  return out;
}

/**
 * Best available address for a media row, without a network call:
 * a cached signed link when we have one, otherwise whatever was stored.
 * Used by code paths that cannot be async.
 */
export function cachedMediaUrl(path: string | null | undefined, fallback?: string | null): string | null {
  if (path) {
    const hit = fresh(path);
    if (hit) return hit;
  }
  return fallback ?? null;
}

/** Drop everything — used on sign-out so links are never reused across people. */
export function clearMediaUrlCache() {
  cache.clear();
}

/**
 * The form an address is STORED in.
 *
 * Signed links carry an expiring token, so one must never be written to the
 * database. This strips the token back to a stable record of where the file
 * lives; addresses from elsewhere are left untouched.
 */
export function canonicalMediaUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const path = storagePathFromUrl(url);
  if (!path) return url;
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

// ---------------------------------------------------------------------------
// Pictures that live INSIDE authored text
//
// A picture inserted into a topic's rich text keeps its address in the saved
// HTML. Those saved addresses must stay in the stable (canonical) form, and be
// swapped for a fresh signed link only at the moment the text is displayed.
// ---------------------------------------------------------------------------

/** `src="…"` and `poster="…"` on the media tags our editor can produce. */
const HTML_MEDIA_ATTR_RE =
  /(<(?:img|video|source|audio|iframe)\b[^>]*?\b(?:src|poster)=)(["'])([^"']+)\2/gi;

/** Every distinct address referenced by media tags in a block of HTML. */
export function htmlMediaUrls(html: string | null | undefined): string[] {
  if (!html) return [];
  const out: string[] = [];
  for (const m of html.matchAll(HTML_MEDIA_ATTR_RE)) {
    const url = m[3];
    if (url && !out.includes(url)) out.push(url);
  }
  return out;
}

/**
 * Rewrite media addresses in HTML through `map`. Returning null from `map`
 * leaves the original address in place, so an outside link is never touched.
 */
export function mapHtmlMediaUrls(
  html: string | null | undefined,
  map: (url: string) => string | null | undefined,
): string {
  if (!html) return '';
  return html.replace(HTML_MEDIA_ATTR_RE, (whole, head: string, quote: string, url: string) => {
    const next = map(url);
    return next ? `${head}${quote}${next}${quote}` : whole;
  });
}

/**
 * The form authored HTML is STORED in: never an expiring link.
 * Applied whenever the editor hands text back for saving.
 */
export function canonicalizeHtmlMedia(html: string | null | undefined): string {
  return mapHtmlMediaUrls(html, (url) => canonicalMediaUrl(url));
}

/** Signed-link rewrite without a network call — uses whatever is cached. */
export function resolveHtmlMediaCached(html: string | null | undefined): string {
  return mapHtmlMediaUrls(html, (url) => {
    const path = storagePathFromUrl(url);
    return path ? cachedMediaUrl(path) : null;
  });
}

/** Signed-link rewrite, minting whatever is not cached yet. */
export async function resolveHtmlMedia(html: string | null | undefined): Promise<string> {
  if (!html) return '';
  const paths = htmlMediaUrls(html)
    .map(storagePathFromUrl)
    .filter((p): p is string => !!p);
  if (paths.length === 0) return html;
  const signed = await signMediaUrls(paths);
  return mapHtmlMediaUrls(html, (url) => {
    const path = storagePathFromUrl(url);
    return path ? signed.get(path) ?? null : null;
  });
}
