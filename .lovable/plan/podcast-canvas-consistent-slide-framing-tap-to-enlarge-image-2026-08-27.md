# Podcast canvas: consistent slide framing + tap-to-enlarge images

Three separate problems are showing up together in Podcast → Canvas: the camera sometimes stays zoomed out, embedded slide images don't match the size you set in the course editor, and images inside a slide can't be enlarged the way linked media can.

## 1. Slide sometimes renders tiny (camera not settling)

What I can confirm from the code:

- The cinematic camera only animates once the canvas record, the topic frames and a measured viewport are all available. Its starting viewport size is guessed from the whole browser window, not the podcast stage box (which is smaller because of the header and player rail).
- If the frame/canvas data hasn't arrived yet, the camera is left at the overview transform, and the frame that puts it right depends on data-load ordering — which is exactly why a refresh "fixes" it.

I have not proven a single root cause for every occurrence, so step one is to make the camera deterministic rather than order-dependent:

- Measure the stage box before the first camera move; never animate from a guessed window size.
- Place the first camera position instantly (no transition) and animate only subsequent moves, so a slide can never be left mid-flight.
- Re-fit whenever the canvas, frames, presentation steps, stage size or driven topic changes.
- While the driven topic's frame is not yet resolvable, hold a neutral state instead of showing the zoomed-out overview, then snap to the topic once it resolves.
- Add a lightweight self-heal: if the podcast is driving a topic but the camera is sitting on overview, re-target the topic.

## 2. Embedded images don't look like they do in the course editor

For free-placement (stage) slides the geometry is stored in percentages, so those already carry over. For normal flowing-text slides, the presenter re-renders the HTML into a 1600x1080-style base that is much wider than the editor's content column — so an image you sized to, say, half the editor width ends up looking much smaller on the slide.

Fix: render non-stage topic content inside a fixed authoring width that matches the course editor's content column, then scale that block up to fill the frame. An image keeps the same proportion of the slide it had in the editor. The same rule is mirrored in Presenter, Podcast canvas and the offline export viewer so all four surfaces agree.

## 3. Click an embedded image to enlarge it

Today only the thumbnail strip of linked media is clickable. Change:

- Any image inside the slide body becomes tappable/clickable and opens the same full-screen zoom overlay used for linked media, with a visible zoom cursor and a close (X) button.
- Close with X, Escape, or tapping the backdrop; arrow keys move between the images on that slide.
- In podcast playback, opening an image manually takes priority over the automatic linked-media display until you close it; when the narration reaches the next linked sentence, automatic display resumes as it does now.
- Touch targets and overlay sizing tuned for mobile portrait and landscape.

## Also worth doing (my suggestions)

- Preload the next linked image so it doesn't pop in a frame late.
- Keep the last sentence's linked media on screen until the topic actually ends, rather than dropping to the card early.
- Apply the same framing rules to the offline exported bundle so a downloaded deck looks identical to the live app.

## Technical notes

- `src/components/canvas/CinematicPresenter.tsx`: measured-first viewport (layout effect + ResizeObserver), instant initial `controls.set`, camera effect deps extended to canvas/frames/steps readiness, resolve-guard for `controlledTopicId`, authoring-width wrapper for non-stage HTML, delegated click handler on rendered content to open the existing zoom overlay, manual-zoom-wins flag vs `controlledMedia`.
- `src/components/PresenterView.tsx` and `public/canvas-viewer-template.html`: mirror the authoring-width wrapper and the image click-to-zoom behaviour.
- `src/components/podcast/PodcastView.tsx`: preload next linked media; keep final linked media until topic end.
- No schema change, no data migration.
- Verification: typecheck, unit tests, production build, and a browser pass through Podcast → Canvas (first load and reload), Presenter, and an exported offline bundle on desktop and mobile viewports.
