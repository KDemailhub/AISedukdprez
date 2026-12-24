# Course editor: polished authoring stage

Goal: make topic content authoring feel confident and production grade — better toolbar/layout, real image and GIF handling with drag, resize and free placement, and unmistakable guides showing what fits on a presenter screen and what will scroll.

## 1. Layout and button positioning

- Rework the topic editor header into two clear rows: title + save state + word/read-time on the left, and status controls (Draft/Published, Podcast Regular/Canvas, History) grouped into a single compact control cluster on the right, collapsing into a "..." menu on narrow screens.
- Collapse the current flat action strip (Link Media, Text Templates, Content Templates, AI Suggest Images, Generate Content, Card BG) into a single grouped action bar: Insert (media, image/GIF, template), AI (suggest images, generate content), Appearance (card background, text template). Each group is a small dropdown so the bar stays one line on desktop and scrolls cleanly on mobile.
- Formatting toolbar stays sticky, but is grouped with dividers and gets an overflow row on small widths instead of wrapping into three ragged lines.
- The content stage becomes the visual centre of the page: wider, centred, with clear framing and shadow so it reads as "the slide".

## 2. Images and GIFs: resize, move, free placement

- **Paste / drag-drop / file picker** all accept images and GIFs (png, jpg, webp, gif, svg). On drop the file is uploaded to the media library (tenant/user path) and the returned URL is embedded — content stays light. Offline, the image is kept inline and uploaded on sync.
- **Selection model**: clicking an image selects it and shows a floating control bar — size presets (S / M / L / Full), corner drag handles for free resize, align left / centre / right, wrap text on/off, bring forward / send backward, alt text, remove.
- **Free placement mode** (per topic, opt-in toggle on the stage): the content area becomes a 16:9 stage where text blocks and images can be dragged anywhere and resized, with snap-to-grid, edge and centre snap lines. Off by default, so existing topics keep the current flowing-text behaviour untouched.
- Free placement is stored inside the topic HTML itself as an absolutely positioned stage block with percentage coordinates — no new database column, and Presenter, Cinematic, Podcast and the offline export all render it because they already render sanitized topic HTML. Shared stage CSS is added to the app stylesheet and mirrored into the offline viewer template.

## 3. Guide frames: what shows, what scrolls

- Replace the current thin dotted lines with a proper stage overlay:
  - Screen 1 is drawn as a solid framed area labelled "Visible on presenter screen 1".
  - Everything past the first screen is tinted with a soft diagonal wash and labelled "Scrolls in Presenter / Podcast", with each subsequent screen boundary numbered.
  - The centred 9:16 mobile-safe band is shown as a subtle column with a "Mobile safe" tag.
- A ruler-style chip near the stage shows live status: "Fits on 1 screen" (green) or "Spans N screens — will scroll" (amber).
- Guides are toggleable (Guides on/off, Mobile band on/off) and the choice is remembered per user in local storage.
- Advisory only — nothing is clipped or blocked.

## 4. Polish details

- Paste cleanup: pasting from Word/Docs keeps bold, italic, lists, colour and drops class/style noise.
- Empty-state hint inside the stage: "Type, paste a screenshot, or drop an image/GIF".
- Keyboard: arrow keys nudge a selected image (Shift = 10px), Delete removes it, Escape deselects.
- Touch: resize handles are enlarged and drag works with pointer events so it behaves on tablets.

## Technical notes

- No schema change. Free placement and image sizing live in the topic HTML; `sanitizeHtml` already permits `style`, `class`, `img`, `span`, `div`.
- New files: `src/components/editor/ImageControlBar.tsx`, `src/components/editor/StagePlacementLayer.tsx`; `StageGuides.tsx` is rewritten for the new overlay; `SimpleRichTextEditor.tsx` gains paste/drop upload, selection and pointer-based resize while keeping its existing contentEditable model.
- Uploads reuse the existing media hook and offline outbox, so drops made offline queue and sync like other edits.
- Stage CSS is added once to `src/index.css` and copied into `public/canvas-viewer-template.html` so offline exports match.
- Verified after implementation with a typecheck, a build, and a browser pass on the editor plus Presenter/Podcast rendering of a free-placement topic.
