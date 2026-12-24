# Consistency, offline and podcast polish pass

A review of the editor, presentation modes, offline authoring and the offline export found four real defects and a few polish items. Below is what is wrong, what it means for you, and what I would change.

## 1. Offline export misses images that live inside slide text (defect)

What happens today: the export downloads media that is *linked* to a topic (the thumbnails strip) and canvas/frame backgrounds. It does **not** download images you pasted, dropped, or free-placed **inside** the slide content, or the watermark logo. Those still point at the internet, so opening the bundle on a plane shows broken image icons on exactly the slides you designed most carefully.

Fix: before assembling the ZIP, scan every topic's HTML for `img` sources, download each one into `media/`, and rewrite the HTML to the local path. Same for the watermark logo. Images already embedded as data URLs are left as-is (already self-contained).

Effect for you: an exported deck genuinely works with no network, including free-placement layouts.

## 2. Free-placement layout renders differently in Cinematic/Presenter (defect)

- Cinematic scales content inside a fixed 1920x1080 box and applies `prose` typography, which fights the stage's own proportional sizing.
- Regular Presenter forces a fixed font size (1rem / 1.125rem) on the content wrapper, which overrides the stage's scaling.

Fix: when a topic's content is a free-placement stage, render it as a bare full-bleed stage in Presenter, Cinematic, Podcast and the offline viewer — no prose wrapper, no forced font size, letterboxed to fit. Normal (flowing text) topics keep exactly today's look.

Effect: what you arrange in the editor is what the audience sees, on desktop and mobile.

## 3. Cinematic renders slide HTML unsanitized (security consistency)

Every other surface passes topic content through `sanitizeHtml`; Cinematic injects it raw. Fix: route it through the same sanitizer. No visible change.

## 4. Podcast export has no progress feedback (gap)

Presenter and Canvas show a progress indicator while a bundle builds; Podcast just freezes the button. Fix: wire the same progress callback and percentage label.

## 5. Podcast layout polish

- Keep the auto-hiding control rail, but slim it into a single pill: play/pause, scrub, speed, mode, exit — one row, larger touch targets on mobile, and a persistent thin progress line so the position is readable even when the chrome is hidden.
- Constrain media to the safe stage box in both portrait and landscape so nothing overflows.

## 6. Consistency sweep across the app

- Unify the action-bar styling, chip/badge sizing and spacing used by the course editor, Presenter and Podcast so all three feel like one product.
- Ensure every mode uses the same content container width and the same empty-state wording.

## Optional (tell me if you want these)

- **Bundle videos too**: today videos linked to a topic are downloaded; inline videos are not. Including them can make a bundle very large — I would keep it opt-in with a checkbox at export time.
- **Offline media uploads**: right now offline authoring covers text edits, topic changes and linking existing media. Uploading brand-new files while offline is not queued; images under 1.5 MB get embedded directly into the slide instead. Making true offline uploads queue is possible but adds a bigger sync surface — I would leave it as is unless you need it.

## Technical notes

- `src/lib/canvasExport.ts`: new HTML asset walk + rewrite step, watermark logo download, progress totals updated.
- `src/components/canvas/CinematicPresenter.tsx`, `src/components/PresenterView.tsx`, `src/components/podcast/PodcastView.tsx`: stage-aware content rendering branch, sanitize in Cinematic, podcast chrome restyle, export progress.
- `public/canvas-viewer-template.html`: mirror the stage-aware rendering branch.
- No schema change, no data migration.
- Verification: typecheck, build, browser pass over editor → Presenter → Cinematic → Podcast with a free-placement topic, plus opening a generated bundle from `file://` with the network blocked.
