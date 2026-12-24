# Slide formats, device-true editing, and a visible tap cue

Three changes that make authoring predictable without adding knobs that can drift out of sync.

## 1. Three named slide formats, chosen per course

Today every topic is written in one fixed column (736px, set in code) and every
presentation surface scales that column up. That stays the mechanism — only the
number becomes a course-level choice from a short list:

| Format | Column | Feels like |
|---|---|---|
| Comfortable (default) | 736px | Today's look. Big, airy, readable from the back of a room. |
| Balanced | 960px | A picture sits beside a paragraph without cramping. |
| Dense | 1200px | Two columns of text, more per slide. |

Rules that keep it safe:

- Set on the course (Course settings, next to the existing theme/effects
  options). Never per topic, so a course can never look like two products.
- Existing courses keep Comfortable, so nothing you already made changes.
- Changing the format on a course with content shows a plain confirmation
  naming what shifts (hand-resized images change relative size; text re-flows).
  No silent re-fit, no migration of your HTML.
- Free-placement stage topics are percentage-based and are unaffected — they
  already fill the screen exactly as arranged.

## 2. Editing that matches the device, and playback that never crops

**In the editor:** a Laptop / Tablet / Phone toggle above the writing area.
Picking one reshapes the writing area to that device's proportions and the
existing screen-1 / overflow guides recompute live, so "Screen 1 — visible in
Presenter" always tells the truth for the device you picked. The toggle is a
preview lens only; it does not change the saved content or the course format.

**On a real phone or tablet:** content is scaled to fit, never cut. The slide
column keeps its authored proportions and shrinks as a whole — the same
photocopy-enlargement behaviour, in reverse. Concretely:

- Portrait: the slide fits the width and centres vertically; anything taller
  than one screen scrolls, exactly as the editor's overflow guide predicted.
- Landscape (including auto-rotate mid-presentation): the layout re-measures on
  rotation and re-fits within a frame or two — no reload, no stuck zoom, no
  clipped edges.
- This applies identically in Presenter, Cinematic, Podcast and the offline
  exported bundle, so a deck behaves the same everywhere.

**Cue while writing:** a small readout under the toggle — "Fits 1 screen on
laptop, 2 on phone" — so you know before presenting whether a slide will
scroll on a smaller device.

## 3. Always-visible magnifier badge on enlargeable images

Every image inside a slide that can be opened full screen gets a small
magnifier badge in its corner, in Presenter, Cinematic, Podcast and the offline
viewer. It is unobtrusive, always present, and disappears while the image is
open. Laptops keep the hover zoom cursor as well.

## What this deliberately does not do

- No free-typed width numbers, no per-topic overrides, no automatic re-layout
  of existing slides. Those are the paths that produce inconsistent decks.
- No change to how content is stored. A topic's HTML is untouched by all three
  changes, so nothing can be corrupted by switching format or device preview.

## Technical notes

- `src/lib/authoringLayout.ts`: `AUTHORING_CONTENT_WIDTH` becomes a format map
  (`comfortable | balanced | dense`) plus a resolver; `authoringScale` takes the
  active width. Existing call sites default to Comfortable.
- Migration: add `slide_format text not null default 'comfortable'` to
  `public.courses` with a check constraint, alongside the existing
  `stage_theme` / `effects_intensity` columns. Existing rows get the default,
  so no backfill risk. Offline outbox handles it like other course fields.
- Consumers updated to read the course format: `PresenterView.tsx`,
  `canvas/CinematicPresenter.tsx`, `podcast/PodcastView.tsx`,
  `public/canvas-viewer-template.html` (format written into the exported
  bundle so offline matches online).
- Editor: device toggle in `TopicEditor.tsx` constraining the editor wrapper;
  `editor/StageGuides.tsx` already derives screens from measured width, so it
  adapts with no formula change, and gains the per-device screen-count readout.
- Rotation: the presentation surfaces already measure via `ResizeObserver` in
  `useLayoutEffect`; add `orientationchange` re-measure and re-fit so
  auto-rotate lands correctly.
- Badge: rendered as an overlay layer positioned over each detected slide
  image, not injected into the stored HTML.
- Verification: typecheck, build, unit tests, and a browser pass over editor →
  Presenter → Cinematic → Podcast at phone portrait, phone landscape, tablet
  and laptop sizes, plus one exported offline bundle opened from `file://`.
