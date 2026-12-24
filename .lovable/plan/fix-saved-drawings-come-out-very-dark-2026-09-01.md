# Fix: saved drawings come out very dark

## What is happening

When a drawing is saved (PNG or GIF), the slide behind it is captured by rasterising the live page. The presentation stage has several decorative layers stacked on top of the media: an ambient colour wash, a vignette that darkens the edges, and a film-grain layer. On screen these use blend modes that keep the picture bright. The screenshot engine does not understand blend modes, so it paints them as plain dark sheets — the exported image ends up looking nearly black, as in the library thumbnails.

## Fix

1. **Capture the media directly when possible.** If the recording frame contains a single image (or a video frame), draw that element straight onto the export canvas at its on-screen position and size. No page rasterisation, no overlays, full original brightness and sharpness.

2. **When the slide is rich HTML (text + placed images), keep the page rasterisation but exclude the decorative layers.** Tag the ambient wash, vignette, grain, bokeh motes and the lightbox dim backdrop with a capture-ignore marker, and have the capture skip every marked element — the same way it already skips the presenter chrome and the drawing toolbar.

3. **Safety net.** After capture, measure the average brightness of the result; if it is far darker than expected for a photographic slide, fall back to the direct-media capture instead of shipping a black frame.

4. **Offline export bundle** uses its own inlined copy of this logic — apply the same ignore markers and direct-media path there so exported presentations behave identically.

## Technical notes

- `src/lib/drawing/exportDrawing.ts` — `captureBackground(crop)`: add a direct-element path (`drawImage` from the `<img>`/`<video>` inside `[data-drawing-stage]`, mapped into the crop rect) tried before `html2canvas`; extend `ignoreElements` with `el.dataset.captureIgnore === '1'`; add the brightness sanity check.
- `src/components/presentation/StageFrame.tsx` — add `data-capture-ignore="1"` to the tone gradient, vignette, grain and motes layers (screen-only decoration).
- `src/components/canvas/CinematicPresenter.tsx` and `src/components/presenter/PresenterView.tsx` — same marker on the zoom/lightbox dim backdrop and any stage-level darkening overlays.
- `public/canvas-viewer-template.html` — mirror the ignore marker and direct-media capture in the inlined exporter.

No changes to stroke rendering, save destinations, GIF palette, or the drawing dock UI.
