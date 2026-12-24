# Turn 4 — presentation_steps: dedupe, integrity, seed race

Nothing destructive runs until you approve. All numbers below are re-derived from the live database in this turn, not transcribed.

## Measured state (live, this turn)

| Fact | Value |
|---|---|
| Total rows | 530 |
| Distinct `ref_id` | 45 |
| Duplicate groups (`course_id, kind, ref_id`) | 23 |
| 2x4 Interceptive Orthodontics | 520 rows / 40 refs / 20 distinct `step_index` / 20 dangling |
| IPR | 10 rows / 5 refs / 3 distinct `step_index` / 2 dangling |
| Dangling `topic` refs (no `topic_frames` row) | 22 |
| Dangling `subframe` / `free` refs | 0 / 0 |
| Duplicate groups disagreeing on `hidden`, `hold_ms`, `enter_transition`, `label`, `admin_name` | **0** |
| Duplicate groups disagreeing on `step_index` | **1** |

So duplicates are pure repeats of the same seed: no payload column disagrees anywhere. Exactly one group has rows sitting at different `step_index` values — that group is reported to you individually before the delete, and its survivor is the row with the **lowest `step_index`** (earliest authored position), not the newest row.

## 1. Backup before anything

```sql
CREATE TABLE public.presentation_steps_backup_20260904 AS
SELECT * FROM public.presentation_steps;
```
Plain table, no RLS, no grants — unreachable from the client, readable only by admin tooling. Restore is:

```sql
DELETE FROM public.presentation_steps;
INSERT INTO public.presentation_steps SELECT * FROM public.presentation_steps_backup_20260904;
```
The backup is dropped only when you say so, in a later turn.

## 2. Dedupe

Survivor rule: per `(course_id, kind, ref_id)` keep one row, ordered by `step_index ASC, created_at ASC, id ASC`. Lowest step index wins, oldest row breaks ties. Safe because no payload column disagrees.

```sql
WITH ranked AS (
  SELECT id, row_number() OVER (
    PARTITION BY course_id, kind, ref_id
    ORDER BY step_index ASC, created_at ASC, id ASC) rn
  FROM public.presentation_steps)
DELETE FROM public.presentation_steps p USING ranked r
WHERE p.id = r.id AND r.rn > 1;
```
Expected affected rows: **530 - 45 = 485** (leaving 45, one per distinct `(course, kind, ref)`). The exact count is printed and shown to you before the constraint is added; if it is not 485 the migration stops there.

Then `step_index` is recompacted per course to `0..n-1` in surviving order, so no gaps remain from the removed rows.

## 3. The 22 dangling steps — separate decision

These point at `topic_frames` rows that no longer exist (20 in 2x4, 2 in IPR). They can never render; Presenter skips them and CinematicPresenter shows a blank beat. They are not duplicates and are handled in their own statement, after the dedupe, so the counts stay attributable:

```sql
DELETE FROM public.presentation_steps s
WHERE s.kind = 'topic'
  AND NOT EXISTS (SELECT 1 FROM public.topic_frames f WHERE f.id = s.ref_id);
```
If you prefer to keep them, say so and I will instead set `hidden = true` and leave them in place.

## 4. Constraint and ref integrity

```sql
ALTER TABLE public.presentation_steps
  ADD CONSTRAINT presentation_steps_course_kind_ref_key UNIQUE (course_id, kind, ref_id);
```

`ref_id` is polymorphic — it points at `topic_frames`, `topic_subframes` or `free_frames` depending on `kind`, so a foreign key is impossible. Instead:

- A `BEFORE INSERT OR UPDATE` trigger validates that the referenced row exists in the table implied by `kind`, and that it belongs to the same `course_id`. Invalid rows are refused at write time.
- Deletion of a frame already goes through `deleteStepsByRef`, but that is client-side only. An `AFTER DELETE` trigger on each of the three frame tables removes matching steps server-side, so dangling rows cannot reappear if a delete happens outside the app.

## 5. The seed race — client fix, same shipment

`seedFromTopicFrames` guards on `steps.length > 0`, which is `0` while `fetchAll` is still in flight, so a remount or a second Presenter open inserts a whole second copy. That is how 2x4 reached 520 rows for 40 refs. Fix in `src/hooks/usePresentationSteps.ts`:

- Track load state properly: seeding refuses to run unless `fetchAll` has completed at least once for the current `courseId` (`loadedForCourseRef`), not merely "the array is empty".
- A module-level in-flight set keyed by `courseId` makes concurrent seeds from two mounted components a no-op for the second caller.
- The insert becomes an idempotent upsert on the new unique key (`onConflict: 'course_id,kind,ref_id', ignoreDuplicates: true`), so even a lost race writes nothing extra.
- `CanvasEditor`'s seeding effect gets the same gate so it cannot fire before the fetch resolves.

Constraint and guard ship in the same turn: the migration lands first, then the hook change in the same delivery. Neither is delivered alone.

## 6. Blast radius — checked

- `usePresentationSteps` — add/update/delete/reorder already go through tier-1 `mutate()`; the upsert path is the only new write.
- `CanvasEditor` — seeding call site, updated.
- `CinematicPresenter` / Presenter / Podcast Canvas — read-only consumers of `steps`; fewer rows, same order, no code change needed beyond the recompacted `step_index`.
- `src/lib/canvasExport.ts` — reads `presentation_steps` for the offline bundle; deduped rows make exports smaller and correct. No change.
- **Offline outbox** — checked: `OfflineEntity` in `src/lib/offline/db.ts` is `course | topic | course_canvas | topic_frame | topic_media | sentence_media_link`. `presentation_steps` is **not** a queueable entity, so no queued step writes can exist and replay cannot resurrect duplicates.

## 7. Verification

Post-migration: row count, distinct-ref count, zero duplicate groups, zero dangling, `step_index` contiguous per course; a second Presenter open on the IPR — Monologue v4 course adds zero rows; typecheck plus the test suite.

## Answers to your two decisions

**Regular podcast images** — agreed, Regular stays script-only. Recorded in `roadmap.md` as an open question, not built.

**GIF still-frame gap — scope estimate only (no work this turn).** Today `exportDrawing` paints one `drawImage` of the background element, which for an animated GIF is whatever frame the browser happens to be showing. To animate it you must decode the GIF yourself (`ImageDecoder` where available, otherwise a JS GIF parser, ~15-20 KB) to get per-frame bitmaps and delays, then drive the export from the GIF's own timeline instead of the stroke timeline, merging the two frame sequences (background frame count x stroke frames, deduped to a common step). Work: roughly one focused turn — decoder plumbing, a merged timeline, and a frame cap. Cost: export time scales with total output frames, so a 30-frame GIF over a 3-second replay goes from ~45 encoded frames to ~90-120, i.e. **2-3x slower export** and **2-4x file size** (a 1.2 MB replay becomes 3-5 MB) unless capped. Mitigation I would build with it: cap background frames (e.g. 12 fps, max 60 frames) and offer "animate background" as a checkbox that is off by default.

**Capture-target test** — included this turn: a unit test pinning that the exporter resolves `[data-drawing-capture-target="active"]` and falls back to `[data-drawing-stage]` only when no active marker exists, which is the single failure mode that produces a backdrop-only capture.

**Storage-object count** — re-derived here, not transcribed: 284 `media_items`, 83 objects in bucket `media`, **209** rows whose `storage_path` has no exact `storage.objects.name` match (0 of them soft-deleted). Your 211 likely uses a slightly different predicate (URL-decoded or `public_url`-derived paths). `roadmap.md` will carry the number with the query that produced it, so it can be re-derived rather than trusted.
