# Turn 6 — broken media. Branch confirmed: **2a, migration, not recovery.**

No data changes, no bucket changes, no RLS, no `presentation_steps`, no write-integrity changes in this plan.

## Step 1 — reachability, settled

The old project is **live and its bucket is public**. Every one of the 209 files is being served today.

| Probe | Result |
|---|---|
| Your named file (`OPG_roots_developing_Nolla_stage.png`) | `200`, `image/png`, 579,238 bytes |
| 12-file spread across 2 Jul → 3 Jul, mixed types (`.jpg .png .avif .webp .mp4`) | all `200`, correct content types, non-trivial sizes |
| **All 209** (HEAD, 12-way parallel) | **209 × `200`. Zero failures.** |
| Total payload | **69,054,724 bytes ≈ 65.9 MiB** |

Nothing is lost. This is a copy job.

### Two corrections to your figures, both in your favour

- **Same-project failures: 0, not 2.** 285 live rows now (one added since your count): 209 on the old host, 76 on this one. All 76 resolve against `storage.objects` by exact `storage_path`. The "2" comes from a `public_url`-derived predicate with percent-encoding, the same artefact behind 211-vs-209. Nothing to fold in.
- **Orphaned objects: 8, not 10** — measured against *all* rows: 5 `canvas-bg/*`, `test_001.jpeg`, `test_002.png`, `IPR_application_.mp4.poster.jpg` (a generated video poster). All accounted for; none are stray uploads. No delete action will ever exist for them.

Also confirmed again: **IPR — Monologue v4 (SlideWise), 23 links, 0 affected.**

### Collisions

Checked, not assumed: 209 distinct basenames, and **0** of them collide with any basename already in this bucket. Target paths are new. The copier still treats a collision as a hard stop rather than an overwrite (see below).

## Step 2a — the migration plan

**Shape.** One edge function, service role, invoked in batches. For each row: read the old public URL → write into this bucket at `kdx/<owner_uid>/<basename>` with `upsert:false` → **HEAD the new object and compare byte length to the source** → only then rewrite that row's `storage_path` and `public_url`. Copy verified first, row rewritten second, per row, never batched the other way.

**Owner path.** `<user_id>` is taken from each row's existing owner so storage RLS and the `<tenant>/<user>/<file>` convention hold. Tenant segment becomes `kdx` (current slug), replacing `inkd`.

**Duration.** 66 MiB / 209 files, 6 concurrent, is roughly **3–6 minutes** in total, run as ~5 batches of 40 so no single invocation approaches the function timeout.

**Resumability.** Fully resumable, and idempotent by construction: the work list is *derived* every run — "live rows whose `storage_path` has no object in `media`". A row already copied and rewritten no longer matches, so a re-run after a crash, a timeout, or a closed tab picks up exactly the remainder. No cursor, no state table, nothing to reset.

**Verification before rewrite.** A copy counts as landed only if the new object exists **and** its size equals the source `content-length`. Anything else: the row is left completely untouched, logged as failed, and retried on the next run. A partially written object is deleted **from the destination path only** — it is a file this job created seconds earlier, never a pre-existing object.

**Collision.** `upsert:false`. If a target path is somehow occupied, the copy is refused, the row is not rewritten, and it is reported. Nothing existing is ever overwritten.

**Restore path.** Before the first rewrite: `create table media_items_url_backup_20260904 as select id, storage_path, public_url, now() as captured_at from media_items;` (285 rows, RLS enabled, no policies, service-role only). Restore is a single `update … from` that puts both columns back. Nothing is deleted at any point, so restore is always available.

**Exact SQL, with counts shown before execution.** The rewrite is per-row and parameterised:

```sql
-- run per verified row; expected affected rows: 1
update public.media_items
   set storage_path = $1,          -- kdx/<uid>/<basename>
       public_url   = $2,          -- this project's public URL
       updated_at   = now()
 where id = $3
   and storage_path = $4;          -- guard: refuse if it changed under us
```

Expected total: **209** rows updated across the run, 0 inserted, **0 deleted**. I will report the running count and re-verify with the same missing-object predicate at the end, which should read **0**.

## Step 2b — not applicable

The files exist. Kept only for the record: had they been gone, the options would have been flag-and-retain versus flag-and-archive, and never delete.

## Step 3 — `file_missing`, designed either way

**Derived, not asserted.** `is_deleted` is not touched and is not involved — a missing file is not a deleted asset.

- A single boolean `file_missing` plus `file_missing_checked_at` on `media_items`, written *only* by the verification pass that actually probes storage. It is a cache of a check, never a hand-set state.
- The same pass **clears** the flag when a file reappears, so a successful migration or a re-upload silently heals the record.
- Library renders a flagged item as a **labelled placeholder card** carrying the original filename, type and date, plus "Re-upload file" — not a dead tile, and not hidden.
- Topics, albums and sentence links render the same placeholder in the slot, so a presentation shows *what is missing where* instead of a blank.
- Exports skip missing files and list them in a manifest.
- Every link row stays untouched in all cases, so a later re-upload restores ordering and captions exactly.

After the migration this flag should be true for 0 rows — it stays because it is the honest permanent detector, not a one-off cleanup.

## Step 4 — Library Health panel (scope only, not built)

Library → **Health** tab, super-admin and editor, tenant-scoped. Four cards, each a count plus a drill-down:

1. **Missing files** — rows with no object. Actions: re-upload in place, copy path, show where used.
2. **Orphaned storage objects** — objects with no row. Read-only, size and date. Only action: "create a media item for this object". **No delete action exists in this panel, by design.**
3. **Unreferenced items** — real file, zero topic/album/folder/sentence references. Actions: attach, or archive.
4. **Attached items** — in use, grouped by topic and album, so a missing file traces to the slides it breaks.

One count query per card plus a paged detail query; object listing via a small service-role edge function, since `storage.objects` is not client-readable. A "re-derive" button recomputes with the exact predicate recorded in `roadmap.md`, so panel and roadmap can't drift.

## Constraints honoured

Nothing is ever deleted from the `media` bucket. No row is deleted. No RLS, no `presentation_steps`, no write-integrity changes. Backup taken before the first write, with a one-statement restore.

## Separately — email

Your email setup for `info.edu.inkd.snaponbraces.com` is already complete and verified; the sender, auth emails and template system are all live. Nothing to build there.

## Approval

Say go and I will: take the backup, run the copy in batches with verification, rewrite rows only after each copy is proven, then re-run the missing-object query and report the final count.
