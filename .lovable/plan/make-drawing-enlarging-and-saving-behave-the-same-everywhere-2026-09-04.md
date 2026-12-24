# Make drawing, enlarging and saving behave the same everywhere

## What I confirmed from your recording and the code

1. **Saved drawing loses the picture.** In your video the saved file shows the slide's words and your blue marks, but the diagram area is blank white. Nothing in the app ever loads slide pictures in a way the screenshot engine is allowed to reuse (there is no `crossOrigin` anywhere in the code), so when the export tries to redraw the slide the picture is dropped and only text survives.
2. **The save preview lies.** The little preview inside the "Save drawing" box always paints a flat dark rectangle and only the strokes — it never shows the slide, even with "Include the slide behind the strokes" ticked. So you cannot tell before saving whether the picture will be there.
3. **Enlarging a picture stops working while the pen is on.** The enlarge overlays sit far below the drawing layer, and the drawing sheet takes every click inside the recording area. With drawing open, a tap that should enlarge a picture is swallowed by the pen surface.
4. **Cursor vs. mark mismatch.** Marks are clamped to the recording area, so any movement outside it keeps painting on the border instead of following your cursor, and the recording area defaults to a box that does not match what you are pointing at.

## The fix

### 1. One picture pipeline that can always be redrawn
- Load every slide, media and enlarged picture in a way that permits redrawing it into an exported image, with a safe re-fetch of the file if the first attempt is refused.
- Before exporting, make sure every picture inside the captured area is fully loaded and re-drawable; if one still cannot be used, say so plainly on the save box instead of silently exporting a white gap.
- Keep the existing direct-picture shortcut for a single enlarged image and the mixed text+picture path for slides, but both go through the same loader.

### 2. Honest save preview
- The preview inside "Save drawing" uses the same capture that the export uses, so what you see is exactly what gets saved, including the slide.
- If the slide could not be captured, the preview says so and offers to save marks only.

### 3. Pen and pointer coordination
- Marks follow the pointer exactly; strokes started inside the area may continue past the edge instead of sticking to the border.
- The recording area defaults to what you are actually looking at (an enlarged picture if one is open, otherwise the slide picture, otherwise the slide) and re-locks on every slide, enlarge, close and rotation.
- A hold-to-pass-through modifier plus a clear "pen off" state so the presentation stays clickable.

### 4. Enlarge works with the pen on
- Enlarge overlays are raised above the drawing layer, and taps on a picture reach it even while the pen is active.
- Opening or closing an enlargement immediately moves the recording area onto the enlarged picture and back, and existing marks stay on the part of the picture they were drawn on.

### 5. Same behaviour in every mode
- Apply the identical target, pointer and capture rules to Presenter (slide, embedded picture, attached media), Canvas Presenter, Podcast regular and canvas, and the offline viewer, so no mode has its own private version of these rules.

### 6. Proof before I call it done
- Drive the running app: normal slide, enlarged embedded picture, enlarged linked picture, video frame, text-plus-picture slide — for each, draw, enlarge, save PNG, still GIF and replay GIF, then open the produced files and confirm the picture, brightness, crop and mark positions.
- Check both a desktop-sized and a phone-sized window.
- Add automated checks for target selection, pointer mapping and picture-loadability so this cannot regress, then run the full test suite and the type check.

## Technical notes

- Root causes: (a) no `crossOrigin="anonymous"` on any image, so html2canvas reuses non-CORS cache entries and drops or taints them; (b) `DrawingSaveDialog` paints `#0b0d18` + strokes only, never `captureBackground`; (c) lightbox overlays at `z-[70]`/`z-[80]` under `DrawingCanvas` at `z-[10020]` whose canvas is `pointer-events-auto`; (d) `pointFromEvent` clamps to the canvas rect.
- Work lands in `src/lib/drawing/exportDrawing.ts`, `src/components/presenter/DrawingCanvas.tsx`, `DrawingSaveDialog.tsx`, `PresenterView.tsx`, `CinematicPresenter.tsx`, `PodcastView.tsx`, `StageFrame.tsx`, `public/canvas-viewer-template.html`.
- No database, RLS, storage or write-integrity changes; `presentation_steps` untouched.
