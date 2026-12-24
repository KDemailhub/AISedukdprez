# Drawing tools, GIF export, and sleeker mode toggles

## 1. Regular / Canvas toggle — sleek pill with hover description

- Build one shared `PlaybackModePill` component used everywhere the choice appears (Podcast sidebar, on-stage chip).
- Compact segmented pill: icon + label only ("Regular", "Canvas").
- Wording locked to **Regular — Classic style** and **Canvas — Cinematic style**.
- Description appears only on hover/long-press as a tooltip, so nothing clutters the screen.
- Sidebar version stays two-up and full width; on-stage version shrinks to icons with label on wider screens.

## 2. Drawing toolbar — movable dock that never hides

Current problem: the drawing rail is pinned to the right and lands under the presenter's own right rail, and once chrome auto-hides there is no visible handle to bring the tools back.

- Default position: **bottom-left vertical dock**, clear of the presenter rail and the bottom transport bar.
- Add a **drag handle** at the top of the dock — the user can move it anywhere on screen; position is remembered per device (localStorage) and clamped so it can never leave the viewport (also on rotate/resize).
- Add a **collapse/expand chevron**; when collapsed, a small always-visible pencil puck remains so the toolbar is never unreachable.
- While drawing is active the presenter/podcast chrome is force-pinned (no auto-hide), so Exit/Pin/Draw buttons stay reachable.
- Toolbar gains **Undo and Redo** (redo is new), plus existing pen / highlighter / arrow / eraser, colours, sizes, clear, save, close.
- Pressing D (or Shift+D) toggles drawing off cleanly and restores normal chrome behaviour.
- Mobile: dock switches to a horizontal, scrollable bar with 44px targets; drag handle still works by touch.

## 3. Drawing → GIF and image export

- Every stroke is recorded as a timed step while drawing (points, tool, colour, width) — this is what makes replay possible.
- New **Save dialog** with three choices:
  - **PNG** (current behaviour)
  - **Static GIF** — single frame
  - **Animated GIF** — time-lapse replay of the strokes in the order they were drawn
- Background: the GIF/PNG composites the **visible slide behind the strokes** plus the strokes on top, so the export explains itself. (Live video frames may not capture; images and text will.)
- Options in the dialog: filename, frame rate / speed (slow / normal / fast), and a short preview of the replay.
- Encoding runs in the browser with a small GIF encoder library (`gifenc`), off the main thread where possible so the app does not freeze.
- Saved output goes into the media library with the same auto-tags as today (topic, course, current media).

## 4. Same behaviour in the offline exported presentation

- Port the movable/collapsible dock, undo+redo, and PNG / static GIF / animated GIF download into `public/canvas-viewer-template.html`.
- Offline exports have no library, so saving simply downloads the file to the device.
- The GIF encoder is inlined into the exported bundle so it keeps working with no network.

## 5. Sweep: editor, presenter, podcast

- Verify drawing opens and closes correctly from every entry point (toolbar button, D, Shift+D) in Presenter regular, Presenter canvas, Podcast canvas.
- Confirm keyboard shortcuts while drawing: Esc closes, Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z redo, and slide navigation keys stay disabled.
- Confirm the drawing overlay never blocks the exit control, and that closing drawing restores narration/auto-hide state in Podcast.
- Check both orientations on phone and tablet widths.

## Technical notes

- New: `src/components/presenter/DrawingDock.tsx` (movable dock shell), `src/lib/drawing/strokeRecorder.ts` (stroke capture + replay), `src/lib/drawing/gifExport.ts` (gifenc-based encoder), updated `DrawingSaveDialog.tsx` (format picker + preview).
- `DrawingCanvas.tsx` refactored to use the dock and the recorder; `toolbarPlacement` prop replaced by dock positioning.
- Redo implemented as a forward stack alongside the existing undo snapshot stack.
- Slide compositing uses the existing stage DOM captured to a canvas; if capture fails, the export falls back to strokes on a solid stage-coloured background rather than failing.
- New dependency: `gifenc` (small, dependency-free GIF encoder).
