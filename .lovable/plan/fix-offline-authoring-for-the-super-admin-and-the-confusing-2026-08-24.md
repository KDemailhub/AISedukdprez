# Fix offline authoring for the super-admin (and the confusing status chips)

Right now the app can end up in a state where it is effectively offline but still tells you "Synced", the course list is empty, and creating a course or topic fails with a permission error instead of being saved on the device. This plan fixes the causes.

## What is actually wrong (verified)

1. **Two independent connectivity indicators disagree.** The header shows both an "Offline" chip (which uses a real reachability probe) and a green "Synced" chip (which only uses the browser's `navigator.onLine` flag). They can, and in your screenshot do, contradict each other.
2. **A degraded session silently becomes an anonymous request.** The recent preview requests came back `401 / permission denied for function can_see_course` (and the same for topics, media, albums). Confirmed in the database: the helper functions grant EXECUTE to signed-in users and service role but not to anonymous, so a request that loses its token errors out instead of simply returning no rows.
3. **That error is not treated as "offline".** The write funnel only queues a change when the browser reports itself offline or the request fails with a network-shaped error. A 401/permission failure is re-thrown, so "create course/topic" fails outright on a flaky or half-expired connection — exactly the case you hit.
4. **The cached copy is not used.** The fallback to the on-device snapshot only runs if the offline runtime state already knows your user id. On a cold start where the identity resolves after the first fetch, no cache is read, so you see "No courses available" instead of your cached courses.
5. **No offline affordance.** The offline chip is hidden whenever the app thinks it is online, and there is no message anywhere telling a super-admin that editing offline is allowed and where queued changes live.

## What will change

**Connectivity, one source of truth**
- One shared connectivity state (probe + browser events + last request outcome) feeds every indicator. The green sync chip can never show while the app is offline.
- The header chip becomes explicit: `Offline — editing saved on this device` for super-admins, `Offline — viewing cached content` for everyone else, plus pending-change count and a click-through to the sync panel.
- Any request that fails as unauthenticated/permission-denied while a session should exist flips the app into the degraded/offline state (and triggers a single session-refresh attempt) instead of blanking the screen.

**Backend hardening**
- Grant EXECUTE on the visibility helper functions to the anonymous role so an unauthenticated read returns *no rows* (RLS still denies) instead of a hard `42501` error. No policy is loosened — the functions return false for anonymous users.

**Offline authoring actually works**
- The write funnel queues a change whenever the shared connectivity state says offline, when the request fails with a network error, **or** when it fails with an auth/permission error while a valid cached super-admin session exists. Genuine permission denials for non-super-admins still surface as errors.
- Course create/rename/reorder/delete, topic create/edit/reorder/delete, topic content and podcast script edits, and media linking/unlinking all go through this funnel (already wired) and are re-verified end to end offline.
- Optimistic UI: new course/topic appears immediately with its device-generated id, marked as pending, and a toast says "Saved on this device — will sync when you reconnect".

**Cached content is always available**
- Courses, topics and media snapshots are written under the signed-in user id resolved directly from the session, so the cache is populated and readable even before the offline provider finishes initialising.
- On startup while offline, the app loads from the snapshot first and skips the failing fetch, so the editor is populated instead of empty.
- Queued changes are merged into the displayed data so the UI reflects offline work after a reload.

**Clarity on what is not available offline**
- Uploading new files, AI actions, user management, email and export stay online-only and are visibly disabled with a "needs connection" tooltip rather than failing silently.

## Verification before this is called done

- Playwright run with the browser context forced offline: create a course, create a topic, edit its content, link an existing media item, reload the app (still offline) and confirm everything is still there; go back online and confirm each row lands exactly once with the right content.
- Reload while offline from a cold start and confirm cached courses render.
- Confirm the header never shows "Offline" and "Synced" at the same time.
- Signed-out read of courses returns an empty list, not a permission error.
- Existing vitest offline-sync suite plus new cases for the auth-degraded queueing path.

## Technical notes

- `src/hooks/useOnlineStatus.ts` + `src/contexts/OfflineContext.tsx`: single connectivity source, exported for `ActivityIndicator`; `Header.tsx` stops keeping its own `navigator.onLine` state.
- `src/lib/offline/state.ts`: add `isAuthDegradedError` (PostgREST `42501`, HTTP 401/403 with a cached session) and make `canQueueWrites` consult `state.online` rather than `navigator.onLine` directly.
- `src/lib/offline/mutations.ts`: queue on `!state.online || isNetworkError || isAuthDegradedError`.
- `src/hooks/useCourses.ts` / `useMedia.ts`: resolve the snapshot user id from the Supabase session (fallback to offline state), read the snapshot first when offline, and overlay pending outbox entries.
- Migration: `GRANT EXECUTE ON FUNCTION public.can_see_course/can_see_topic/can_see_media/can_see_album/can_see_tenant/user_in_tenant/is_super_admin/has_role/sa_can_see_tenant_id/can_view_media_via_podcast(...) TO anon;`
- No schema change; ids, `updated_at` and `is_deleted` already cover idempotent replay, conflict detection and soft deletes.
