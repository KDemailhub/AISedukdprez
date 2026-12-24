# Annotations, recording frame, podcast linking, and the last production gaps

## 1. Why the annotations land in the wrong place in saved GIFs

Confirmed by reading the drawing code, not guessed.

Strokes are stored as pixel positions **relative to the recording frame**, not relative to the slide. The frame is also re-measured automatically every 0.6 seconds, and it moves or resizes whenever you drag it, when the slide transitions, when an image is enlarged, or when the window changes.

The moment the frame moves or changes size, every stroke you already drew keeps its position *inside the frame* and therefore slides across the picture. The export then screenshots the slide at the frame's **final** position and paints those shifted strokes over it. That is exactly what your GIFs show: the green circles happen to still sit near the teeth, while the red circle, the blue arrow and the yellow mark are shifted or cut off entirely, and one GIF is cropped to a completely different band of the slide.

### Fix

- Anchor strokes to the **slide**, not the frame. Each point is stored as a fraction (0–1) of the slide stage, so the point you touched stays on the same tooth forever.
- Rendering, undo/redo, replay and export all map slide-space → whatever rectangle is being exported, so moving or resizing the frame re-crops the picture and never moves a stroke.
- Stop the 0.6 s polling loop from silently changing the frame while strokes exist: re-measure only on real events (resize, orientation, slide change), and when the slide changes, clear strokes with a one-line "Strokes cleared for the new slide" note instead of leaving them floating over different content.
- Export continues to capture only the frame area (no header, rails or filmstrip).

## 2. The visible resize box while presenting

Today the dashed frame, the blue "Recording area — drag / resize" pill and four square handles are on screen the whole time you annotate. It looks like an editing tool in front of an audience.

### Fix

- Default: **no visible frame**. Only four thin, low-contrast corner ticks fading at 25% opacity, which disappear a second after you start drawing.
- An "Adjust area" button in the drawing dock (and the `F` key) turns the full frame on: dashed outline, drag pill, corner handles, plus the existing Fit to media / Fit to stage / Reset actions. Turn it off and the chrome goes again.
- The frame chrome remains excluded from captures, as it already is.

## 3. Podcast linking — link one media to many lines at once

Today each sentence row has its own picker; linking an image across six lines means six separate pickings.

### Fix, in the Link media pane

- A checkbox on each sentence row, plus shift-click for a range and a "Select all" for the topic.
- A sticky action bar appears while rows are selected: **"Link 6 sentences to…"** opens the same media picker once and writes all of them, plus **Unlink selected**.
- Selecting a range and picking one image is the common case (a slide that stays on screen while several lines are read).
- Writes go through the existing safe-write path; a partial failure reports how many landed rather than claiming success. Drift review and the Write / Link toggle are unchanged.

## 4. Pending items from earlier turns

Verified against the live database just now.

| Item | Status | This plan |
| --- | --- | --- |
| Legacy media migration | **12 files left** of the original 209 | Finish the copy, verify, rewrite rows, then confirm zero remaining |
| `file_missing` flag | Designed, not built | Build it: derived, honest, never uses `is_deleted`; Library shows a clear "file missing" tile, topics and albums show a placeholder |
| Library Health panel | Scoped, not built | Build read-only: missing files, orphaned objects, unreferenced items, attached items. No delete action anywhere |
| `manage-users` partial role updates | Open | Fix `syncRoles` so a partial update cannot strip roles |
| `app_events` never fires | Open | Wire the editor / media / presenter events that are declared but never called |
| Stale `docs/HANDOVER.md` | Open | Regenerate |
| Test accounts with known passwords | Open | Rotate or remove |

## 5. Decisions I need from you

1. **Storage bucket privacy** — the `media` bucket is public today, so anyone with a URL can view a file. Options: (a) leave public — simplest, fastest, links work in offline exports; (b) switch to signed URLs — private, but offline exported bundles and any pasted link expire. I recommend (a) unless the content is confidential.
2. **Strokes when the slide changes** — clear them automatically (my recommendation, matches what you expect) or keep them and let you clear manually.
3. **Permission-aware controls** — right now editing controls look enabled even for users whose tenant will refuse the write; they only find out when it fails. Options: (a) grey out controls when the database says they cannot write that tenant; (b) keep loud failures only. I recommend (a).
4. **`admin` role** — the value exists but appears in zero access rules, so granting it grants nothing. Either give it real permissions or remove it from the picker.

## Technical notes

- `src/lib/drawing/strokes.ts`: points become normalised slide-space; `renderStrokes` gains a slide-rect → target-rect mapping.
- `src/components/presenter/DrawingCanvas.tsx`: slide-anchored point capture, frame chrome behind an "Adjust area" toggle (`F`), polling loop replaced by event-driven measurement, slide-change reset.
- `src/lib/drawing/exportDrawing.ts`: renders strokes through the same mapping so PNG / still GIF / replay GIF all align; `public/canvas-viewer-template.html` mirrors it for offline bundles.
- `src/components/podcast/SentenceMediaLinker.tsx`: row selection state, sticky bulk bar, one picker writing many indices via `useSentenceMediaLinks`.
- `media_items.file_missing` already exists on the table; a refresh function and a Library Health read-only panel consume it.
- Tests: stroke-anchoring alignment, bulk-link partial failure, drift classification unchanged.
- No RLS changes, no schema changes beyond what already exists, nothing deleted from the media bucket.
