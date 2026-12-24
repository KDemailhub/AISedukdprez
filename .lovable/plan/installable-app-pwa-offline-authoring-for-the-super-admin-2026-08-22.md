# Installable app (PWA) + offline authoring for the super-admin

Goal: install eduKDPREZ like a native app on desktop/mobile, keep it usable on weak or no network, and let the super-admin create/edit courses, topics and media links offline — then sync safely when the connection returns, with no duplicates, no accidental deletions, and a prompt whenever a real conflict exists.

## What you'll get

1. **Install to device** — an "Install app" button plus the browser's native install prompt, on desktop (Chrome/Edge) and Android; on iPhone/iPad it installs via Share → Add to Home Screen. Runs full-screen with the inKD icon and splash colours.
2. **Works with bad or no network** — the app shell, fonts, styles and previously viewed content load instantly from the device. A clear "Offline" badge appears in the header when the network drops.
3. **Offline authoring (super-admin only)** — create and rename courses, add/edit/reorder/delete topics, edit topic content, presenter notes and podcast scripts, and link/unlink media that is already in the library. All of it saved on the device.
4. **Safe sync when back online** — queued changes replay in order, with clear progress. Anything that clashes with a server change stops and asks you to choose, side by side.
5. **Everyone else is unaffected** — other roles keep today's online behaviour; presenting and podcast playback simply become more resilient because the shell is cached.

## How offline stays safe

These are the rules that prevent duplication, ghost records and wrong deletions:

- **IDs are created on the device.** A course/topic made offline already carries its final id, so replaying the queue twice can never create two copies.
- **Every queued change is idempotent.** Each entry has its own id; a change that already landed is skipped, not re-applied.
- **Deletes are soft.** Offline deletes set the existing archive flag (the app's current behaviour), never a hard delete. Deleting something that no longer exists on the server is treated as already done, not an error.
- **Edits are field-level.** Only the fields you actually touched are sent, so an offline title change cannot wipe someone else's content edit.
- **Conflicts ask, never guess.** Before applying, each change compares the record's last-modified time to what your device saw. If the server moved on, sync pauses that item and shows "your version / server version" with Keep mine, Keep server, or Skip. Nothing is silently overwritten.
- **Nothing is lost on failure.** A change that fails stays in the queue and is retried; the queue survives closing the app or restarting the device. You can view the pending queue and, if needed, export it.
- **Offline work is capped to safe operations.** Uploading new files, user management, AI generation, email and billing stay online-only and are visibly disabled offline, with a "needs connection" message.

## Where you'll see it

- Header: an offline/sync indicator with pending-change count; click to open the sync panel.
- Sync panel: pending changes, last successful sync, retry, and the conflict chooser.
- Settings: "Install app", storage used offline, and "Clear offline data" (only allowed when the queue is empty).

## Technical outline

- **PWA**: add `vite-plugin-pwa` (Workbox) with `registerType: 'prompt'` and an "Update available — reload" toast so a new deploy never serves half-old assets. Precache the built shell; runtime-cache Supabase media (`media` bucket URLs) stale-while-revalidate with a size/age cap; never cache `/auth/v1`, `/rest/v1` writes or edge-function calls. Extend `public/manifest.webmanifest` with 192/512 + maskable icons, `id`, `scope`, `display: standalone`, and keep the current theme colours. Add an `beforeinstallprompt` capture and an iOS instructions sheet.
- **Local store**: IndexedDB (via `idb`) with three stores — `snapshot` (courses, topics, topic_media, media_items metadata for the tenant), `outbox` (ordered mutations: `{id, entity, op, entityId, patch, baseUpdatedAt, createdAt, state}`), `meta` (last full sync, schema version). Cached snapshot is namespaced by user id and cleared on sign-out/user switch so no tenant data leaks between accounts.
- **Write path**: introduce `src/lib/offline/mutations.ts` as the single write funnel used by `useCourses`, `useTopicFrames`-adjacent topic writes and `topic_media` linking. Online: write to Supabase, then update the snapshot. Offline (or on network error): append to `outbox`, apply optimistically to the snapshot so the UI reflects it immediately. `useCourses`/`useMedia` read from the snapshot first, then reconcile with the server response.
- **Sync engine**: `src/lib/offline/sync.ts` runs on reconnect (`online` event + periodic probe) and on app focus. Serial replay; for each entry re-read the row's `updated_at`, compare with `baseUpdatedAt`, then upsert (client-supplied `id`, `onConflict: 'id'`) or mark conflict. `admin_name` is set from the cached tenant slug so RLS and the tenant auto-link trigger behave exactly as online.
- **Gating**: offline write mode enabled only when `isSuperAdmin` is true and the session (including 2FA/AAL2) was already validated on this device; a cached-session flag records that. Existing RLS remains the real authority — every replayed write still goes through the same policies, so a stale device can never write beyond its permissions.
- **No schema change is required.** Existing `id`, `updated_at`, `is_deleted` columns cover ids, conflict detection and soft deletes.
- **Tests**: Vitest unit tests for the outbox (dedupe, replay-twice, delete-of-missing, conflict detection) plus a Playwright offline smoke test (`context.set_offline(True)` → create topic → back online → single row, correct content).

## Carry-over from the previous turn

The agent-integrations (MCP) work was mid-flight: tool files, the server entry, the Vite plugin and the OAuth consent route are in place, but the OAuth authorization server still needs enabling, the manifest extraction and function deploy still need running. Finish those three steps as part of this work so nothing is half-wired.

## Build order

1. PWA install + offline shell + update toast + offline indicator (usable on its own).
2. IndexedDB snapshot and read-through for courses/topics/media.
3. Outbox write funnel and optimistic UI for super-admin.
4. Sync engine, conflict chooser, sync panel.
5. Finish MCP carry-over steps, run tests, production sweep (offline gating on online-only features, storage caps, sign-out cleanup).
