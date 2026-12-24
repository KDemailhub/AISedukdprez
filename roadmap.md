# Write-integrity roadmap

## Done
- Tier-1 `mutate()` helper, honest write-status indicator, offline replay keeps denied entries.
- Core authoring hooks: courses, topics, presentation steps, free frames, topic frames/sub-frames,
  course canvas, sentence-link delete, media rename/delete, albums, folders.
- `useMedia` finished: tag add/remove, bulk add/remove, global rename/delete, topic-media
  link/unlink, duplicate-topic media, `reorderTopicMedia`, and the dedupe re-link block
  (no bare `catch {}` left; a duplicate is only retired once all its links have moved).
- Reporting defects found by the t.editor session and fixed:
  - TopicEditor had its OWN save chip, independent of `mutate()`. It rendered "Saved" for
    `idle` (nothing written yet) and Ctrl+S toasted "Saved" before any request. Now the chip is
    hidden until a real write happens, shows "Not saved" on `WriteRejectedError`, and the
    optimistic `lastSavedContentRef` is rolled back so the next attempt is not skipped.
  - Media rename closed the edit field on refusal, so the name appeared to "revert"; the field
    now stays open with the typed value.
  - Sidebar drag reorder called `reorderCourses`/`reorderTopics` unawaited, turning the
    deliberate rethrow into an unhandled promise rejection. Now awaited, caught, and toasted
    (including the partial-save message).

## Open (permission-aware UI)
- There is NO tenant-write-aware UI anywhere. Gating is role-only (`canEdit` = editor role),
  so a user who holds `editor` in tenant A sees fully enabled controls over tenant B content
  that every `can_write_*` policy will refuse. Decide: expose `can_write_tenant` to the client
  and disable controls, or keep loud failures only.

## Next
1. DataTransferManager bulk-import options plan (own turn, plan first — rollback vs
   stop-at-first-failure vs continue-and-report).
2. One batch: admin panels + SettingsSheet + `useTopicRevisions` + `useCourseTemplates` + watermark.
3. Raw create paths (Mode A — denied INSERT returns 42501, already loud), lower priority.
4. Turn 7 (RLS policy work).

## Open questions (decided, not built)
- **Regular podcast content images** — Regular stays script-only; content images remain a Canvas
  behaviour. Revisit only on request.
- **Animated GIF backgrounds in drawing exports** — a GIF background is captured as a single frozen
  frame. Scoped (decode per-frame via `ImageDecoder`/JS parser, merge with the stroke timeline,
  ~2-3x export time and 2-4x file size, cap at 12 fps / 60 frames, off by default). Not built.

## Verified production blockers (added 2026-09-04, all confirmed by query or read)
- **Storage integrity (turn 6 diagnosis, 2026-09-04)**: 284 live `media_items`, 83 objects in bucket
  `media`, **209** rows with no object (0 soft-deleted). Re-derived, not transcribed. Query:
  `select count(*) from media_items m where not exists (select 1 from storage.objects o
   where o.bucket_id='media' and o.name=m.storage_path);`
  A URL-decoded predicate returns the same 209; the 211 figure comes from a `public_url`-derived
  predicate and is not reproducible against `storage_path` — treat 209 as authoritative.
  **Cause confirmed**: all 209 store `public_url` on host `iggqwphaodssrsrjdmep` (a *different*
  backend project) with paths `inkd/a1d6fae4-.../...`; all 75 working rows are on this project
  (`hbpsprsemmjpflgnshym`) under `kdx/0cd78939-.../...`. Rows were migrated between projects, the
  objects were not. Not a failed-upload problem. Reach: 42 topic attachments, 152 album entries,
  4 sentence links. Orphaned objects = **8** (5 `canvas-bg/*`, 2 test images, 1 generated video
  poster), not 10.
  Decision pending: (C) copy the objects from the old project if still reachable, then (B) ship the
  broken-but-retained `file_missing` flag + in-place re-upload. NEVER delete from the `media` bucket.
- **Old-project media (turn 6, branch confirmed 2026-09-04)**: old project `iggqwphaodssrsrjdmep` is LIVE
  and its bucket public — all 209 files return HTTP 200 (probed all 209; 65.9 MiB total). This is a
  migration job, not a recovery job. Same-project broken rows = **0** (the "2" was a percent-encoding
  artefact of the `public_url` predicate). Orphaned objects = 8. Plan in `.lovable/plan.md`, awaiting approval.
