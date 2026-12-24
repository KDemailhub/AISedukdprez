# Admin, access control and offline presenter — audit findings and fixes

## What I verified

I read the admin surface (`UserManagementPanel`, `AdminDashboard`, `TenantsPanel`, `AccessRequestsPanel`, `WatermarkSettingsPanel`), the `manage-users` backend, the access helpers in `LicenseContext`, the offline exporter (`src/lib/canvasExport.ts`), the offline viewer template, and queried the live database.

Working correctly today:

- Super-admin gate on every `manage-users` action (JWT plus `is_super_admin`), with audit logging on create, update, delete, invite, attach and detach.
- User create, invite (single and bulk), edit, delete, bulk role apply, tenant create/edit/delete, tenant resource attach/detach, and primary-tenant mirroring into `user_tenants`.
- Admin dashboard telemetry, error log, audit log, access requests, email templates, watermark and spotlight controls.
- Tenant isolation enforced server-side by RLS helpers rather than client-side filters.

## Confirmed gaps to fix

### 1. Per-user course and topic access cannot be set from the admin UI (main gap)

The backend supports it and the app enforces it, but nothing in the UI can set it:

- `manage-users` accepts `allowed_course_ids` and `allowed_topic_ids` on create, invite and update, and has `user_access_list` / `user_access_grant` / `user_access_revoke` actions against `user_resource_access`.
- The client already filters on it: Podcast filters courses via `canAccessCourse` and topics via `canAccessTopic`; Presenter and the course sidebar filter courses the same way.
- The user form in `UserManagementPanel` never renders or submits those fields, so an admin cannot scope a podcast or presenter user to specific courses. The database confirms zero rows in `user_resource_access` and zero profiles with a restriction set — the feature has never been usable.

Fix: add an "Access scope" section to the user form (create and edit):

- Choice between "All courses in tenant" and "Selected courses only".
- Searchable multi-select of courses, with an optional topic sub-select per selected course.
- Submit as `allowed_course_ids` / `allowed_topic_ids`, and mirror grants through `user_access_grant` / `user_access_revoke` so cross-tenant sharing works.
- Show the current scope as a chip on each user row (for example "3 courses").

### 2. Offline export is only reachable from the canvas editor

`exportCanvasBundle` is wired into `CanvasEditor` only. Presenter and Podcast canvas have no export entry point, so a presenter-role user cannot produce the offline bundle they are meant to present from.

Fix: add an "Export offline" action to the Presenter toolbar and the Podcast canvas menu, reusing the same exporter and progress UI, available to users who can access that course.

### 3. Offline export will break as soon as a second tenant exists

`canvasExport.ts` reads `watermark_settings` with `.maybeSingle()` and no tenant filter. There is one row today so it works; the moment a second tenant saves watermark settings the call errors and the whole export fails.

Fix: filter by the current tenant and fall back to defaults when absent.

### 4. Offline viewer polish and verification

- The exporter pulls watermark settings but the viewer never renders branding — either carry the caption and logo across or drop the unused fetch, so nothing is half-wired.
- Verify against a freshly generated bundle: right-side control rail auto-hide, up/down topic jumping, overview, draw / laser / spotlight / blackout tools, media zoom cycling, long-text scrolling, and portrait touch layout.

### 5. Mobile visibility pass on admin

The inline create/edit/tenant/bulk-invite forms sit above the user list and push it off screen on a 393px viewport; the bulk action bar wraps into a tall block; dashboard bars and rows are desktop-tuned.

Fix: present those forms as a bottom sheet on mobile, make the bulk bar horizontally scrollable, and give the dashboard responsive padding and truncation.

## Technical notes

- No schema changes needed: `profiles.allowed_course_ids`, `profiles.allowed_topic_ids` and `user_resource_access` already exist with matching RLS helpers.
- No new edge-function actions needed; existing `list`, `create`, `invite`, `update` and `user_access_*` cover the UI.
- Redundancy to remove: `LicenseContext.canAccessCourse` and the standalone helper in `src/lib/license.ts` implement the same rule differently. Consolidate on the context version.

## Order of work

1. Access-scope UI in user management, plus scope chips on user rows.
2. Tenant-scoped watermark fetch fix in the exporter.
3. Offline export entry points in Presenter and Podcast canvas.
4. Offline viewer verification pass against a real generated bundle.
5. Mobile pass on the admin panels.
6. Remove the duplicate access-check helper.