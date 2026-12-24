# Turn 6 — Broken media: diagnosis, options, Library Health scope

No data changes in this turn. Nothing will ever be deleted from the `media` bucket.

## 1. What actually happened — confirmed, with evidence

Your working theory (July-era local-folder ingestion recorded rows without completing the upload) is **refuted**. The real cause is a **backend/project migration where the database rows came across but the files did not**.

Evidence, from live queries:

- Every one of the 209 broken rows stores a `public_url` pointing at host `iggqwphaodssrsrjdmep` — a **different backend project** from the current one, `hbpsprsemmjpflgnshym`.
- The split is perfectly clean, with no overlap at all:

| State | URL host | Rows | Created |
|---|---|---|---|
| missing | `iggqwphaodssrsrjdmep` (old project) | 209 | 2 Jul 20:07 → 3 Jul 13:21 |
| present | `hbpsprsemmjpflgnshym` (this project) | 75 | 9 Jul → 28 Aug |

- Path shape differs too: broken rows are `inkd/a1d6fae4-…/<file>`; surviving rows are `kdx/0cd78939-…/<file>` — old tenant slug (`inkd`) and old owner id.
- All 209 were written in a **17-hour window** (2–3 July) by a **single user id**, with `file_size` populated on every row and `checksum` null on all of them — the signature of a bulk row copy, not 209 interactive uploads that each happened to fail.
- Zero of the 209 basenames exist anywhere in this bucket under any prefix, so the files were never renamed or re-parented here — they were simply never transferred.

A failed-upload theory would predict scattered failures over time, some null/zero sizes, and at least some surviving siblings from the same window. Neither holds: 0 of 209 present, and the 11 objects that do survive from July are all from 9 July onward, i.e. after the switch.

Reconciling the counts:
- **209**, not 211, by exact `storage_path` match against `storage.objects` in bucket `media`; a decoded-path predicate gives the same 209. Total live rows 284, objects 83.
- **0** of the broken rows are soft-deleted, so they all render as dead tiles.
- **8** orphaned storage objects, not 10 — measured against *all* `media_items` rows. They are 5 `canvas-bg/*` backgrounds, `test_001.jpeg`, `test_002.png`, and `IPR_application_.mp4.poster.jpg` (a generated video poster). All 8 are legitimately referenced from elsewhere or are byproducts — none are stray user uploads.

Reach of the 209: 42 topic attachments, 152 album entries, 4 sentence links.

## 2. Options for the 209

**A. Mark them deleted (soft delete).** They disappear from Library, topics, albums and exports. Reversible — soft delete only flips a flag, so a later re-upload can revive the same row and every topic/album/sentence link it carries stays intact because those junction rows are untouched. Downside: the 42 topic slots and 152 album slots silently lose their content with no trace of what was supposed to be there, which makes re-uploading against the right slot much harder later.

**B. Flag as broken-but-retained (recommended).** Add a `file_missing` marker plus the date it was detected. Rows stay live and keep every link, but the UI renders a labelled "file missing" placeholder with the original filename instead of a dead tile, and a per-item "Re-upload file" action that replaces the object in place at the same `storage_path`. Fully reversible in both directions, and the 42 topics and 152 album entries keep their ordering and captions so a re-upload restores them exactly. Exports skip missing files and list them in a manifest rather than embedding blanks.

**C. Better than either, and compatible with B — try to recover first.** If you still have access to the old project `iggqwphaodssrsrjdmep`, the 209 objects likely still exist there under `inkd/a1d6fae4-…`. A one-off copy job could stream them into this bucket at the current `kdx/<user>/…` paths and repoint `storage_path`/`public_url`, and everything would just start working with no editorial loss. This costs nothing to check and should be checked before choosing A or B. If the old project is gone, fall back to B.

**Recommendation:** confirm whether the old project is reachable (option C). Regardless of the answer, ship option B, because the broken state needs to be visible and re-uploadable from inside the app either way. Option A stays available afterwards for anything you decide is not worth recovering.

## 3. Library Health panel — scope only

Location: Library module, a "Health" tab next to the existing sections, super-admin and editor visible, tenant-scoped.

Four cards, each with a count and a drill-down list:
1. **Missing files** — live rows with no object at `storage_path`. Row actions: re-upload in place, soft delete, copy path. Shows where each is used (topics / albums / sentence links).
2. **Orphaned storage objects** — objects with no row. Read-only listing with size and date. Action is limited to "create a media item for this object" — **no delete action exists in this panel, by design**.
3. **Unreferenced items** — live rows with a real file but zero topic, album, folder or sentence references. Actions: attach, or archive.
4. **Attached items** — rows in use, grouped by topic and album, so a missing file can be traced to the slides it will break.

Data: one server-side count query per card plus a paged detail query; object listing comes from a small edge function using the service role, since `storage.objects` is not readable from the client. Counts cached for the session with a manual refresh, so opening the tab is one round trip, not four per render.

Also in scope: a re-derive button that recomputes the numbers with the same predicate recorded in `roadmap.md`, so the figures in the panel and the roadmap can never drift apart again.

## 4. Your IPR question — answered

**IPR — Monologue v4 (SlideWise): 23 sentence links, 23 distinct media items, 0 broken.** Every one resolves to a real object in this bucket. That course is safe to present.