- **Email infrastructure** — `info.edu.inkd.snaponbraces.com` verified, auth emails enabled, template
  system + send helper already scaffolded. DONE 2026-09-04, no work required.
- ~~**Legacy media migration**~~ — DONE 2026-09-04: all 209 legacy rows copied into this project's
  `media` bucket and rewritten; live check now reports 285 live items, 0 rows without an object,
  0 rows on the old host. Backup `media_items_url_backup_20260904` retained.
- ~~**Library Health panel**~~ — DONE: read-only panel in the Admin Dashboard backed by the
  super-admin-only `library-health` edge function (missing files, orphaned objects, unreferenced
  items, attached-to-topic count). No delete action anywhere. `file_missing` badge shows in the
  media grid and list.
- **Library Health panel (original scope)** — scoped in `.lovable/plan/turn-6-broken-media-*.md` (missing files,
  orphaned objects, unreferenced items, attached items; service-role edge function for object
  listing; no delete action anywhere in the panel). Not built.
- **IPR — Monologue v4 (SlideWise)**: 23 sentence links / 23 distinct media, **0 broken**. Safe to present.

- ~~**`presentation_steps` has no UNIQUE constraint**~~ — DONE 2026-09-04 (turn 4): backup table
  `presentation_steps_backup_20260904` (530 rows, RLS on, no policies), deduped and dangling-cleaned
  to 23 rows / 23 distinct keys / 0 dangling / contiguous `step_index`, UNIQUE
  `(course_id, kind, ref_id)`, polymorphic `ref_id` validated by a BEFORE INSERT/UPDATE trigger,
  frame deletes cascade to steps via AFTER DELETE triggers on the three frame tables, and the client
  seed race is closed (fetch-completed gate + module-level lock + idempotent upsert).

- **`manage-users` `syncRoles` strips privileges on partial updates**; the `admin` enum value is
  assignable but appears in zero RLS policies, so granting it grants nothing.
- **Storage bucket privacy**: RESOLVED — bucket `media` is private, signed links only.
- ~~**Regenerate `docs/HANDOVER.md`**~~ — DONE 2026-09-13: refreshed with 3D model media, author-prepared podcast translations, mobile narration fixes, and the September monitoring fixes (see C0a).
- **Housekeeping**: MCP `list_courses` topic count; stray `supabase/functions/config.toml`;
  pin the `healthcheck` function; `topics.status='scheduled'` is unused (0 rows) — implement or drop;
  `user_licenses` is 0 rows and legacy — drop after confirming no reads.
- **Test accounts removed** — `t.editor` / `t.media` deleted 2026-09-13.

## Podcast sentence links (this turn)
- Splitter frozen: `src/lib/podcast/sentences.ts` output is byte-identical to the old `useTTS`
  splitter (proved over all 13 linked topics, 0 diffs). Entity/`&nbsp;` handling is NOT applied —
  it would re-index links; bring it back as a separate, measured, per-topic editorial proposal.
- 9 of 39 live links are drifted (Introduction 5/6, Long-span problem 1, IPR 35a84092 8/12/13/14/15/16).

## Backlog (explicitly deferred, do not lose)
- Single-transaction reorder RPC (`SECURITY INVOKER`) so a partial reorder cannot half-commit.
  Deferred until AFTER turn 7 — writing RPCs against policies we are about to change is wasted work.
- `app_events` is 0 rows: `track()` is only called from `useAi.ts`; editor/media/presenter events
  are declared but never fired. Fix AFTER turn 7.


## Drawing / capture (turn 7)
- [x] Single authoritative capture-surface resolver shared by the overlay and the exporter; no `document.body` fallback.
- [x] Surface × content-type regression suite (`src/test/drawing-surfaces.test.tsx`) — must run in every future test pass; it is the only automatic guard against the cursor-offset / black-preview / ink-only defect class.
- [ ] "Save to library" for a drawing (`uploadMediaBlob` in `useMedia.ts`) is still a raw insert, not the tier-1 `mutate()` path. It throws and shows an error toast, so it does not vanish silently, but it does not register in write-status / "Not saved". Migrate in a future turn.
- [ ] Animated-GIF backgrounds still capture as a single still frame (scoped, not fixed).

