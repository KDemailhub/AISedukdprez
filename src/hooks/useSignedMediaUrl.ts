/**
 * Turn stored file addresses into viewable ones for rendering.
 *
 * Backgrounds and other decorations keep a stored address that records WHERE
 * the file lives. Since the bucket is private, that address is not viewable on
 * its own; this hook swaps in a short-lived signed link. Addresses that point
 * somewhere else entirely (a pasted web link) are returned untouched.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  htmlMediaUrls,
  mapHtmlMediaUrls,
  resolveHtmlMediaCached,
  resolveHtmlMedia,
  signMediaUrls,
  storagePathFromUrl,
} from '@/lib/mediaUrl';

export function useSignedUrls(urls: (string | null | undefined)[]) {
  const [map, setMap] = useState<Map<string, string>>(new Map());

  const paths = useMemo(() => {
    const out: string[] = [];
    for (const u of urls) {
      const p = storagePathFromUrl(u);
      if (p && !out.includes(p)) out.push(p);
    }
    return out.sort();
  }, [urls]);
  const key = paths.join('|');

  useEffect(() => {
    let cancelled = false;
    if (!key) {
      setMap(new Map());
      return;
    }
    void signMediaUrls(key.split('|')).then((m) => {
      if (!cancelled) setMap(m);
    });
    return () => {
      cancelled = true;
    };
  }, [key]);

  return useCallback(
    (url: string | null | undefined): string | null => {
      if (!url) return null;
      const p = storagePathFromUrl(url);
      if (!p) return url; // an outside link — leave it alone
      return map.get(p) ?? null;
    },
    [map],
  );
}

/** Single-address convenience wrapper. */
export function useSignedUrl(url: string | null | undefined): string | null {
  const urls = useMemo(() => [url], [url]);
  const resolve = useSignedUrls(urls);
  return resolve(url);
}

/**
 * Authored text with its embedded pictures made viewable.
 *
 * First paint uses whatever links are already cached (so a revisit never
 * flickers), then the missing ones are minted and the text re-rendered. Text
 * with no stored pictures is returned untouched, with no network call.
 */
export function useMediaHtml(html: string | null | undefined): string {
  const [resolved, setResolved] = useState<string>(() => resolveHtmlMediaCached(html));

  const needsWork = useMemo(
    () => htmlMediaUrls(html).some((u) => !!storagePathFromUrl(u)),
    [html],
  );

  useEffect(() => {
    if (!needsWork) {
      setResolved(html || '');
      return;
    }
    let cancelled = false;
    setResolved(resolveHtmlMediaCached(html));
    void resolveHtmlMedia(html).then((next) => {
      if (!cancelled) setResolved(next);
    });
    return () => {
      cancelled = true;
    };
  }, [html, needsWork]);

  return resolved;
}

/**
 * Same job as `useMediaHtml`, for places that render MANY blocks of authored
 * text (a deck of slides). All their pictures are signed in one round trip and
 * the returned function rewrites any of those blocks on demand — usable inside
 * a loop, where a hook per block is not.
 */
export function useHtmlMediaResolver(htmls: (string | null | undefined)[]) {
  const urls = useMemo(() => {
    const out: string[] = [];
    for (const h of htmls) for (const u of htmlMediaUrls(h)) if (!out.includes(u)) out.push(u);
    return out;
  }, [htmls]);

  const resolveUrl = useSignedUrls(urls);

  return useCallback(
    (html: string | null | undefined): string =>
      mapHtmlMediaUrls(html, (u) => resolveUrl(u)),
    [resolveUrl],
  );
}
