# Fix enlarged-content drawing and export across presentation modes

## Goal

Make drawing reliably annotate exactly what the viewer can currently see. If an image, video, document, or slide content is enlarged, that foreground—not the underlying canvas or dim backdrop—becomes the recording area and appears in PNG, still GIF, and replay GIF output.

## 1. Define one active presentation surface

- Add a shared capture-target convention for the currently visible foreground.
- Normal playback registers the visible slide stage.
- An enlarged image, video, document, or composed slide registers its own foreground container and exact bounds while open.
- Drawing resolves the active target first and falls back to the normal stage only when no enlargement exists.
- Keep the target inside the visible viewport so headers, navigation arrows, controls, and empty off-screen areas cannot enter the export.

## 2. Preserve the enlarged view while drawing

- Do not close or hide enlarged content when drawing starts; drawing must sit transparently above it.
- Separate the dim backdrop from the capture target so it may remain useful on screen without replacing or darkening the saved foreground.
- Put the recording frame around the active foreground by default, including after slide/media changes and viewport rotation.
- Keep toolbar controls above drawing while leaving the presentation surface visible underneath.

## 3. Capture the correct content type

- For images and current video frames, paint the visible foreground directly for full brightness and sharpness.
- For text, mixed slide layouts, and document views, rasterise the explicit foreground container rather than searching the page for an image.
- Wait for image decoding/current video data before capture; show a clear loading or unavailable state instead of creating a backdrop-only export.
- Retain the existing direct-media fallback and brightness validation, but never silently substitute an unrelated background image.

## 4. Fix Podcast-controlled enlargement

- Require a valid media URL before Podcast opens the Canvas enlargement overlay.
- Revalidate replay-triggered media changes so an unresolved media row cannot create an empty backdrop.
- Keep manual enlargement and narration-controlled enlargement coordinated without changing the existing narration pause behaviour.

## 5. Wire every related surface

- Apply the active-target markers to Regular Presenter embedded-image zoom and attached-media zoom.
- Apply them to Canvas Presenter and Podcast Canvas enlargement.
- Ensure regular Podcast slide capture uses the same stage convention.
- Mirror the target selection and crop behavior in the offline presentation viewer where drawing/export is available.

## 6. Runtime verification

- In the live app, test a normal slide, enlarged embedded image, enlarged linked image, video frame, and text/mixed-content slide.
- For each relevant Presenter and Podcast mode, open drawing and visually confirm the foreground remains visible beneath strokes.
- Export PNG, still GIF, and replay GIF; inspect the actual files for foreground visibility, brightness, crop alignment, and annotation alignment.
- Check Regular Presenter, Canvas Presenter, Podcast Regular/Canvas, and the offline viewer at desktop and mobile-sized viewports.
- Run focused type/tests after runtime checks and correct any related regressions before reporting completion.

## Technical details

- Use explicit `data-drawing-capture-target` / `data-drawing-stage` roles instead of `elementsFromPoint()` as the primary target selector.
- `DrawingCanvas` measures the active target and passes its viewport crop to the exporter.
- `captureBackground` receives/resolves that same target, chooses direct media or composed DOM capture by content type, and crops in target-relative coordinates.
- Foreground state remains mounted while drawing; capture-ignore remains limited to dimming/decorative layers and application chrome.
