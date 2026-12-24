# inKD — Project Handover Document

**Product:** inKD (Skiff / inKD Management)
**Preview:** https://id-preview--daf82f39-ccbe-4b30-b3e1-85e36150d877.lovable.app
**Production:** https://learn-render-sync.lovable.app · Custom domain: https://edu.inkd.snaponbraces.com
**Platform:** Lovable Cloud (Supabase-backed) + Lovable AI Gateway
**Document date:** 2026-09-13 (refreshed)
**Status of this document:** Reflects the current `main` branch. Live database schema was re-introspected on 2026-09-05; 3D media, podcast translations and the September monitoring fixes were added on 2026-09-13. Any section marked *unverified* was inferred from memory notes rather than direct source inspection. See **C0a. Refresh log — 2026-09-13** and **C0. Refresh log — 2026-09-05** for what changed.


> How to read this: **Part A** is the business/product narrative for an incoming product owner. **Part B** is the deep engineering reference for an incoming developer. **Part C** is a candid gap analysis and roadmap. Appendices at the end.

---

## Table of Contents

- [Part A — Business & Product Handover](#part-a--business--product-handover)
  - [A1. Executive summary](#a1-executive-summary)
  - [A2. Vision & original scope](#a2-vision--original-scope)
  - [A3. Delivered vs planned](#a3-delivered-vs-planned)
  - [A4. Personas & journeys](#a4-personas--journeys)
  - [A5. Feature catalogue](#a5-feature-catalogue)
  - [A6. RBAC & permissions matrix](#a6-rbac--permissions-matrix)
  - [A7. Multi-tenancy model](#a7-multi-tenancy-model)
- [Part B — Engineering Reference](#part-b--engineering-reference)
  - [B1. Architecture overview](#b1-architecture-overview)
  - [B2. Tech stack & conventions](#b2-tech-stack--conventions)
  - [B3. Repository layout](#b3-repository-layout)
  - [B4. Frontend deep dive](#b4-frontend-deep-dive)
  - [B5. Backend deep dive](#b5-backend-deep-dive)
  - [B6. AI subsystem](#b6-ai-subsystem)
  - [B7. Auth & session](#b7-auth--session)
  - [B8. Data lifecycle](#b8-data-lifecycle)
  - [B9. Telemetry & observability](#b9-telemetry--observability)
  - [B10. Import / Export pipelines](#b10-import--export-pipelines)
  - [B11. Build, deploy, environments](#b11-build-deploy-environments)
  - [B12. Testing](#b12-testing)
  - [B13. Security posture](#b13-security-posture)
- [Part C — Gap Analysis & Roadmap](#part-c--gap-analysis--roadmap)
  - [C1. Known limitations](#c1-known-limitations)
  - [C2. Tech debt](#c2-tech-debt)
  - [C3. Fulfilled vs original vision](#c3-fulfilled-vs-original-vision)
  - [C4. Pending / partially done](#c4-pending--partially-done)
  - [C5. What could be better](#c5-what-could-be-better)
  - [C6. Suggested enhancements (prioritized)](#c6-suggested-enhancements-prioritized)
  - [C7. Handover checklist](#c7-handover-checklist)
- [Appendices](#appendices)

---

# Part A — Business & Product Handover

## A1. Executive summary

inKD is a **white-labelled, multi-tenant teaching-content platform** built for course authors, presenters, and podcast producers — with a strong bias toward orthodontic/clinical training content (based on the reference corpora used during development, e.g. the "2×4 masterclass" and similar clinical scripts). A single deployment serves multiple isolated *tenants* (workspaces). Each tenant has one or more admins, editors, media managers, uploaders, presenters, and podcast hosts, all sharing a common set of Courses → Topics → Media assets.

The application delivers, in one integrated tool, what would normally require several products stitched together:

- **Structured course authoring** with a WYSIWYG editor, reusable text/layout templates, and 20-step atomic undo/redo.
- **Media library** with folders, tags, albums, bulk operations, deduplication (checksums), soft delete, and archive/restore.
- **Prezi-inspired Presenter** with keyboard navigation, per-slide backgrounds, media zoom, and a floating drawing canvas that can capture the current view as a background.
- **Podcast mode** — narrated topics with sentence-level media linking, lyric-card fallback, per-play analytics.
- **AI-assisted authoring** via the Lovable AI Gateway (Gemini 2.5 Flash / Flash-Image): course generation from documents, topic content generation, image suggestions, and a Knowledge Base chat ("Ask KD") with source citations.
- **Multi-tenant admin & telemetry** for super-admins: user management, audit log, error log, event stream.

The system is deployed as a client-side React SPA served by Lovable, with all backend logic living in Supabase (Postgres + RLS + Auth + Storage + Edge Functions).

## A2. Vision & original scope

Reconstructed from memory notes (`mem://index.md` and subordinate memory files), `.lovable/plan.md`, README, and the code as it stands. The original brief evolved through several phases; the *current* stable vision is:

1. **One workspace to prepare, present, and podcast a course** — no context switching between Notion, Keynote, Anchor, and Dropbox.
2. **Tenant isolation is a hard requirement** — different clinics / brands must not see each other's content, even by accident. This is enforced in the database via RLS, not merely by client filters.
3. **Editable, additive, non-destructive** — templates and AI-generated content should never destroy user work. Every structural change is undoable for 20 steps. Deleted items are soft-deleted before permanent removal.
4. **Cinematic, Prezi-like presentation** — deep gradients, blurred backdrops, and full-bleed media rather than PowerPoint chrome.
5. **AI as an assistant, never a replacement** — AI helps generate outlines, suggest tags, and answer questions from the KB, but never silently overwrites content. Server-side credit and rate limits keep costs bounded.
6. **White-labelled** — the surface never mentions "Lovable" or any underlying vendor. Native browser confirms/alerts are replaced with in-app dialogs. The brand is inKD (abstract hex logo, gradient identity).

Explicit non-goals inherited from earlier iterations:

- No native mobile apps — the app is mobile-*responsive* (768 px breakpoint) but not shipped through App Store / Play.
- No third-party CDN dependency for media. All media is stored in Lovable Cloud storage (`media` bucket). B2 and Google Drive backends were fully removed.
- No public sign-up. Users are provisioned by super-admins (with a bootstrap super-admin baked into `handle_new_user()` for email `inkd@kdx.8shield.net`).

## A3. Delivered vs planned

Legend: ✅ Done · 🟡 Partial / needs polish · ⛔ Deferred · ❌ Dropped intentionally.

| Area | Feature | Status | Notes |
|---|---|---|---|
| Auth | Email/password | ✅ | Native Supabase. |
| Auth | Google OAuth | ✅ | Configured in Cloud. |
| Auth | Password reset flow | ✅ | `src/pages/ResetPassword.tsx`, custom `/reset-password` route. |
| Auth | SAML / SSO | ⛔ | Available on platform, not enabled. |
| Auth | HIBP leaked-password check | ⛔ | Not toggled on. |
| Tenancy | Isolation via RLS | ✅ | `can_see_tenant` / `can_write_tenant`. |
| Tenancy | Super-admin scoping | ✅ | `super_admin_scopes` narrows a super-admin to specific tenants. |
| Course editor | CRUD, ordering, background per course | ✅ | `courses.background_url` added 2026-07. |
| Topic editor | WYSIWYG, bullets/numbered/quote, additive templates, revert-to-default | 🟡 | Additive works; some legacy template wrappers leak inline styles; "revert" strips wrappers but not inline `<style>` blocks. |
| Text templates | Fonts/colors via scoped CSS | ✅ | Injected via `<style>` in `TopicEditor.tsx`. |
| History | 20-step atomic undo/redo | ✅ | `HistoryContext`. |
| Auto-sync | Debounced persistence with optimistic UI | ✅ | `useAutoSync`. |
| Media library | Folders (nested), tags, albums | ✅ | Junction tables and idempotent upserts. |
| Media library | Bulk upload, bulk tag, bulk move | ✅ | `BulkUploadDialog`, `BulkTagDialog`. |
| Media library | Deduplication by checksum | ✅ | `media_items.checksum`. |
| Media library | Soft delete + restore + permanent | ✅ | `is_deleted`, `deleted_at`, `deleted_by`. |
| Media | EXIF display, comparison view | ✅ | `MediaExpandedView`, `MediaComparisonView`. |
| Media | Video thumbnails | ⛔ | Videos play but generate no poster frame. |
| Media | Docs (PDF/DOCX) preview | 🟡 | Hybrid iframe + Google Docs Viewer fallback. |
| Presenter | Keyboard navigation | ✅ | See `PresenterNavigation`. |
| Presenter | Media zoom 25–500 %, wheel-zoom | ✅ | Added 2026-07. |
| Presenter | Floating top-left toolbar | ✅ | Repositioned 2026-07. |
| Presenter | Backgrounds (course default + per-slide override) | ✅ | `background_url` on both tables. |
| Presenter | Drawing canvas over current view | ✅ | `DrawingCanvas` accepts `currentMedia`. |
| Presenter | Presenter notes | 🟡 | `topics.presenter_notes` column exists; UI surface minimal. |
| Podcast | TTS narration | ✅ | `useTTS` via AI Gateway. |
| Podcast | Sentence-level media linking | ✅ | `sentence_media_links`. |
| Podcast | Analytics (plays, duration, completion) | ✅ | `podcast_plays`, `PodcastAnalytics`. |
| Podcast | Sentence hover shows generic label only (no script leak) | ✅ | Fixed 2026-07. |
| Knowledge Base | KB resources, per-course linking | ✅ | `knowledge_resources`, `course_kb_links`. |
| Ask KD | Chat with SSE + source citation chips | ✅ | `knowledge-query` edge fn emits `sources` frame. |
| AI | Course generation from DOCX/PDF | 🟡 | Multi-pass module-aware generator shipped 2026-07; robustness on very large / non-standard documents still improving. |
| AI | Topic content generation | ✅ | `generate-topic-content`. |
| AI | Image suggestions | ✅ | `suggest-topic-images`. |
| AI | Credit gate + per-minute rate limit | ✅ | `check_and_increment_ai_usage`, `check_rate_limit`. |
| AI | Prompt presets per tenant | ✅ (data layer) / ⛔ (UI) | Table `ai_prompt_presets` exists; no UI to manage presets. |
| Data | JSON workspace export/import with ID remap | ✅ | `DataTransferManager`. |
| User mgmt | Invite by email, create/update/delete, audit log | ✅ | `manage-users` edge fn. |
| Admin | Telemetry dashboard (7-day events, errors, audit) | ✅ | `AdminDashboard`. |
| Settings | Display name, password change, AI meter, sign-out-everywhere | ✅ | `SettingsSheet`. |
| Error handling | Global ErrorBoundary + per-section boundary + `client_errors` persistence | ✅ | |
| PWA / manifest | Basic `manifest.webmanifest` | ✅ | No service worker / offline. |
| Payments | Stripe/Paddle | ❌ | Not in scope for internal tool. |
| i18n | Multi-language | ⛔ | English only. |
| Course import | Preview & edit before commit | ⛔ | Confirm-only screen; no per-topic pre-edit. |
| Custom emails | Branded auth emails | ⛔ | Uses Cloud defaults. |

## A4. Personas & journeys

### A4.1 SuperAdmin (bootstrap: `inkd@kdx.8shield.net`)
- Sees **User Management** view and **Admin Dashboard** view (roles `users`, `admin`).
- Can create/edit/delete tenants (`tenants_write`).
- Can grant/revoke any role for any user via `user_roles_admin_write`.
- Can optionally be scoped to a subset of tenants via `super_admin_scopes`; when scopes exist, `can_see_tenant` restricts them to that subset.
- Journey — provisioning a new tenant:
  1. Sign in.
  2. Admin Dashboard → (currently manual) insert tenant row.
  3. User Management → invite user by email → server sends magic link → on first sign-in `handle_new_user` creates a `profiles` row.
  4. Assign user to tenant (edit profile.tenant_id) and grant roles.

### A4.2 Editor (tenant-scoped)
- Full CRUD on courses, topics, templates, KB, tags, folders, albums, prompt presets, revisions.
- Journey — building a course from scratch:
  1. Editor view → Course sidebar → *New course* → name & description.
  2. Add topics; drag to reorder (persisted via `sort_order`).
  3. Use WYSIWYG or insert Content Templates (additive blocks). Revert-to-default strips template wrappers.
  4. Link media by drag-and-drop; assign KB resources; assign albums.
  5. Publish (status: `draft` → `published`).

### A4.3 Media manager (`media`)
- Full CRUD on media_items, folders, albums, tags. Cannot edit topics/courses.
- Journey — bulk import & tagging:
  1. Media Library → Bulk upload → drop N files.
  2. Files land in `media` bucket at `<tenant>/<user>/<filename>`, deduped by checksum.
  3. Select all → Bulk tag → apply.
  4. Move to folder → confirm.

### A4.4 Uploader (`uploader`)
- Isolated contributor. Can upload media into own-scoped folder; cannot see other uploaders' items unless promoted. Cannot delete other users' media (INSERT + UPDATE allowed, DELETE requires `editor`/`media`).

### A4.5 Presenter (`presenter`)
- Read-only across courses/topics/media, plus can present in Presenter view and draw over slides.
- If **presenter-only** (no other role), `Index.tsx` redirects them straight into Presenter/Gallery.

### A4.6 Podcast (`podcast`)
- Same isolation rule as presenter-only: redirected to Podcast/Gallery only.
- Can play any topic in podcast mode, record play analytics.

### A4.7 End listener (no account)
- No public surface. All views are gated by `LicenseGate` + `OnboardingGate`.

## A5. Feature catalogue

Grouped by module. Each entry lists key files.

### A5.1 Course Editor
- `CourseEditorView`, `CourseSidebar`, `TopicEditor`, `UndoRedoToolbar`.
- Sub-features:
  - Course CRUD, sort-order drag, course-level background (`courses.background_url`).
  - Topic status: `draft` / `published` (filters what Presenter/Podcast show). A third `scheduled` value was specified but never built; it was removed from the UI, the manual and the MCP tools on 2026-09-05.
  - `SimpleRichTextEditor` with `RichTextToolbar` (bold/italic/underline/link/lists/ordered/quote/color/font).
  - `TextTemplates` — scoped `<style>` blocks injected via `TopicEditor`.
  - `ContentTemplatesGallery` — additive layout blocks; `stripTemplateWrappers` for revert.
  - `CourseTemplatesDialog` — save/apply whole-course JSON blob templates (`course_templates` table).
  - `ImportCourseDialog` — document → outline → multi-pass generation.
  - `MoveTopicDialog` — move topic across courses.

### A5.2 Media Library
- `MediaLibraryView`, `MediaGrid`, `MediaListView`, `MediaExpandedView`, `MediaComparisonView`.
- `FolderTreePanel`, `MoveToFolderDialog`, `TagPanel`, `SearchableTagInput`, `BulkTagDialog`, `BulkUploadDialog`.
- `DeletedArchivesSection` — soft-deleted items with restore/permanent-delete.
- `MediaSortDropdown`, `MediaSelectionBar`.
- Storage path: `<tenant_slug>/<user_id>/<filename>` (collisions get numeric suffixes; see `mem://storage/filename-conventions`).
- Metadata: `metadata jsonb` (EXIF etc.), `checksum` (dedup), `public_url` (cached from Storage).

### A5.3 Albums
- `AlbumsSection`, `AlbumCard`, `AlbumDetailView`, `AlbumSlideshow`, `CreateAlbumDialog`, `AddMediaToAlbumDialog`.
- Ordered assets via `album_media.sort_order`. Zip export renames sequentially. Duplication is a supported operation.

### A5.4 Presenter
- `PresenterView`, `presenter/PresenterNavigation`, `presenter/DrawingCanvas`, `presenter/DrawingSaveDialog`.
- Layout: floating top-left toolbar; content max-width `max-w-6xl`; effective background = `topic.background_url || course.background_url`.
- Zoom: 25–500 %, wheel + button controls.
- Drawing: opens with `currentMedia` seeded as background; can save the canvas as a new `media_items` row.

### A5.5 Gallery
- `MediaGalleryView` — read-only gallery for Presenter/Podcast-only roles.

### A5.6 Podcast
- `podcast/PodcastView`, `podcast/SentenceMediaLinker`, `podcast/PodcastAnalytics`.
- Uses `useTTS` (AI Gateway TTS) to narrate `topics.podcast_script`.
- Sentence chips are generic ("Sentence 1"..N) — hover no longer leaks script text.
- `sentence_media_links` maps sentence index → media asset; displayed at the right moment during playback.
- Lyric-card fallback when no media is linked (dimmed background).
- `podcast_plays` records `duration_seconds` and `completed`.

### A5.7 Knowledge Base + Ask KD
- `KnowledgeBasePanel`, `KnowledgeChat`.
- `knowledge_resources` stores per-tenant KB entries (URL, PDF, note). `course_kb_links` associates them to specific courses (per-course scoping for retrieval).
- Ask KD calls `knowledge-query` (SSE): the function prepends a `sources` frame with citation metadata; `KnowledgeChat` renders citation chips.
- KB link processing: URL extraction + cache + reference-only metadata (no full-page dump).

### A5.8 Course Import (document → course)
- Pipeline:
  1. `parse-document` extracts text (PDF via pdfjs / Gemini OCR fallback; DOCX via mammoth), strips page chrome, keeps paragraph breaks.
  2. Client (`ImportCourseDialog`) splits into modules by regex (`splitIntoModules`), soft-wraps oversized modules at ~55 K chars.
  3. Confirm screen: module count + AI credit estimate.
  4. `generate-course` called with `mode: 'outline'` first (cheap, structural), then `mode: 'module'` per module (concurrency 2) returning full Markdown `content` for each sub-topic.
  5. Markdown rendered via `marked` and sanitized with DOMPurify.
- 20 MB upload guard, per-module retry, resumable on credit exhaustion.

### A5.9 AI features
- Routing: `_shared/ai-config.ts` prefers Lovable AI Gateway (`LOVABLE_API_KEY`) — model `google/gemini-2.5-flash` for text, `gemini-2.5-flash-image` for vision. Falls back to `CUSTOM_GEMINI_API_KEY` if set.
- Gate: `_shared/auth.ts::gateAiCredit` calls `check_rate_limit` (default 20/min) then `check_and_increment_ai_usage` (monthly cap on `profiles.ai_credits_limit`).
- Central client funnel: `useAi` hook + `useAiCredits` for meter display.

### A5.10 User Management
- `UserManagementPanel` + `manage-users` edge fn (super-admin only).
- Operations: `invite` (default, email link), `create` (direct with password), `update` (profile + roles), `delete`.
- Every op writes to `audit_log`.

### A5.11 Admin Dashboard
- `AdminDashboard` — 7-day event chart, top errors, recent audit log, per-tenant filters.
- Reads `app_events`, `client_errors`, `audit_log`.

### A5.12 Settings
- `SettingsSheet` — display name, password change (re-auth via `verifyPassword`), AI usage meter, sign-out-everywhere, KB link management shortcuts.

### A5.13 Data Transfer
- `DataTransferManager` — export a workspace to a JSON blob; import with ID remap (new UUIDs) preserving structure.

### A5.14 Cross-cutting
- `OnboardingGate` — friendly pending-account screen for signed-in users with no tenant/role.
- `ErrorBoundary` (global) + `SectionErrorBoundary` (per view) — persist to `client_errors`.
- `ActivityIndicator` — global spinner status.
- `AppManual` — role-filtered help panel.

## A6. RBAC & permissions matrix

Roles are stored in `public.user_roles(user_id, role, tenant_id)` where `role` is the enum `public.app_role`. The known values used in code and RLS are:

- `super_admin` (cross-tenant)
- `editor`
- `media`
- `uploader`
- `presenter`
- `podcast`

`has_role(uid, role)` is the security-definer function used by every policy.

### A6.1 View-level access (from `src/pages/Index.tsx` + `LicenseContext`)

| View | Required |
|---|---|
| Editor | not podcast-only, not presenter-only |
| Library | not podcast-only |
| Presenter | any role can access (redirected in if presenter-only) |
| Gallery | any role |
| Podcast | any role (redirected in if podcast-only) |
| Users | `super_admin` |
| Admin | `super_admin` |

### A6.2 Action / write matrix (derived from RLS)

| Object | Read (SELECT) | Create (INSERT) | Update (UPDATE) | Delete (DELETE) |
|---|---|---|---|---|
| `tenants` | super_admin or member of tenant | super_admin | super_admin | super_admin |
| `profiles` | self | self (trigger) | self | — |
| `user_roles` | self or super_admin | super_admin | super_admin | super_admin |
| `super_admin_scopes` | super_admin | super_admin | super_admin | super_admin |
| `courses` | tenant member | editor + tenant | editor + tenant | editor + tenant |
| `topics` | tenant member | editor + tenant | editor + tenant | editor + tenant |
| `topic_revisions` | tenant member | editor + tenant | — | editor + tenant |
| `topic_media` | tenant member (via topic) | tenant write (via topic) | tenant write | tenant write |
| `course_templates` | tenant member | editor + tenant | editor + tenant | editor + tenant |
| `knowledge_resources` | tenant member | editor + tenant | editor + tenant | editor + tenant |
| `course_kb_links` | tenant member (via course) | tenant write (via course) | tenant write | tenant write |
| `media_items` | tenant member | editor OR media OR uploader + tenant | editor OR media OR uploader + tenant | editor OR media + tenant (uploader cannot delete) |
| `media_folders` | tenant member | tenant write | tenant write | tenant write |
| `media_folder_items` | tenant member (via folder) | tenant write (via folder) | tenant write | tenant write |
| `media_tags` | tenant member (via media) | tenant write | tenant write | tenant write |
| `albums` | tenant member | editor OR media + tenant | editor OR media + tenant | editor OR media + tenant |
| `album_media` | tenant member (via album) | tenant write (via album) | tenant write | tenant write |
| `sentence_media_links` | tenant member (via topic) | tenant write (via topic) | tenant write | tenant write |
| `podcast_plays` | tenant member | any authenticated tenant member | tenant write | — |
| `ai_prompt_presets` | tenant member | editor + tenant | editor + tenant | editor + tenant |
| `ai_usage` | self or super_admin | (via SECURITY DEFINER RPC) | (via RPC) | super_admin |
| `rate_limit` | super_admin | (via SECURITY DEFINER RPC) | (via RPC) | (RPC-managed) |
| `app_events` | super_admin | authenticated (self or null) | — | — |
| `audit_log` | super_admin | authenticated (self or super_admin) | — | — |
| `client_errors` | super_admin | authenticated (self or null) | — | — |

Notes:
- `can_see_tenant(uid, slug)` = tenant member OR super-admin (narrowed by `super_admin_scopes` when present).
- `can_write_tenant(uid, slug)` = tenant member (of *that* tenant) OR super-admin (unconstrained).

### A6.3 Role permutations that matter

The client uses these composite booleans (`LicenseContext.tsx` lines 188–195):

- `canEdit` = `editor` (or super_admin).
- `canManageMedia` = any of `media | uploader | editor`.
- `canPresent` = `presenter | editor`.
- `canPodcast` = `podcast | editor`.
- `canUpload` = `uploader | media | editor`.
- `isUploaderOnly` = `uploader` and none of `media | editor`.
- `isPresenterOnly` = `presenter` and none of `editor | media | uploader`.
- `isPodcastOnly` = `podcast` and none of `editor | media | uploader | presenter`.

Restricted-only roles are auto-redirected to their allowed view on load; the sidebar/nav hides sections they cannot enter.

## A7. Multi-tenancy model

- **Table:** `public.tenants (id uuid, slug text unique, display_name text, ...)`.
- **User → tenant:** `profiles.tenant_id → tenants.id`. Every user belongs to at most one tenant (except super-admins).
- **Row → tenant:** every domain table carries an `admin_name text` column (== tenant slug). Even relational rows (album_media, topic_media, media_tags, media_folder_items, sentence_media_links) derive tenant via `tenant_of_album/folder/media/topic` SECURITY DEFINER helpers.
- **RLS predicates:** `can_see_tenant(uid, admin_name)` and `can_write_tenant(uid, admin_name)`.
- **Storage:** bucket `media` is PRIVATE, path convention `<tenant_slug>/<user_id>/<filename>`. Reads go through signed links (`src/lib/mediaUrl.ts`, `src/hooks/useSignedMediaUrl.ts`, 8-hour expiry); storage.objects RLS scopes writes per-tenant and reads to your workspaces plus anything `can_see_media` allows.
- **Super-admin narrowing:** rows in `super_admin_scopes(user_id, tenant_id)` restrict a super-admin's *read* visibility. If a super-admin has zero rows in that table, they can see every tenant.

---

# Part B — Engineering Reference

## B1. Architecture overview

```text
                                ┌───────────────────────────────┐
                                │        Browser (SPA)          │
                                │  React 18 · Vite 5 · TS 5     │
                                │  TanStack Query · Zustand     │
                                │  shadcn/Radix · Tailwind v3   │
                                └──────────────┬────────────────┘
                                               │  supabase-js
                                               │  (HTTPS + JWT)
                    ┌──────────────────────────┼──────────────────────────┐
                    │                          │                          │
             ┌──────▼──────┐            ┌──────▼──────┐            ┌──────▼──────┐
             │ Postgres    │            │ Auth (GoTrue)│            │  Storage    │
             │ RLS + fns   │            │ Google + Pwd │            │ media bkt  │
             └──────▲──────┘            └──────────────┘            └─────────────┘
                    │
                    │ SECURITY DEFINER RPC (has_role, can_see_tenant, …)
                    │
             ┌──────┴────────────────────────────────────┐
             │        Edge Functions (Deno)              │
             │  login · manage-users · parse-document    │
             │  generate-course · generate-topic-content │
             │  suggest-topic-images · knowledge-query   │
             │  healthcheck                              │
             └──────────────┬────────────────────────────┘
                            │
                            │  fetch (server-side)
                            ▼
                 ┌────────────────────────┐
                 │  Lovable AI Gateway    │
                 │  Gemini 2.5 Flash /    │
                 │  Flash-Image / TTS     │
                 └────────────────────────┘
```

**Sample data flows**

- *Topic save:* `TopicEditor` → optimistic `useAutoSync` → `useCourses.updateTopic` → `supabase.from('topics').update(...)` (RLS enforces `editor + tenant`) → success updates `topic_revisions` (via trigger `trim_topic_revisions` capping at 20).
- *Media upload:* `BulkUploadDialog` → `supabase.storage.from('media').upload(<tenant>/<user>/<file>)` → checksum computed client-side → `media_items` insert (dedup skipped if checksum exists).
- *Ask KD:* `KnowledgeChat` → `fetch` (with `getAuthFetchHeaders`) → `knowledge-query` edge fn → `requireUser` → `gateAiCredit` → retrieves KB → SSE stream: first frame `sources`, then token frames → client renders chips + streaming text.
- *Course import:* `ImportCourseDialog` → `parse-document` (structural) → `generate-course` `outline` → per-module `generate-course` `module` → topic inserts via `useCourses.createTopicsBulk`.

## B2. Tech stack & conventions

- **Client:** React 18.3, Vite 5.4, TypeScript 5.8, Tailwind CSS 3.4, shadcn UI (Radix), TanStack Query 5, Zustand 5, React Router 6, React Hook Form + Zod, Framer Motion, embla-carousel, sonner + Radix toast, dompurify 3, marked 18, jszip, file-saver, `date-fns`.
- **Server:** Supabase Postgres 15, Edge Functions on Deno (`https://esm.sh/@supabase/supabase-js@2`).
- **AI:** Lovable AI Gateway (default) — Gemini 2.5 Flash / Flash-Image via OpenAI-compatible chat completions endpoint.
- **Testing:** Vitest 3 (unit), Playwright (E2E under `e2e/`).
- **Lint:** ESLint 9 + typescript-eslint + react-hooks/react-refresh.
- **Conventions:**
  - All context/provider imports use the `@/` alias (avoids HMR duplicate-context bugs). See `mem://architecture/import-standardization`.
  - `src/integrations/supabase/client.ts` and `src/integrations/supabase/types.ts` are generated; do **not** hand-edit.
  - DOMPurify allow-list is customized to permit inline `<font>` / style attributes needed by the WYSIWYG. See `src/lib/sanitizeHtml.ts`.
  - All images use `onError` fallback + `referrerPolicy="no-referrer"`.
  - Every heavy view is `React.lazy`-loaded with a stale-chunk retry wrapper (`lazyWithRetry`) in `src/pages/Index.tsx`.
  - Design tokens live in `src/index.css`; **no hardcoded color utilities** (`text-white`, `bg-black`, arbitrary hex).

## B3. Repository layout

```
├── docs/                        ← this handover
├── e2e/                         ← Playwright E2E specs
├── public/                      ← manifest, favicon, robots.txt, llms.txt, courseminds-pro.html
├── src/
│   ├── App.tsx                  ← provider tree + routes
│   ├── main.tsx                 ← Vite entry
│   ├── index.css                ← Tailwind + design tokens
│   ├── pages/
│   │   ├── Index.tsx            ← view switch, lazyWithRetry
│   │   ├── ResetPassword.tsx    ← public reset link target
│   │   └── NotFound.tsx
│   ├── components/              ← feature components (see A5)
│   │   ├── course/  media/  albums/  podcast/  presenter/  topic/  editor/  ui/
│   ├── contexts/                ← App, Activity, Shared, History, License, sharedContexts
│   ├── hooks/                   ← useCourses, useMedia, useAlbums, useAi, useTTS, …
│   ├── lib/                     ← authFetch, license, licenseToken, adminFilter, sanitize, search, workspaceIdentity, knowledgeBase, mediaMetadata, fileSystem
│   ├── integrations/
│   │   ├── supabase/            ← generated client + types (DO NOT EDIT)
│   │   └── lovable/             ← Lovable Cloud helpers
│   ├── store/appStore.ts        ← Zustand store (misc UI state)
│   └── test/                    ← vitest example + setup
├── supabase/
│   ├── config.toml              ← generated
│   ├── functions/               ← edge functions + _shared
│   └── migrations/              ← 37 migrations (2026-01 → 2026-07)
├── package.json · vite.config.ts · tailwind.config.ts · tsconfig*.json
└── playwright.config.ts · vitest.config.ts · eslint.config.js
```

## B4. Frontend deep dive

### B4.1 Provider tree (`src/App.tsx`)

```
QueryClientProvider
└─ TooltipProvider
   └─ ErrorBoundary                         ← global; persists to client_errors
      └─ LicenseProvider (alias AuthProvider)
         └─ AppProvider                     ← currentView + selectedCourseId/TopicId
            └─ ActivityProvider             ← global loading indicator
               └─ SharedDataProvider        ← singletons: useCourses/useMedia/useAlbums
                  └─ ToastProvider
                     └─ BrowserRouter
                        └─ HistoryProvider  ← undo/redo (must be inside Router)
                           └─ Routes
```

Routes:

- `/reset-password` → `ResetPassword` (public).
- `/*` → `LicenseGate > OnboardingGate > (Index | NotFound)`.

### B4.2 Contexts

| Context | Responsibility |
|---|---|
| `LicenseContext` | Wraps supabase.auth; loads `profiles`, `user_roles`, `tenants`, `super_admin_scopes`. Exposes `license`, role booleans, `verifyPassword`, `signOut`, `refresh`. Re-exports as `AuthProvider`/`useAuth`. Populates the module-level `_currentLicense` cache used by legacy hooks. |
| `AppContext` | `currentView`, `selectedCourseId`, `selectedTopicId`. |
| `ActivityContext` | Global activity indicator. |
| `SharedDataContext` | Instantiates `useCourses` / `useMedia` / `useAlbums` exactly once; on identity change, forces re-fetch. Values published through `CoursesCtx`/`MediaCtx`/`AlbumsCtx` defined in `sharedContexts.ts` (kept in a separate module so HMR doesn't reset context identity). |
| `HistoryContext` | 20-step atomic undo/redo. Actions record patches; keyboard shortcuts wired at editor level. |
| `ToastContext` | In-app toast queue (used *alongside* Radix + sonner during migration; can be consolidated). |

### B4.3 Hooks reference (all under `src/hooks/`)

| Hook | Purpose |
|---|---|
| `useAuth` | Alias of `useLicense`. |
| `useLicense` | Access identity + role booleans (see LicenseContext). |
| `useCourses` | CRUD for courses + topics + topic_media + status; sort ordering; bulk topic creation. Reads `admin_name` from license. Optimistic updates + refetch. |
| `useCoursesWithActivity` | `useCourses` wrapped in activity indicator. |
| `useMedia` | CRUD for media_items; upload → storage + row; dedup; soft delete/restore. |
| `useMediaStore` | Zustand store for transient UI (selection, filters). |
| `useMediaWithActivity` | Wrapper. |
| `useAlbums` | CRUD for albums + album_media. |
| `useFolders` | CRUD for media_folders + media_folder_items. |
| `useHistory` | Push/pop undo entries. |
| `useAutoSync` | Debounced auto-save with `lastSyncedAt` + `isSyncing`; exposed in `Header`. |
| `useAi` | Central AI funnel: builds request, calls edge fn, unwraps SSE / JSON, surfaces 402/429/403 as typed errors. |
| `useAiCredits` | Reads current-month `ai_usage` for the meter. |
| `useTTS` | Text-to-speech via AI Gateway; caches per-sentence. |
| `useSentenceMediaLinks` | CRUD for `sentence_media_links`. |
| `usePodcastAnalytics` | Aggregations for `PodcastAnalytics`. |
| `useTelemetry` | Records `app_events` on view changes and key actions. |
| `useTopicRevisions` | Reads `topic_revisions` (capped at 20 by trigger). |
| `useCourseTemplates` | CRUD for `course_templates` JSON blobs. |
| `useWorkspaceUserId` | Legacy: returns Supabase user id (kept for callsites). |
| `use-mobile` | Media query hook (768 px). |
| `useToast` / `use-toast` | Shim across Radix, sonner, and in-app toasts. |

### B4.4 Component reference (highlights)

- **Header:** view switcher, activity indicator, settings sheet, sign-out.
- **CourseSidebar / CourseEditorView / TopicEditor:** structured authoring; injects text-template `<style>` blocks.
- **RichTextToolbar / SimpleRichTextEditor:** contentEditable with hard-coded exec commands; supports bullets, ordered lists, quote (added 2026-07), color, font.
- **ContentTemplatesGallery:** additive template blocks; `stripTemplateWrappers` implements "Reset to default layout".
- **MediaLibraryView:** grid/list + folder tree; drag from grid onto topic for linking (`DraggableMediaGrid`).
- **AlbumsSection & children:** album lifecycle including `AlbumSlideshow`.
- **PresenterView:** central rendering + zoom + background overlay + toolbar. Media zoom uses `expandedZoom` state; wheel-zoom bound to images. Toolbar at `top-4 left-4`.
- **PresenterNavigation:** keyboard bindings (arrows, space, home/end, F for fullscreen, D for draw).
- **DrawingCanvas:** HTML canvas with brush/eraser/color/thickness; seeds background from `currentMedia`.
- **DrawingSaveDialog:** persist canvas as a new `media_items` row.
- **PodcastView:** sentence chips (generic labels), waveform-less scrubber, per-play analytics recording, lyric-card fallback.
- **KnowledgeChat / KnowledgeBasePanel:** SSE chat, source chips.
- **UserManagementPanel:** table + invite/create/update/delete dialogs.
- **AdminDashboard:** telemetry charts (Recharts), top errors table, audit log.
- **SettingsSheet:** display name, password change, AI meter, sign-out-everywhere.
- **DataTransferManager:** export/import JSON with UUID remap.
- **ErrorBoundary / SectionErrorBoundary:** capture + persist + fallback UI.
- **AppManual:** in-app help; content filtered by role.

### B4.5 Styling & tokens
- `src/index.css` defines HSL design tokens, gradients, backdrop-blur classes, and injects the text-template scope styles.
- `tailwind.config.ts` extends colors via CSS vars; `@tailwindcss/typography` used for prose.
- Mobile: sidebars collapse into sheets below 768 px; touch targets ≥ 44 px per shadcn defaults.

## B5. Backend deep dive

### B5.1 Schema (public schema, as of introspection 2026-07-05)

Grouped for clarity. All have RLS enabled; grants issued per Cloud rules.

**Identity & tenancy**
- `tenants(id, slug, display_name, created_at, updated_at)`
- `profiles(id, user_id, email, display_name, tenant_id, ai_credits_limit, allowed_course_ids[], allowed_topic_ids[], created_at, updated_at)`
- `user_roles(id, user_id, role app_role, tenant_id, created_at)` — enum `app_role`
- `super_admin_scopes(user_id, tenant_id)` — composite PK

**Content**
- `courses(id, user_id, title, description, sort_order, admin_name, is_deleted, deleted_at, deleted_by, background_url, created_at, updated_at)`
- `topics(id, course_id, user_id, title, content, sort_order, podcast_mode, podcast_script, admin_name, is_deleted, deleted_at, deleted_by, status, presenter_notes, background_url, created_at, updated_at)`
- `topic_revisions(id, topic_id, admin_name, title, content, podcast_script, saved_by, created_at)`
- `topic_media(id, topic_id, media_id, sort_order, created_at)`
- `course_templates(id, name, description, template_data jsonb, admin_name, created_by, created_at)`
- `sentence_media_links(id, topic_id, media_id, sentence_index, sentence_text, created_at)`

**Media**
- `media_items(id, user_id, name, display_name, type, storage_path, file_size, public_url, admin_name, is_deleted, deleted_at, deleted_by, metadata jsonb, checksum, created_at, updated_at)`
- `media_folders(id, user_id, name, parent_id, sort_order, admin_name, created_at, updated_at)`
- `media_folder_items(id, folder_id, media_id, created_at)`
- `media_tags(id, media_id, tag, created_at)`
- `albums(id, user_id, name, description, cover_media_id, admin_name, created_at, updated_at)`
- `album_media(id, album_id, media_id, sort_order, created_at)`

**Knowledge**
- `knowledge_resources(id, course_id, resource_type, resource_id, notes, link_url, admin_name, created_by, created_at)`
- `course_kb_links(id, kb_entry_id, course_id, linked_by, linked_at)`

**Podcast**
- `podcast_plays(id, topic_id, course_id, played_by, duration_seconds, completed, admin_name, created_at)`

**AI**
- `ai_prompt_presets(id, admin_name, name, scope, prompt, created_by, created_at, updated_at)`
- `ai_usage(id, user_id, month text, count, updated_at)` — unique (user_id, month)
- `rate_limit(id, user_id, action, window_start, count)`

**Ops / telemetry**
- `app_events(id, user_id, admin_name, event_type, payload jsonb, created_at)`
- `client_errors(id, user_id, user_email, tenant_slug, message, stack, url, user_agent, created_at)`
- `audit_log(id, actor_id, actor_email, action, target_type, target_id, details jsonb, created_at)`

### B5.2 RLS policies (highlights)

Every table above has RLS enabled. Patterns:

- **Tenant-scoped read:** `USING can_see_tenant(auth.uid(), admin_name)`.
- **Tenant-scoped write:** `USING+WITH CHECK can_write_tenant(auth.uid(), admin_name)`.
- **Role-restricted write:** additionally `has_role(auth.uid(), 'editor')` (or `'media'`, `'uploader'` variants).
- **Junction tables** use `tenant_of_*` helpers to derive tenant from the referenced row.
- **Ops tables:** `app_events` / `client_errors` / `audit_log` — insert restricted to self (or null user_id for anonymous events); select restricted to `is_super_admin`.

Full policy dump was pulled during authoring; the full text lives in `pg_policies` — run `SELECT * FROM pg_policies WHERE schemaname='public';` to inspect.

### B5.3 Database functions (SECURITY DEFINER unless noted)

| Function | Purpose |
|---|---|
| `has_role(uid, role app_role)` | Returns true if user has the role. |
| `is_super_admin(uid)` | Convenience for `has_role(_, 'super_admin')`. |
| `current_tenant_slug(uid)` | Reads `profiles.tenant_id → tenants.slug`. |
| `can_write_tenant(uid, slug)` | tenant member OR super-admin. |
| `can_see_tenant(uid, slug)` | tenant member OR super-admin (narrowed by `super_admin_scopes`). |
| `tenant_of_topic(topic_id)` | Returns `topics.admin_name`. |
| `tenant_of_folder(folder_id)` | Returns `media_folders.admin_name`. |
| `tenant_of_album(album_id)` | Returns `albums.admin_name`. |
| `tenant_of_media(media_id)` | Returns `media_items.admin_name`. |
| `update_updated_at_column()` | Trigger utility. |
| `check_rate_limit(uid, action, max_per_minute default 30)` | 1-minute sliding window per (user, action). |
| `check_and_increment_ai_usage(uid)` | Monthly counter against `profiles.ai_credits_limit`; returns `{allowed, used, limit}`. |
| `handle_new_user()` | On `auth.users` insert: creates a `profiles` row; if email is the bootstrap super-admin and no super-admin exists yet, assigns super_admin + all functional roles under tenant `inkd`. |
| `trim_topic_revisions()` | Trigger: keeps only the 20 most recent revisions per topic. |

### B5.4 Storage

- Single bucket: **`media`** (public).
- Path convention: `<tenant_slug>/<user_id>/<filename>` (numeric suffix on collision).
- `storage.objects` RLS mirrors tenant-scoped writes (upload paths validated by prefix).
- All rendered URLs come from the bucket — no proxy, no third-party CDN.

### B5.5 Edge functions

Every function starts with `requireUser()` from `_shared/auth.ts` unless explicitly public. All AI-consuming functions call `gateAiCredit()`. All responses use `corsHeaders`.

| Function | Purpose | Notable behavior |
|---|---|---|
| `healthcheck` | Trivial liveness ping. | No auth. |
| `manage-users` | Super-admin ops: `invite`, `create`, `update`, `delete`. | Writes `audit_log`. Guards with `user.isSuperAdmin`. |
| `parse-document` | Extract text from PDF/DOCX. | PDF via pdfjs; DOCX via mammoth; falls back to Gemini OCR for scanned PDFs. Preserves `\n\n`; strips repeating page chrome and pacing markers like `[ Pause ]`. |
| `generate-course` | AI course generation. | Two modes: `outline` (detect course name + modules) and `module` (per-module → sub-topics with full Markdown `content`). `MAX_TEXT_LENGTH = 60000`. |
| `generate-topic-content` | AI-fill a single topic. | Uses tenant `ai_prompt_presets` when available. |
| `suggest-topic-images` | Vision-model image suggestions from topic content. | Uses `gemini-2.5-flash-image`. |
| `knowledge-query` | RAG-lite chat over KB. | SSE stream — first frame is a JSON `sources` frame, then token frames. |

**Shared helpers**
- `_shared/auth.ts` — `corsHeaders`, `jsonResponse`, `unauthorized`, `serviceClient`, `requireUser`, `gateAiCredit`, `hasAnyRole`.
- `_shared/ai-config.ts` — `getAiConfig(preferredModel?)` picks Lovable Gateway first, then `CUSTOM_GEMINI_API_KEY`.

### B5.6 Secrets inventory

| Secret | Purpose |
|---|---|
| `LOVABLE_API_KEY` | Lovable AI Gateway. |
| `SUPABASE_URL` / `SUPABASE_ANON_KEY` / `SUPABASE_PUBLISHABLE_KEY(S)` / `SUPABASE_SECRET_KEYS` / `SUPABASE_SERVICE_ROLE_KEY` / `SUPABASE_JWKS` / `SUPABASE_DB_URL` | Backend. |
| `PERPLEXITY_API_KEY` | Connector-managed, used by KB link enrichment (optional). |
| `LICENSE_SECRET_KEY` / `LICENSE_SIGNATURE_SALT` / `LICENSE_ISSUER_ID` | Legacy license-token flow. Unused since the `login` function was removed (2026-09-05); safe to delete with `src/lib/license*.ts`. |

## B6. AI subsystem

- **Model routing:** `_shared/ai-config.ts` returns `{url, key, model, imageModel, isLovableGateway}` — prefers `LOVABLE_API_KEY` and Lovable's OpenAI-compatible URL.
- **Default models:** `google/gemini-2.5-flash` (text), `gemini-2.5-flash-image` (vision).
- **Client funnel:** `useAi` — every AI-touching UI feature funnels through here; handles 402 (credit exhausted), 429 (rate limit), 403 (role) with typed toasts.
- **Server gate:** `gateAiCredit(svc, userId, action, perMinute=20)` — rate-limit first, then increment monthly usage. Fail-open on infra error to avoid blocking users.
- **Prompt presets:** stored per tenant; not yet exposed in UI (see gap analysis).
- **Ask KD citations:** `knowledge-query` prepends a `sources` SSE frame with `{title, url, resource_type}` entries; `KnowledgeChat` renders them as chips beneath the answer.
- **Course import multi-pass:** outline → module chunks (concurrency 2) → topic inserts. Per-module retry if one call fails.

## B7. Auth & session

- **Native Supabase auth** (email/password + Google OAuth).
- **Session persistence:** localStorage (`src/integrations/supabase/client.ts`).
- **Bootstrap super-admin:** `handle_new_user()` grants all roles + tenant `inkd` when `inkd@kdx.8shield.net` first signs in and no super-admin exists.
- **Back-compat aliases:** `useAuth`/`AuthProvider`/`AuthGate` re-export `useLicense`/`LicenseProvider`/`LicenseGate`. Older callsites still use the license names.
- **Password reset:** `/reset-password` page uses Supabase magic link flow.
- **Sign-out-everywhere:** `SettingsSheet` calls `supabase.auth.signOut({scope: 'global'})`.
- **verifyPassword:** re-signs in with current credentials to gate destructive operations (does not invalidate existing session because Supabase issues a fresh JWT).

## B8. Data lifecycle

- **Create:** always via authenticated user; `admin_name` derived from `LicenseContext.adminName` (tenant slug); RLS validates.
- **Update:** optimistic UI + `useAutoSync` (debounced), then trigger records `topic_revisions`.
- **Soft delete:** `is_deleted=true`, `deleted_at=now()`, `deleted_by=email`. Visible in `DeletedArchivesSection`.
- **Restore:** clear the three fields.
- **Permanent delete:** removes row (and dependent rows via app-side cascade because there are no ON DELETE CASCADE FKs on domain tables; the app deletes junctions first).
- **Storage cleanup:** permanent delete also removes the storage object at `storage_path`.
- **Revision cap:** `trim_topic_revisions` trigger keeps only latest 20 per topic.

## B9. Telemetry & observability

- **`app_events`:** navigation and key actions (fields: `event_type`, `payload jsonb`).
- **`client_errors`:** written by `ErrorBoundary` + `SectionErrorBoundary`.
- **`audit_log`:** written by `manage-users` and any admin-sensitive action.
- **`AdminDashboard`** consumes all three; only super-admins can SELECT them.
- Console logging is intentional in edge functions (`console.error("gateAiCredit error", …)` etc.); visible in the Cloud → Edge Functions logs pane.

## B10. Import / Export pipelines

### JSON workspace transfer (`DataTransferManager`)
- Export: gathers courses, topics, media metadata (not files), albums, tags, folders; produces a single JSON blob.
- Import: assigns new UUIDs, rewires references (courseId → new id, topicId → new id, mediaId → new id), inserts in dependency order.

### Document → Course (`ImportCourseDialog`)
- Upload guard: 20 MB.
- `parse-document` returns text preserving paragraph breaks; strips page numbers and `[ Pause ]` markers.
- Client detects modules using regex on `## Module N` / `MODULE N —` / `Chapter …` / `Section …`.
- Oversized modules are soft-wrapped at ~55 K chars.
- Confirm screen shows detected modules + estimated AI credits.
- Generation runs with concurrency 2; per-module retry on transient failure.
- Markdown → sanitized HTML via `marked` + DOMPurify.

## B11. Build, deploy, environments

- **Dev:** `npm run dev` (Vite on :8080). Preview and Published URLs are served by Lovable.
- **Build:** `npm run build` (Vite; SWC React plugin).
- **Deploy:** managed by Lovable Cloud on push to main. Custom domain `skiff.in` set up in the Lovable dashboard.
- **Env vars (client, VITE_):** `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_PROJECT_ID` (all generated; do not hand-edit `.env`).
- **Env vars (server):** see B5.6 secrets.

## B12. Testing

- **Unit:** `vitest` — one example test (`src/test/example.test.ts`). Coverage is minimal.
- **E2E:** Playwright suite under `e2e/`:
  - `auth.spec.ts` — login/logout smoke.
  - `production-readiness.spec.ts` — manifest, robots, llms.txt, no 500s on public routes.
- CI is not configured in-repo (Lovable runs its own checks).

## B13. Security posture

- **RLS everywhere:** every domain table locked behind `can_see_tenant` / `can_write_tenant`.
- **Roles in a separate table** (`user_roles`), never on `profiles` — resistant to privilege-escalation attacks.
- **Security-definer helpers** used to break recursion in policies.
- **DOMPurify** sanitizes all user-authored HTML; a curated allow-list permits `<font>`, `style` attribute, colors, and text formatting.
- **Referrer policy** on images: `no-referrer`.
- **Auth guards:** every edge function calls `requireUser`; sensitive functions additionally check `hasAnyRole` or `user.isSuperAdmin`.
- **Rate limit + credit cap** on every AI call.
- **Storage:** tenant + user prefix; validated by storage.objects RLS.
- **Known weak spots:** see [C1](#c1-known-limitations).

---

# Part C — Gap Analysis & Roadmap

## C1. Known limitations

| Area | Limitation | Impact | Root cause |
|---|---|---|---|
| Course import | Very large documents (>60 K chars per module) still risk truncation inside `generate-course`. | Loss of teaching content in edge cases. | `MAX_TEXT_LENGTH = 60000` client-side cap on per-module call. |
| Course import | Module detection depends on `## Module`/`Chapter`/`Section` regex. | Documents with unusual headings degrade to a single module. | No AI-assisted TOC detection. |
| Presenter | Media larger than viewport can overflow if template forces fixed heights. | Visual glitch. | Slide templates set inline heights; presenter uses `max-w-6xl` container. |
| Presenter | `presenter_notes` column exists but limited UI. | Not used in practice. | Not built out. |
| Podcast | No waveform scrubber; sentence chips only. | Feels basic. | TTS chunks are ephemeral; caching per sentence is best-effort. |
| Media | No video poster/thumbnail generation. | Video tiles show a black frame in grid. | No ffmpeg path in Cloud. |
| Media | Docs (PDF/DOCX) rely on iframe + Google Docs Viewer fallback. | Some tenants block the viewer. | No self-hosted PDF renderer. |
| AI | Prompt presets exist in DB but no UI. | Cannot customize per tenant. | Deferred. |
| Auth | HIBP leaked-password check not enabled. | Users can pick pwned passwords. | Toggle not flipped. |
| Auth | SAML/SSO not wired. | Enterprise adoption friction. | Not requested. |
| Emails | Auth/transactional emails use Cloud defaults. | Non-branded. | Custom email templates not scaffolded. |
| Realtime | No supabase-realtime subscriptions; collaborators don't see each other's edits live. | Concurrent edits can clobber each other. | Auto-sync + optimistic-only. |
| Offline | Zero offline support. | Presenter fails without connection. | No service worker; media served from Cloud storage. |
| i18n | English only. | Non-English tenants unsupported. | Not scoped. |
| Mobile | Presenter drawing on touch not tested. | Might feel awkward. | Canvas events wired for mouse. |
| RLS super-admin scoping | `can_write_tenant` does not consult `super_admin_scopes`; a scoped super-admin can still *write* outside their scoped tenants. | Elevated risk if scoped supers exist. | Read-scoping was implemented; write-scoping was not. |

## C0a. Refresh log — 2026-09-13

Changes since the 2026-09-05 edition:

- **3D model media.** `media_items.type` now accepts `model`. GLB is primary, STL and PLY supported, OBJ refused with a clear message. `src/lib/media/modelSniff.ts` identifies a file by extension and, when the name has none, by its first 128 bytes (a `Range: bytes=0-127` request). `src/components/media/ModelViewer.tsx` lazy-loads Three.js, orbits/zooms, renders with `preserveDrawingBuffer: true` so the drawing tools can capture it, freezes the camera while the pen is active, and shows tap-to-load above 8 MB on phones. Uploads are capped at 40 MB per model. Models appear in Library, regular Presenter and the cinematic presenter; they are excluded from Podcast and from sentence media linking. Poster stills are tier-2 background bookkeeping — a failure never surfaces to the author.
- **Author-prepared podcast translations.** New table `topic_script_translations` (one row per topic × language, sentence array, `human_edited` flags, source fingerprint, `draft | ready | stale | failed`). Languages are exactly French, Russian and Hindi. Translation runs **on the author's device** through the browser Translator API — one call per English sentence, in order, so `sentence_media_links.sentence_index` stays valid by construction. There is no paid-AI fallback. Author UI: `src/components/podcast/TopicLanguagesPanel.tsx` (per-language enable with model-download progress, translate, paste, per-line editing, mark ready) and `CourseLanguagesDialog.tsx` (course-wide resumable "Prepare all"). `src/hooks/useTranslationQueue.ts` re-translates in the background after a script save and can never block or corrupt the save. Editing the script fingerprints stale and the player never serves a mismatch. Viewers only see languages marked ready; machine translations are labelled. `supabase/functions/translate-script` still exists but is unused — delete it once French, Russian and Hindi have each completed a real end-to-end run.
- **Mobile narration stabilised.** The 9-second keepalive and the sentence watchdog no longer restart sentences on engines that omit boundary events. Mid-topic language switches take effect immediately and resume on the same sentence. A status line always states what playback is doing; missing device voices are named with platform install steps rather than silence.
- **Project-monitoring findings closed (this refresh).**
  - Cinematic presenter passed a display name without a file extension, so every 3D model was read with the wrong loader. It now passes `fileName` and `posterUrl`, with the byte-sniff fallback above.
  - A lapsed session produced ~100 "permission denied" errors a day. `src/lib/authRecovery.ts` now catches the degraded-auth signal on reads, renews the session once (at most one attempt per 10 seconds, de-duplicated), retries the fetch, and otherwise signs out to a proper sign-in prompt. Wired into `useCourses`, `useMedia` and `useAlbums`.
  - Knowledge-base inserts sent `admin_name: licenseAdminName || null` and failed for anyone whose workspace tag was unset. The column is now left to the database trigger, and refusals report a real permission message instead of "Failed to add resource".
  - A picture that failed once re-downloaded on every render (`Date.now()` computed in render). `ResilientMediaImage` and `StageFrame` now hold the retry address in state and retry exactly once.
  - Multi-workspace members saw their second workspace as read-only. `tenants_select` was widened to any workspace the user belongs to, matching what the server already accepted.
- **Deliberate RLS exceptions, stated plainly.** Coverage is *not* uniform: `email_outbox`, `rate_limit` and `super_admin_scopes` each carry exactly one policy, and the two backup tables carry none. That is intended. A diff of all migration-declared policies against live `pg_policies` shows nothing missing; the 96→94 count change was four `user_licenses` policies removed and two `canvas_elements` policies added.
- **Reverts leave drift.** Lovable reverts code but not migrations and not data. After any revert, check schema and row-level drift explicitly (a past revert left a dropped column gone and five duplicate `free_frames` rows behind).

## C0. Refresh log — 2026-09-05


Changes since the 2026-07-05 edition:

- **Header** — preview/production/custom-domain URLs corrected.
- **`user_licenses` dropped.** The table held 0 rows, all four verbs were denied at the RLS layer and no code path read it. Removed by migration; all references in this document deleted.
- **`topics.status = 'scheduled'` removed.** Never implemented (no scheduler, no UI, 0 rows). The value is gone from the manual and the MCP tool schemas, and the column now carries a database check constraint allowing only `draft` and `published`.
- **Storage decision recorded.** The `media` bucket stays **public** — teaching content, and a public bucket keeps cross-hierarchy sharing simple. Visibility in Presenter/Podcast is governed by topic/course sharing (`can_see_tenant` and friends), not by the bucket. If sensitive material is ever hosted, switch to signed URLs: that means a private bucket plus `createSignedUrl` at every read site (media grid, expanded viewer, Presenter, Podcast, albums, offline export, drawing capture) and a short-lived cache — a deliberate project, not a toggle.
- **Drawing exports.** Replay GIFs can optionally re-capture the slide per frame ("let the slide move"), off by default because each frame is a fresh rasterisation (~2-4x file size). Decoding true per-frame animation from source GIF/WebP assets remains unbuilt and enhancement-only.
- **Roles, write integrity, media migration, permission mirror** — see the turn notes in `roadmap.md`; the RBAC and RLS sections below reflect the current `has_role_in` / `can_author_in` / `can_media_in` helpers.

## C2. Tech debt

- **License-token remnants** — `src/lib/licenseToken.ts`, `src/lib/license.ts` and the `LICENSE_*` secrets remain from the pre-native-auth era. The `login` edge function and the `user_licenses` table have been removed (2026-09-05); the remaining files are unreferenced by the app and safe to delete.
- **Back-compat aliases** — `useLicense` / `LicenseProvider` / `LicenseGate` are re-exported as `useAuth` / `AuthProvider` / `AuthGate`. Migrating all callsites and dropping the license names will reduce cognitive load.
- **Toast systems:** three coexist (Radix `useToast`, sonner, in-app `ToastProvider`). Consolidating to one is a small cleanup.
- **`src/pages/Index.tsx`** view-switch giant switch statement can migrate to file-based routes (nested `Route`s) once we accept a URL for each view (currently everything is on `/`).
- **README** is the Lovable template — should be replaced with a real project README.
- **Zustand `appStore.ts` vs `AppContext.tsx`** — some UI state lives in both. Pick one.
- **Nested tenant fetch** for super_admin_scopes uses two round-trips because there is no FK from `super_admin_scopes` to `tenants` (`LicenseContext` lines 91–100). Add the FK + a joined query.
- **37 migration files** — historical; consider a squashed baseline for readability (never edit historic files).

## C3. Fulfilled vs original vision

- ✅ Single workspace for authoring + presenting + podcasting.
- ✅ Hard tenant isolation via RLS (not client filters).
- ✅ Additive, non-destructive editing with 20-step undo.
- ✅ Prezi-inspired presenter aesthetic.
- ✅ AI as assistant with credit + rate limits.
- ✅ White-labelled (no vendor names in UI, custom dialogs).
- 🟡 Course import that preserves *all* teaching content — significantly better after 2026-07 changes, still not perfect on very long / oddly-structured documents.
- 🟡 Presenter notes surface — data column exists; UI is thin.
- 🟡 Prompt-preset UI — data model exists; UI missing.
- ⛔ Custom-branded emails.

## C4. Pending / partially done

1. **Course import robustness** — larger docs, better module heuristic (AI-assisted TOC pre-pass), true resumability with saved outline.
2. **Template revert edge cases** — some legacy templates injected inline `<style>` blocks that `stripTemplateWrappers` doesn't remove.
3. **Background propagation** — per-slide override works; there is no UI to clear an override once set.
4. **Mobile polish** — Presenter zoom via pinch, drawing via touch, sidebar sheets consistent across all views.
5. **Realtime collaboration** — replace optimistic-only with Supabase Realtime channels for topics/media.
6. **Prompt preset UI** — CRUD screen, per-scope defaults, model choice per preset.
7. **RLS super-admin *write* scoping** — extend `can_write_tenant` to consult `super_admin_scopes`.
8. **Video thumbnails** — background job (edge fn or client-side canvas capture) to write a poster frame.
9. **Custom email templates** — brand invite / reset / magic-link emails.
10. **Presenter notes** view (side panel while presenting).

## C5. What could be better

- **Bundle size:** several UI libraries pulled in (framer-motion, recharts, embla-carousel, marked, jszip) — audit and code-split further; several are eager-loaded via shadcn components even where unused.
- **Type safety:** many `as any` casts around dynamic license/profile shapes (`(topic as any)?.background_url`). A regenerated types file + strict prop shapes would help.
- **Error copy consistency:** some flows use in-app toast, some use browser alerts (should be zero — see white-label rule), some throw. Standardize on `useToastContext`.
- **Accessibility:** shadcn defaults are decent, but focus rings on custom draggable grid, aria-live for toast queue, and reduced-motion respect for framer-motion animations need audit.
- **Keyboard navigation** across Editor and Library is partial (Presenter is best).
- **Perf:** `SharedDataContext` refetches all three domains on any identity change; could scope to what actually changed.
- **Data:** no `ON DELETE CASCADE` FKs on domain tables — app-side cascade is fragile. Add DB cascades for junction tables at minimum.
- **Search:** `searchUtils.ts` supports flexible/partial/exact modes, but no full-text index in Postgres. A tsvector column on topics/courses would enable fast server-side search.
- **Docs:** in-app manual (`AppManual`) is minimal.
- **Observability:** no external monitoring (Sentry / Logtail). `client_errors` is stored but not paged.

## C6. Suggested enhancements (prioritized)

Priority: **P0** (do next) · **P1** (next quarter) · **P2** (nice to have). Effort: **S/M/L**.

| # | Item | Priority | Effort | Dependencies |
|---|---|---|---|---|
| 1 | Extend `can_write_tenant` to consult `super_admin_scopes`; add tests. | P0 | S | Migration. |
| 2 | Custom-branded auth emails (invite, magic link, password reset). | P0 | S | Cloud email domain. |
| 3 | Prompt-preset UI (list, create, edit, apply). | P0 | M | UI + `ai_prompt_presets` (data ready). |
| 4 | Course import: AI-assisted TOC pre-pass + resumable per-module state. | P0 | M | Edge fn + client. |
| 5 | Presenter notes side-panel + touch pinch-zoom + touch drawing. | P1 | M | Presenter refactor. |
| 6 | Realtime for topics/media using Supabase Realtime channels. | P1 | L | Conflict-resolution strategy. |
| 7 | Video poster/thumbnail generation (client-side canvas or edge fn). | P1 | M | Storage write. |
| 8 | Full-text search via tsvector + trigram. | P1 | M | Migration + `useSearch` hook. |
| 9 | External monitoring (Sentry) mirroring `client_errors`. | P1 | S | Sentry account. |
| 10 | Consolidate toast systems to a single provider. | P1 | S | UI refactor. |
| 11 | Route-per-view (`/editor`, `/library`, etc.) for deep-linking + browser back. | P1 | M | Router refactor. |
| 12 | HIBP leaked-password check on. | P1 | S | Config toggle. |
| 13 | Squash old migrations into a `baseline.sql`. | P2 | S | Coordinate release cutover. |
| 14 | ~~Drop `user_licenses`, `login` fn~~ — done 2026-09-05. `LICENSE_*` secrets can go once `src/lib/license*.ts` is deleted. | P2 | S | — |
| 15 | i18n scaffolding (react-i18next). | P2 | L | Content freeze needed. |
| 16 | Service worker for offline Presenter (cache last-viewed course + media). | P2 | L | Storage-quota strategy. |
| 17 | Waveform scrubber in podcast (WebAudio). | P2 | M | Per-sentence audio caching. |
| 18 | Payments (Stripe) if inKD is ever sold externally. | P2 | L | Product decision. |
| 19 | ON DELETE CASCADE FKs on junction tables. | P2 | S | Migration + regression tests. |
| 20 | Reduce bundle via manual chunk config + dropping unused shadcn primitives. | P2 | S | Vite config. |

## C7. Handover checklist

- [ ] Rotate all secrets (`LOVABLE_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `LICENSE_*`, `PERPLEXITY_API_KEY`) after handover.
- [ ] Transfer ownership of the Lovable project and the custom domain (`skiff.in`) DNS records.
- [ ] Reassign bootstrap super-admin (`inkd@kdx.8shield.net`) — either transfer the mailbox or replace bootstrap logic in `handle_new_user()`.
- [ ] Audit `super_admin_scopes` for stale entries.
- [ ] Confirm connectors (`PERPLEXITY_API_KEY`, any custom AI keys) with the new owner.
- [ ] Re-enable Playwright E2E on a scheduled runner or CI once GitHub is transferred.
- [ ] Set up an external error monitor (Sentry etc.) mirroring `client_errors`.
- [ ] Back-up strategy: enable Cloud daily snapshots; document restore playbook.
- [ ] Publish a real `README.md` (currently the Lovable template).
- [ ] Load-test edge functions if traffic grows (particularly `generate-course`).

---

# Appendices

## Appendix I — Glossary

- **Tenant / workspace:** an isolated inKD environment (row `tenants.slug`).
- **Admin name:** synonym for tenant slug (`admin_name` column on domain tables).
- **License:** back-compat name for the identity object returned by `useLicense()`.
- **KB:** Knowledge Base — tenant-scoped resource collection queried by Ask KD.
- **Podcast mode:** topic playback with TTS + sentence-linked media.
- **Prezi-inspired:** cinematic, full-bleed backgrounds with blurred overlays.

## Appendix II — File path index (frequently referenced)

- `src/App.tsx` — provider tree + routes.
- `src/pages/Index.tsx` — view switcher, `lazyWithRetry`.
- `src/contexts/LicenseContext.tsx` — identity + roles + tenant.
- `src/contexts/SharedDataContext.tsx` — singleton domain data.
- `src/hooks/useAi.ts` — AI request funnel.
- `src/hooks/useAutoSync.ts` — debounced persistence.
- `src/components/PresenterView.tsx` — Presenter.
- `src/components/TopicEditor.tsx` — WYSIWYG topic editor.
- `src/components/course/ImportCourseDialog.tsx` — document import.
- `src/components/podcast/PodcastView.tsx` — Podcast player.
- `supabase/functions/_shared/auth.ts` — `requireUser`, `gateAiCredit`.
- `supabase/functions/_shared/ai-config.ts` — AI routing.
- `supabase/functions/generate-course/index.ts` — multi-pass generator.
- `supabase/functions/knowledge-query/index.ts` — Ask KD SSE.

## Appendix III — Simplified ERD

```text
                tenants ────────┐                     ai_prompt_presets
                    ▲           │                            │
                    │           │                            ▼
                 profiles       └── super_admin_scopes    (admin_name)
                    │
                    │  (auth.users)                     ai_usage
                    │                                    │
                    │                                    ▼
                 user_roles                          (user_id, month)
                    │
                    │
             ┌──────┴─────────────────────────────────────────────┐
             │                                                    │
           courses ─────────────┐                             media_folders ── media_folder_items
             │                  │                                                     │
             │                  ▼                                                     ▼
           topics ── topic_media ── media_items ── media_tags                     media_items
             │           │                              ▲                              ▲
             │           ▼                              │                              │
   topic_revisions   sentence_media_links               │                              │
             │                                          │                              │
             ▼                                          │                              │
         podcast_plays                                  │                              │
                                                        │                              │
                                        albums ── album_media                          │
                                                                                       │
                                            knowledge_resources ── course_kb_links ────┘
```

(Every domain node also carries `admin_name` = tenant slug; every arrow above respects RLS.)

## Appendix IV — Env var reference

Client (VITE_-prefixed, generated):
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`
- `VITE_SUPABASE_PROJECT_ID`

Server / edge functions (Supabase secrets):
- `LOVABLE_API_KEY`
- `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_PUBLISHABLE_KEY(S)`, `SUPABASE_SECRET_KEYS`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWKS`, `SUPABASE_DB_URL`
- `PERPLEXITY_API_KEY` (connector)
- Legacy: `LICENSE_SECRET_KEY`, `LICENSE_SIGNATURE_SALT`, `LICENSE_ISSUER_ID`

## Appendix V — Edge function API surface

All endpoints are `POST` unless noted; base URL `https://<project>.functions.supabase.co/`.

| Fn | Auth | Body | Response |
|---|---|---|---|
| `healthcheck` | none | none | `{ok: true}` |
| `login` | anon | `{username, password}` | `{license}` (legacy) or `{error}` |
| `manage-users` | Bearer JWT (super_admin) | `{action, ...payload}` where `action ∈ invite|create|update|delete` | `{ok: true, ...}` or `{error}` |
| `parse-document` | Bearer JWT (any authed) | `{filename, contentType, base64}` | `{text, outline?}` |
| `generate-course` | Bearer JWT (editor) | `{mode: 'outline'|'module', text, ...}` | `{course?, topics?}` (JSON) — subject to `gateAiCredit`. |
| `generate-topic-content` | Bearer JWT (editor) | `{topicId, prompt}` | `{content}` |
| `suggest-topic-images` | Bearer JWT (editor) | `{topicId, content}` | `{suggestions: [...]}` |
| `knowledge-query` | Bearer JWT (any authed) | `{question, courseId?}` | SSE stream: `sources` frame then token frames. |

Errors:
- `401` unauthenticated (`requireUser`).
- `402` monthly AI credit exhausted (`gateAiCredit`).
- `403` role-forbidden.
- `429` per-minute rate-limit (`gateAiCredit`).
- `4xx/5xx` other; JSON `{error: string}`.

---

*End of handover document.*
