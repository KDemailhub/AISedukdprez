# Offline super-admin: keep identity, fix sign-out, explain workspaces

## What actually happened

The "Account pending" screen is not a permissions problem. Your account is fine.

When the app starts, it asks the backend three things: your profile, your roles, and your workspace. Offline those three calls fail silently and come back empty, so the app concludes you have no role and shows the pending screen. Sign out also fails, because signing out tries to reach the server too — so you end up stuck on that screen with no way forward.

Nothing was ever wrong with your assignment; the app just forgot who you are the moment it lost network.

## Fix

1. **Remember identity across sessions.** After every successful online identity load, store a snapshot (user id, email, display name, roles, super-admin flag, workspace slug, access scope) in the offline database. On startup, if the live fetch fails or the device is offline, restore from that snapshot instead of treating you as role-less. The snapshot is cleared on sign-out, so it can't leak between accounts on a shared device.
2. **Never show "Account pending" offline.** The gate only applies when we have a fresh, successful answer from the server. Offline with a cached identity, the app opens normally; offline with no cached identity, show an "Offline — sign in once while connected" screen instead of the misleading pending message.
3. **Make sign-out work offline.** Fall back to a local sign-out (clear the session and the cached identity on this device) when the server can't be reached, and tell the user the session will be revoked server-side on next connection.
4. **Show state clearly.** The pending screen gets an offline-aware variant, and the header offline badge stays visible so it's obvious you're in offline mode rather than locked out.

## Offline capability check (super-admin)

Confirm and, where missing, close gaps in what already exists: create/edit/delete courses and topics, reorder, link and unlink existing media, and queued sync with the conflict chooser. Uploads of new files and AI actions stay online-only and will show a clear "needs connection" state rather than failing silently.

## Workspaces, tenants and roles — how this app works

- **Tenant = workspace.** A tenant is one isolated content space (yours is `inkd`). Courses, topics, media and albums all carry the workspace they belong to, and the database itself refuses to return another workspace's content. That isolation is enforced server-side, not in the browser.
- **Every normal user belongs to one workspace** (their primary tenant) and can additionally be granted access to other workspaces if you ever create more.
- **Super-admin is above workspaces.** You don't need a workspace assigned to yourself — super-admin sees everything by default. Optionally you can narrow a super-admin to specific workspaces; leaving that empty means "all".
- **Roles decide what a user can do** inside their workspace: editor (author content), media (manage the library), uploader (contribute files only), presenter (present), podcast (podcast mode). Roles stack.
- **Access scope narrows it further**: a user can be limited to selected courses/topics, which is how you give a presenter only their own material.

### Enrolling someone

Admin → User management → invite by email, pick their workspace, tick the roles, and optionally set the course/topic scope. They get an email, set a password, and land straight in the app with exactly that access. Editing a user later changes their roles or scope immediately.

If you want to assign yourself a workspace explicitly anyway (so the header shows `inkd` rather than "all workspaces"), that's done from the same user list by editing your own row — it isn't required for access.

## Technical notes

- New `identity` record in the existing IndexedDB `meta` store, written from `LicenseContext.loadIdentity` on success, read as fallback when the fetch throws or `navigator.onLine` is false.
- Distinguish "loaded and empty" from "could not load" in `LicenseContext` with an explicit status flag; `OnboardingGate` keys off that flag instead of off empty roles.
- `signOut` wraps `supabase.auth.signOut()` in try/catch and falls back to `{ scope: 'local' }`, then clears the cached identity and offline outbox owner state.
- No schema or RLS changes.

## Order of work

1. Identity snapshot + offline hydration.
2. Gate logic and offline-aware pending screen.
3. Resilient sign-out.
4. Offline authoring gap check and clear online-only messaging.