## Presenter overlays / dark-screen (turn 8)
- [ ] Identify the exact near-black layer seen in the recording (uniform, below the app bar, toggles on/off) — evidence-first, no capture/export changes.
- [ ] Always-visible on-state indicator for spotlight / blackout / whiteout, readable on black AND white, above every overlay layer, `data-capture-ignore`.
- [ ] Active/pressed state + key hint on laser / spotlight / blackout / whiteout toolbar buttons.
- [ ] Escape clears an active overlay first, then behaves exactly as today when no overlay is active (negative-case tests in all four surfaces).
- [ ] Offline viewer (`public/canvas-viewer-template.html`): contract test asserting same toggles, same indicator, same Escape ordering.
- [ ] Re-prove A1 · The line in the plan drawing save (PNG + still GIF + replay GIF) after the UI change.

## Permission mirror (turn 3b → turn 7)
- [ ] `canWriteTenant` in `LicenseContext` is a CLIENT MIRROR of `can_write_tenant` / `has_role`.
      **When turn 7 rewrites `has_role` or the write policies, this mirror must change in the SAME turn.**
      `src/test/permission-parity.test.ts` runs a (user × tenant × role) matrix through both the
      TypeScript mirror and the live database functions and fails on any disagreement.
- [ ] Allow-lists (`profiles.allowed_course_ids` / `allowed_topic_ids`) are live-sourced from
      `profiles` via `manage-users` (NOT the dead `user_licenses` table), but 0/5 accounts use them.
      Editor currently bypasses them in `canAccessCourse`/`canAccessTopic` — fix is real, not a no-op.
- [ ] Turn 3b conditions: explicit coverage for EVERY creation flow (course, topic, frame, media
      upload/bulk/drag-drop, album, folder, tag, KB add, annotation save) staying enabled for
      super-admin and for t.editor on their own tenant; parity test must be READ-ONLY against prod
      (no fixture rows in user_tenants); offline/stale-cache mirror fails PERMISSIVE.

## Permission-aware UI (turn 3b) — done
- Courses/topics: per-course edit gating + "Read-only" chip (shared tenants).
- Media: per-item edit gating; annotate stays enabled (saves a new item in your own tenant).
- Albums: per-album edit/delete gating, duplicate stays enabled, read-only note on the card.
- `src/test/permission-parity.test.ts`: 44 read-only matrix + creation-coverage checks; fixtures verified against live rows.


## Turn 7 — tenant-scoped roles (done 2026-09-05)
- Bootstrap account `inkd@kdx.8shield.net` restored to six roles (super_admin + editor/media/uploader/presenter/podcast on kdx).
- New `has_role_in(uid, role, slug)` + bundles `can_author_in` / `can_media_in`. `has_role` UNCHANGED — the
  super-admin fallback is deliberately kept as the lockout escape hatch.
- Role conjuncts added to the nine write policies: topic_frames, presentation_steps, free_frames,
  course_canvases, topic_media, media_folders, media_tags, sentence_media_links, album_media.
  Read policies untouched; cross-tenant sharing stays read-only.
- Four dormant `can_write_*` helpers carry a COMMENT recording intentional dormancy.
- Anonymous EXECUTE revoked on the 14 helpers + the 3 new ones (linter anon findings: 14 -> 0).
- Client mirror `src/lib/permissions.ts` gained `hasRoleIn` + `rolesByTenant`/`globalRoles`;
  LicenseContext populates them (and caches them offline). Parity test unchanged and passing (48 tests).
- Tenants panel: "Content mapping" -> "Share (read-only)".

