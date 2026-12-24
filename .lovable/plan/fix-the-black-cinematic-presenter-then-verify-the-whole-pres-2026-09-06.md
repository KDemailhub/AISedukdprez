# Fix the black cinematic presenter, then verify the whole Presenter and Podcast flow

## What is happening in your recording

The regular Presenter slide renders fine. The moment the canvas (cinematic) view opens, the stage goes black: the bottom counter still moves with ↑/↓ (4/35 → 3/35 → 5/35, with the right slide title next to it), but nothing is drawn. So the keys *are* working — the picture is being hidden.

Confirmed cause in code, not a guess:

- Presenter opens the cinematic view with the current topic passed in as a hard lock (`controlledTopicId={selectedTopicId}` in `PresenterView.tsx:1207`).
- Inside the cinematic view, the whole world is rendered with `visibility: controlledCameraPending ? 'hidden' : 'visible'` (`CinematicPresenter.tsx`, world `motion.div`). `controlledCameraPending` is true whenever the active step is not exactly that locked topic.
- Pressing ↑/↓ moves the internal step index, so the active step immediately stops matching the locked topic — the world is hidden, the counter keeps counting. That hiding rule exists for Podcast Canvas (where narration drives the deck and a flash of the wrong frame looked broken); it was never meant to apply to a human driving the deck by hand.

Course checked: "IPR — The Three Jobs" has 34 topics, 34 frames, 34 presentation steps, no dangling step references — so the data is healthy and 35 steps (overview + 34) matches what you saw.

## The fix

1. Separate "start here" from "stay here" in the cinematic presenter:
   - New optional `initialTopicId` prop: positions the camera on that topic on open, then lets the presenter navigate freely.
   - `controlledTopicId` keeps its current locking behaviour for Podcast Canvas only.
   - The visibility gate (`controlledCameraPending`) only applies in the locked mode, so a hand-driven deck can never render blank.
2. Presenter passes `initialTopicId` and a new `onTopicChange` callback, so walking slides in canvas view keeps the sidebar/selected topic in step and exiting lands you on the slide you were on.
3. Keep Podcast Canvas byte-for-byte in behaviour: it still passes `controlledTopicId`, `hideChrome`, `controlledMedia`, `mediaSyncKey`.

## Verification pass (this is the "confirm it all works" part)

Automated:
- New tests: cinematic world is visible when navigating in presenter mode; still hidden while a driven topic is loading in podcast mode; ↑/↓ moves the step and reports the new topic upward.
- Run the existing suite (149 tests) and the typecheck.

Live check in the browser (screenshots at each step), regular and canvas view:
- ↑/↓ changes the slide and the picture actually changes; Home/End; overview (O); click a card to jump.
- ←/→ walks the slide's media, and the edge nudge appears at the first/last item.
- Images and GIFs render on the slide and enlarge on click; the enlarged view walks with ←/→ and closes with Esc; GIFs keep animating.
- Transitions (fade/slide/zoom) play between slides.
- Drawing tool (D): recording area defaults to the whole slide, cursor lands where you draw, undo/redo, save as image / GIF / replay GIF, and the save reaches the library.
- Spotlight, laser, blackout/whiteout indicators turn on and off and never sit over the enlarged image.
- Podcast: pick a course, canvas-vs-regular choice appears, narration advances slides, linked media enlarges on replay, and the bottom bar does not eat the slide.

Anything that fails during this pass gets fixed in the same turn and re-checked; anything that turns out to be a separate, larger defect gets reported to you with what I found rather than silently patched.

## Technical notes

- Files touched: `src/components/canvas/CinematicPresenter.tsx` (props + visibility gate + report step changes), `src/components/PresenterView.tsx` (pass `initialTopicId` / `onTopicChange`), one new test file under `src/test/`.
- No database, access-rule, storage or capture/export changes.
