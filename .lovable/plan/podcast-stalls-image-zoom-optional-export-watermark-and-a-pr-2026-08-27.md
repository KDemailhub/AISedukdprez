# Podcast stalls, image zoom, optional export watermark, and a production sweep

Three concrete defects confirmed in the code, plus a focused readiness sweep.

## 1. Offline export always burns in the watermark

Today the export copies the tenant watermark setting straight into the bundle (`enabled` comes from the saved "apply to existing content" toggle) with no choice at export time.

Change: the export dialog gets a "Include watermark" checkbox, defaulted to the tenant setting. When unchecked, the bundle ships with the watermark disabled and the logo is not downloaded into the ZIP at all (smaller file). Nothing about the live app's watermark changes.

## 2. Embedded images don't enlarge in Podcast Canvas

Confirmed cause: click-to-enlarge is only wired to *flowing text* slides. Free-placement (Stage) slides — which is what your current decks use — render their HTML through a separate branch with no click handler and no zoom badge, so images there are inert. The little magnifier badge is also only added on the flowing branch, which is why it disappeared.

Change:
- Apply the same zoom marking and delegated click handler to Stage slides, in Cinematic/Podcast Canvas, regular Presenter, the editor's live preview and the offline viewer, so the behaviour is identical everywhere.
- Show the magnifier badge on every zoomable image, with a larger touch target on mobile.
- Close with X, Escape or backdrop tap; arrow keys move between images on that slide; when narration reaches the next linked sentence, automatic media display resumes only after a manually opened image is closed (existing rule, kept).

## 3. Podcast freezes mid-narration until you press a key

Confirmed cause: nothing keeps the browser speech engine alive. Chrome silently suspends speech synthesis after roughly 15 seconds of a single utterance, and `onend` then never fires — playback sits frozen until an interaction nudges it, which matches the recording (progress stopped, a key press resumed it).

Change:
- Add a keepalive that pauses/resumes the speech engine on a short timer while narration is active, which is the standard fix for this browser bug.
- Add a watchdog: if an utterance produces no `onstart`/`onend` within its expected window, re-issue that sentence once, then move on rather than hanging.
- Cancel both cleanly on pause, topic change, mode switch and unmount so no stale timers linger.
- Keep the last linked media on screen until the topic actually ends.

## 4. Production readiness sweep

Checked end to end, fixing what turns up, without changing data or roles:
- Podcast: continuous play across topics, blank-topic skip, last-slide behaviour, canvas/regular switch, mobile portrait and landscape.
- Presenter (regular + canvas): keyboard map, drawing/spotlight/laser toggles, media navigation, chrome auto-hide.
- Course editor: live preview parity with playback for Stage and flowing slides.
- Offline export bundle: opened from `file://` with the network off, images and watermark choice verified.
- Library, Gallery, Users, Watermark admin: smoke pass for wiring and mobile layout.

## Technical notes

- `src/lib/canvasExport.ts` + export dialogs: `includeWatermark` option threaded into the bundle config and the inline-asset walk.
- `src/components/canvas/CinematicPresenter.tsx`, `src/components/PresenterView.tsx`, `src/components/editor/LivePlaybackPreview.tsx`, `public/canvas-viewer-template.html`: zoom marking + delegated handler on the Stage branch too.
- `src/hooks/useTTS.ts`: keepalive interval and per-utterance watchdog; no API change for callers.
- No schema change, no migration.
- Verification: typecheck, unit tests, production build, and a browser pass through Podcast (canvas + regular), Presenter and an exported bundle at desktop and phone viewports.
