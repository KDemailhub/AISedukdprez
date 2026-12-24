# Fix the empty ZIP on the first download

## What is happening

When you download selected media, the app asks the browser for each picture again so it can put the bytes into the ZIP. The browser has usually already loaded those same pictures a moment earlier to show the thumbnails — and it hands back an unreadable ("opaque") copy when the app asks for it again in a different mode. The ZIP then gets a zero-byte entry, and because every per-file failure is swallowed by a catch that only logs to the console, the ZIP is still produced and still reported as "Download started". On the second click a readable copy is cached, so it works.

This is the same defect class already documented and solved once for saved drawings (`src/lib/drawing/exportDrawing.ts`), where fetching the bytes through a controlled path side-steps the cache mode.

## The fix — one shared helper, used everywhere

Add `src/lib/mediaBytes.ts` with `fetchMediaBlob(media)`:

- Prefer `supabase.storage.from('media').download(storage_path)` — a direct byte read that never touches the image cache.
- Fall back to `fetch(url, { mode: 'cors', credentials: 'omit', cache: 'reload' })` for rows without a usable storage path.
- Treat a non-OK response or a zero-byte result as a failure and throw, instead of returning an empty blob.

Route every "give me the file" site through it:

- `src/components/MediaLibraryView.tsx` — `handleDownloadSelected` and `handleDownloadAlbum`
- `src/components/media/MediaExpandedView.tsx` — single-file download (currently silently console-logs on failure)
- `src/lib/drawing/exportDrawing.ts` — keep its behaviour, reuse the shared helper so there is one implementation

## Honest reporting, replacing the silent per-file catch

- Count failures. If some files fail, the ZIP still downloads and the message says how many were skipped.
- If every file fails, no ZIP is produced and an error is shown — never a "success" message over an empty file.
- Single-file download shows an error message on failure instead of doing nothing.
- The download button stays busy until the ZIP is actually built.

## Tests

- A zero-byte or failed read is treated as a failure and never added to the ZIP.
- A partial failure reports the skipped count and still produces the ZIP.
- An all-fail run produces no ZIP and reports an error.

## Notes

- No database, access-rule or storage-bucket changes.
- Filename, extension and tag-suffix logic stays exactly as it is today.
- The storage-privacy question (part 2 of the request) is deliberately out of scope for now.
