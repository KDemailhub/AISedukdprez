# Production readiness: text styles, role-safe offline use, and mobile PWA

## Goal
Make appearance presets render consistently in every presentation surface, keep offline authoring strictly limited to the super-admin, and make installed-app behavior clear and reliable on desktop and mobile.

## What will change

### 1. Make text styles consistent everywhere
- Use the saved topic style preset as the single source of truth in Course Editor, regular Presenter, canvas Presenter, Podcast canvas/regular fallback, and offline export.
- Resolve legacy inline text colours only where they improperly override a selected preset, without removing deliberate rich-text formatting when no preset is selected.
- Add regression coverage proving preset selection persists online/offline and exports with the same scoped appearance.

### 2. Enforce super-admin-only offline authoring
- Keep app installation available to all permitted users, but clearly separate “installed/read-only cached viewing” from “offline authoring.”
- Ensure only a verified cached super-admin identity can queue course/topic/appearance/media-link changes offline.
- Prevent non-super-admin users from seeing offline sync/conflict authoring controls; while offline, their role-allowed modules remain visible but editing actions stay unavailable rather than exposing extra modules.
- Keep normal role navigation authoritative after installation: Course Editor, Library, Presenter, Gallery, Podcast, Users, and Admin continue to appear only when the signed-in role allows them.

### 3. Close offline feature gaps
- Route remaining supported canvas/appearance edits through the offline write queue where needed.
- Confirm supported offline scope: create/edit/reorder courses and topics, change text/slide appearance, link existing media, present cached content, and export cached canvas presentations.
- Keep unsupported network-dependent actions (new uploads, AI, account/admin management) visibly unavailable offline with a clear explanation.

### 4. Mobile installed-app hardening
- Verify portrait and landscape layouts for install guidance, offline indicator, sync/conflict sheet, editor controls, Presenter, Podcast, and export progress.
- Respect safe areas, maintain 44px touch targets, avoid clipped dialogs/toolbars, and preserve 16:9 authored layouts through letterboxing rather than distortion.
- Check update discovery on reconnect/app resume and retain the manual “Check for updates” action in the published installed app.

### 5. Production verification
- Add focused tests for role gating, cached identity behavior, text preset propagation, offline queue replay, and export output.
- Run the relevant test suite and production build.
- Exercise representative desktop and mobile flows in the running app, including offline/reconnect and installed-app controls where browser automation can verify them.

## Expected behavior for other installed users
Installation does not grant features or offline editing. Their existing role still controls which modules appear. Offline, they can only view already cached content available to that role; only the super-admin gets offline creation/editing/linking and sync controls.

## Technical notes
- Authorization remains enforced by backend row-level rules; client-side hiding is only an additional usability layer.
- Offline identity is restored only from the last verified identity snapshot for the same signed-in user.
- No new backend tables or role model changes are required.