## Turn 8 — deferred-by-design items, now built
- Atomic reorder: `public.reorder_sequence(_table,_ids,_scope_id)` (not SECURITY DEFINER — caller's row rules apply) + `reorderAtomic`/`commitReorder` in `src/lib/db/write.ts`. All 5 reorder paths (topic_frames, topic_subframes, presentation_steps, topic_media, album_media) now all-or-nothing, with row-by-row fallback if the function is absent. Tests: `src/test/reorder-atomic.test.ts`.
- Activity events: `src/lib/telemetry.ts` (`trackEvent`, `startTimedEvent`, 1.5s dedupe). Wired: view_change, presenter_start/end (+seconds), podcast_start, media_upload, media_delete, media_annotate/drawing_save, topic_save. Tier 2 throughout — no `.select()`, never affects sync.
- Animated GIF backgrounds: `captureBackgroundSequence()` + `backgrounds[]` in `buildDrawingBlob`; dialog checkbox "Let the slide move in the replay", off by default, replay GIF only.
- "Save drawing to library" now goes through `mutate()` so a refused save shows in the "Not saved" chip.

Open: storage stays public (see turn-8 note on signed links — hybrid recommended if sensitive material is ever hosted).

## Housekeeping — 2026-09-05 (done)
- Storage: `media` bucket is PRIVATE (2026-09-13). Every address is an 8-hour signed link minted by `src/lib/mediaUrl.ts`; never store a signed link (use `canonicalMediaUrl` before writing a background address).
- `docs/HANDOVER.md` refreshed: correct URLs, dead references removed, new "C0. Refresh log" section.
- `user_licenses` table dropped (0 rows, no access, no code path).
- `topics.status = 'scheduled'` removed from manual + MCP tool schemas; DB check constraint now allows only `draft` / `published`.
- Animated-GIF backgrounds: "let the slide move" replay option verified end-to-end (off by default). True per-frame decoding of source GIF/WebP assets remains unbuilt, enhancement-only.

## Turn 9 (2026-09-06)
- [x] Fix empty-first-ZIP downloads: shared byte reader `src/lib/mediaBytes.ts` + `src/lib/mediaZip.ts`; library/album/single-file downloads and drawing export all read through storage, empty reads fail loudly, skipped-file counts reported.
- [x] Storage privacy decided: bucket is private, signed links everywhere (2026-09-13).

## Turn 11 (2026-09-07) — post-revert drift cleanup
- [ ] Delete 5 orphaned `free_frames` rows (all labelled "Chapter", 06:42–06:43 UTC, 3 at identical coords) — created by the reverted canvas editor's duplicate-create bug; no `presentation_steps` reference them.
- [x] `free_frames.depth` / `free_frames.metadata` — KEEP. Nullable/defaulted, zero rows depend on them, no read path breaks, and the canvas work will use them again.
- [x] Policy audit after revert: public = 94, storage.objects = 4 (98 total). Every table has read + write coverage; only the two `*_backup_2026*` snapshot tables have none (deliberate). No table is unprotected.
- [ ] **Rule: every reverted turn requires a schema-and-data drift check** (columns added/dropped, orphan rows, policy count, constraint changes) before new work starts. Reverts restore code only — never migrations, never data. Second occurrence.
- [ ] **Canvas editor rebuild pre-work**: before rebuilding, root-cause the duplicate-row creation — one user action produced 3 identical `free_frames` rows one second apart. Same shape as the old presentation_steps seed race (effect re-running on a rebuilt dependency array). Fix with a one-shot ref/idempotency key BEFORE any new canvas feature.

## Turn 12 — 3D model media (approved plan, `.lovable/plan/` archive)
- Poster generation reclassified **tier 2**: silent, no `.select()`, skipped entirely when `canManageMediaContent` is false. Read-only viewers never see "Not saved".
- Sequencing: canvas editor reverted, so 3D starts right after this cleanup. No other plan change.
- **Done**: `type` CHECK migrated; `modelSniff.ts` (magic bytes, 40 MB per-type guard, OBJ refused); `ModelViewer.tsx` (lazy three.js, orbit, camera lock while drawing, tap-to-load); WebGL read-back branch in `exportDrawing.ts`; Media Library viewer + Presenter (regular and cinematic) enlarged flow; grid/list 3D badge and poster; poster write tier 2; podcast exclusion; offline export = poster + caption (Option B); MCP `list_media` type enum; surface-matrix row + parity case.
- **Open**: no library type-filter control exists yet, so models cannot be filtered as a group — add one if wanted.

## Monitoring fixes (2026-09-13)
- [x] 3D models in the cinematic presenter: `fileName` + `posterUrl` passed through; byte-sniff fallback when a name carries no extension.
- [x] Lapsed sessions: `src/lib/authRecovery.ts` renews once (max one attempt / 10s), retries the read, otherwise signs out to a real sign-in prompt. Wired into `useCourses`, `useMedia`, `useAlbums`.
- [x] Knowledge base inserts: `admin_name` left to the database trigger; refusals now report a real permission message.
- [x] Flickering images: `ResilientMediaImage` and `StageFrame` hold the retry address in state, retry once.
- [x] Multi-workspace members: `tenants_select` widened to any workspace the user belongs to.
- [x] Test accounts `t.editor` / `t.media` deleted (2026-09-13); they owned no content.
- [x] Bucket `media` is now PRIVATE (2026-09-13). All addresses resolve through `src/lib/mediaUrl.ts` / `useSignedMediaUrl` as 8-hour signed links; stored `public_url` / `background_url` values are kept only as a record of the path. storage.objects SELECT widened to any workspace you belong to plus anything `can_see_media` allows.
- [x] `supabase/functions/translate-script` deleted (2026-09-13); translation is browser-only, no paid fallback.

## Turn 13 — podcast mode integrity + languages (2026-09-14)
- [x] Single `resolveMode(topic, preferred)` source of truth; `canvasPresenterOpen` derived from mode, never stored.
- [x] Every topic change (click, next/prev, auto-advance, blank-skip, resume, sentence jump, language switch) re-derives mode.
- [x] Narration gated on Regular eligibility — leftover script on a canvas-only topic must never be read in Regular.
- [x] Mode affordances honest: single-mode topics show a label, not a toggle; no "Exit canvas" into an unsupported Regular.
- [x] Regular now renders authored `topic.content` (stage HTML, embedded signed images, text template) — user-approved change to the old script-only rule.
- [x] Languages: consume `useTopicTranslations().loading`; list prepared-but-unapproved languages with the reason; course-level "Mark all ready".
- [x] en-GB vs en-US voice selection matches the full tag with base fallback.
- [x] Tests: resolveMode matrix (12) + accent voice matching (6); full suite 196 passing.

## Turn — podcast rotation + audio options (done)
- [x] Control bar ignores taps while hidden/sliding; reveals and re-measures on rotation
- [x] "Audio track" → "Audio options" (voice style + accent, system-default hint)
- [x] "Preparing topic…" indicator with controls temporarily inactive (6s safety timeout)

## Current — slide authoring streamline
- [x] New topics default to an empty 16:9 free-placement slide; existing content stays unchanged.
- [x] Quick layouts preserve all existing text and images.
- [x] Grid and slide/item alignment guides, with free movement available.
- [x] Regression tests and running-app check.

## Current — predictable widescreen authoring
- [x] Give free-placement slides the available editor width; retain flowing-document sizing.
- [x] Image-only quick layouts use full-height side-by-side spaces, preserving pictures.
- [x] Make regular presentation entry clear; preserve explicit Cinematic entry.
- [x] Check layout rules, desktop/phone-landscape display, and build.

## Current — right-side live preview
- [x] Keep preview beside both free-placement and flowing-text editing at laptop/desktop widths.
- [x] Add hide/show preview for full-width editing; smaller screens use the preview sheet.
- [x] Verify the signed-in editor at 1280px and 1102px, hide/show, tablet and phone previews; build OK.

## Current — tablet usability and precise search
- [x] Keep navigation, settings and sign out accessible on tablets.
- [x] Give Library three slide-out panels; adapt Editor, Gallery, Presenter and Podcast topic navigation without changing playback or stored slides.
- [x] Correct shared search modes and defaults, with regression tests.
- [x] Check tablet portrait/landscape, drawers, sign out, tests and build.

Verified with a temporary test account: Library drawers at 768/820/1180/1280px; Editor, Presenter, Podcast, Gallery, Users and Admin navigation in tablet portrait and landscape; settings and actual sign out. 234 tests passed; build OK. Physical tablet hardware and existing-content playback were not exercised.

## Current — confident presentation and media management
- [ ] Direct Regular/Cinematic course launch and collapsible Cinematic app navigation.
- [ ] Reliable embedded-image enlargement without changing Podcast playback.
- [ ] Shared laser/spotlight/blackout/whiteout, touch exit and M magnifier, excluded from drawing capture.
- [ ] Dockable Library panels on tablets/laptops with phone tap actions preserved.
- [ ] Regression suite, browser checks and clean build.
