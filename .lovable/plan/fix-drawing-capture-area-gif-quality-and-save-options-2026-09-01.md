# Fix drawing capture area, GIF quality, and save options

## 1. Draw inside a clear, demarcated stage — not the whole screen

Today the drawing overlay covers the entire window and the export screenshots the whole page (header, side arrows, thumbnails all get baked in).

- The drawing surface becomes bound to the **slide stage** — the same framed area the audience sees — instead of `inset-0`.
- Presenter (regular), Presenter/Podcast canvas, and the offline exported viewer each mark their stage element so the drawing layer can find it; if none is found it falls back to a centred 16:9 area inside the viewport.
- The recording area is shown while drawing: a soft dashed frame with corner ticks and a small "Recording area" label, so it is obvious where strokes count.
- Strokes are clamped to that area; pointer input outside it passes through to normal chrome (exit, arrows, dock stay usable).
- The area re-measures on resize/rotate and when the slide changes.

## 2. Export only that area, and make GIFs look right

- Background capture is cropped to the stage rectangle, so the header, navigation arrows and filmstrip never appear in the saved file.
- GIF colour is the reason exports look posterised/"weird": the encoder currently maps every pixel onto a fixed 216-colour web palette, which wrecks photos and skin tones.
  - Replace it with an **adaptive palette** built from the actual frames (median-cut, up to 255 colours) plus light Floyd–Steinberg dithering, so photographic slides stay recognisable.
  - Animated GIFs share one palette across frames so colours do not shimmer between frames.
  - Same encoder update is re-inlined into the offline export bundle so offline behaves identically.
- PNG stays lossless and also crops to the stage.

## 3. Save dialog — both destinations always visible

- "Media library" and "This device" are both shown as checkboxes at all times.
- When the library is not reachable (offline exported deck), the library checkbox is visible but disabled with a short reason underneath, instead of disappearing.
- Multi-format selection (PNG / still GIF / replay GIF) keeps working; each selected format is written to each selected destination.

## Technical notes

- `DrawingCanvas.tsx`: new stage-rect resolver (`[data-drawing-stage]` → fallback), absolute-positioned canvas + frame overlay, stroke coordinates relative to the rect, `ResizeObserver` + window resize re-measure.
- Stage markers added in `PresenterView.tsx`, `CinematicPresenter.tsx`, `public/canvas-viewer-template.html`.
- `exportDrawing.ts`: `captureBackground(rect)` crops the html2canvas result to the stage rect before compositing.
- `gifEncoder.js`: median-cut quantiser + shared palette + optional dithering, replacing `buildPalette`/`quantize`; keeps the same `encodeGif({width,height,frames,loop})` signature and stays import-free for inlining.
- `DrawingSaveDialog.tsx`: destinations list always renders both entries; `canSaveToLibrary=false` renders disabled state.
