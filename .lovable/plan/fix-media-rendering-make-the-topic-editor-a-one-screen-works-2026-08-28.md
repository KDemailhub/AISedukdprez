# Fix media rendering + make the topic editor a one-screen workspace

## What is wrong today (verified in code)

1. **Media looks different in playback than in the editor.** When a slide is rendered
   for Presenter, Podcast or the live preview, every image is wrapped in a
   `<span class="inkd-zoomable">` to draw the magnifier badge. That span is
   `display:inline-block` with no width or height, so a free-placement image whose
   stored style is `width:100%;height:100%;object-fit:contain` suddenly sizes itself
   against a shrink-to-fit box instead of its stage item. Result: the picture is
   stretched, cropped or shrunk — exactly what the screenshot shows (the "IPR" text
   on the left of the image disappears in the preview panel).
   The same wrapper also breaks the `.inkd-stage-item > img` rule in the stylesheet,
   because the image is no longer a direct child.

2. **The editor is a long vertical scroll.** Content stage, podcast script,
   sentence-media linker and attached media are stacked one under another, so
   managing the podcast means scrolling far below the fold.

3. **Images can only be uploaded, not picked.** Both the free-placement stage and the
   flowing text editor only offer a file picker; existing gallery media can be
   *linked* to the topic but not placed into the slide.

## What I will change

### A. Make images render identically everywhere
- Keep the magnifier badge, but make the wrapper size-transparent: a
  `.inkd-stage-item > .inkd-zoomable` becomes a block that fills its item, and its
  image keeps `object-fit: contain`. Inline flowing images keep their authored width.
- Extend the existing stylesheet rules so they match both the wrapped and unwrapped
  shapes (`.inkd-stage-item > img` and `.inkd-stage-item > .inkd-zoomable > img`).
- Verify in the browser that editor stage, live preview, Presenter and Podcast Canvas
  produce the same on-screen rectangle for the same image.

### B. One-screen editor layout
- Replace the stacked lower sections with a tabbed rail directly under the action bar:
  **Content · Podcast · Media**.
  - *Content*: the authoring stage (unchanged) plus the live playback monitor.
  - *Podcast*: script editor + sentence-media linker, only enabled when a podcast mode
    is on (otherwise a short line explaining how to turn it on).
  - *Media*: the attached-media grid with drag reordering and the "link from library"
    action.
- Tab choice is remembered per user in localStorage. On mobile the tabs stay full
  width and the preview stays behind the existing Preview button.
- No behaviour, save logic, or shortcut changes — only where the panels live.

### C. Insert media from the gallery into the slide
- Reuse the existing media selection modal as a shared picker.
- Free placement: "Image / GIF" becomes a small menu — *From library* / *Upload*.
  Choosing a library item places it as a stage item at its natural aspect ratio.
- Flowing text: the Insert menu gains *Image from library*, which inserts the picture
  inline at the authored column width.
- Anything placed this way is also linked to the topic so Podcast and offline export
  see it.

## Technical notes
- Files touched: `src/index.css` (zoomable/stage sizing), `src/lib/authoringLayout.ts`
  (`markZoomableImages` keeps the wrapper size-neutral),
  `src/components/TopicEditor.tsx` (tabbed layout + library insert wiring),
  `src/components/editor/StagePlacementLayer.tsx` (library picker + aspect-correct
  placement), and a small shared picker extracted from the current
  `MediaSelectionModal`.
- No database, RLS or edge-function changes. Stored topic HTML format is unchanged, so
  existing courses, offline exports and PWA caches keep working.
- Verification: Playwright pass over editor → live preview → Presenter → Podcast Canvas
  comparing the rendered image box, plus the existing vitest suite and build.
