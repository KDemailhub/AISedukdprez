# Health check, update prompts, layout parity and picture edges

Five pieces of work, in order.

## 1. Confirm everything still works

A full pass before any changes, so nothing here hides an existing problem:

- Run the whole automated check suite and the production build.
- Walk the live app with an automated browser: course list, course editor (flowing text and free layout), presentation in regular and canvas, audio lesson playback in both formats, media library and gallery, languages panel, user management, admin panel.
- Check the error and network logs for failures (missing pictures, refused loads, blank screens).
- Report findings in plain language, separating "already fine" from "found and fixed".

## 2. Always prompt for a new version

Today a single toast announces a new version; if it is dismissed or missed, the person stays on the old copy with the older language and audio behaviour.

- Add a slim persistent bar at the top of the app whenever a newer version is ready: "A new version is available - Reload". It cannot be permanently dismissed; hiding it only tucks it away until the next check.
- Keep the existing toast as the first, friendlier notice.
- Check for a new version on app start, on returning to the app, on regaining network, and every 15 minutes (already in place) - plus immediately after a language or audio failure.
- The bar never appears in the editor preview, only in the real app.

## 3. Editor preview matches what is presented

The free-layout stage is already laid out at one fixed size and scaled everywhere, so shapes match. The gap is the frame: the editor preview box uses device shapes (16:9 laptop, 4:3 tablet, tall phone), while presentation and audio lessons always show a 16:9 stage.

- Make the editor's device preview show the same 16:9 slide the audience sees, letterboxed inside the chosen device shape, with the unusable area greyed - so a phone preview honestly shows "this is what fits, this is the empty band".
- Add a "Phone - landscape" option alongside Laptop/Tablet/Phone, and make it the default phone shape, since that is how slides are meant to be viewed on a phone.
- Verify the same stored slide renders identically in editor preview, presenter regular, canvas and audio lesson at phone-landscape size.

## 4. Rotate-your-phone hint

- On phones held in portrait, inside presentation and audio lesson only, show a small dismissible hint: "Turn your phone sideways for the full slide."
- Tapping dismiss remembers the choice on that device; the hint never blocks anything and never appears on tablets or computers.
- It disappears by itself the moment the phone is rotated.

## 5. Green edges around embedded pictures

Seen in presentation and audio lesson playback, not in the editor. The picture frame draws a coloured glow behind and around each picture, derived from the average colour of the picture itself, plus a thin light outline. On teal-heavy artwork this reads as a green border.

- Confirm the source on the live app first by inspecting a slide that shows it (screenshot evidence before changing anything).
- Then remove the visible edge: no coloured outline on slide pictures, and keep the soft backdrop strictly behind the picture so it cannot rim the edges.
- Apply the same treatment in presenter, canvas and audio lesson so all three look identical.

## Technical notes

- Update bar: new component driven by the existing `subscribeToAppUpdate` / `checkForAppUpdate` in `src/lib/pwa/register.ts`; no service-worker behaviour change.
- Preview parity: `PREVIEW_DEVICES` in `src/lib/authoringLayout.ts` gains `phone-landscape`; `LivePlaybackPreview` renders a 16:9 `StageSlide` inside the device box rather than stretching to the device ratio.
- Landscape hint: small hook on `orientation`/`visualViewport` plus `useIsMobile`, rendered in `PresenterView` and `PodcastView`; choice stored in localStorage.
- Picture edges: `ring-1 ring-white/10` and the tone radial-gradient in `src/components/presentation/StageFrame.tsx`, checked against the `.inkd-stage` rules in `src/index.css`.
- No changes to courses, topics, translations, permissions or stored content.
