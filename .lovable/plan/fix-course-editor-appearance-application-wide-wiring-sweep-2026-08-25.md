# Fix Course Editor "Appearance" + application-wide wiring sweep

## What I found (verified in a real browser session as super-admin)

1. **The Appearance panel does open — you just can't see it.**
   The Insert / AI / Appearance / Layout bar is a horizontally scrollable strip
   (54 px tall). The Appearance panel is drawn *inside* that strip, so the browser
   clips it to the strip's height. Measured: the panel is 232 px tall but only
   ~3 px of it is inside the visible area. That is why "nothing happens" when you
   click Appearance — the colour swatches, custom colour, "Use course default"
   and Text Templates are all rendered off-screen.

2. **Text Templates never persist.**
   Picking a template injects a temporary style block into the editor page only.
   It is not saved to the topic, so it disappears on reload and never shows in
   Presenter, Canvas, Cinematic or Podcast.

3. **The text formatting toolbar needs selected text.**
   Colour, highlight and size act on the current text selection. With just a
   blinking cursor (nothing highlighted) the browser applies nothing and there is
   no message explaining why — so it reads as broken.

4. **A React warning on every course-editor load** (`Function components cannot
   be given refs` from the course row "Actions" menu). Harmless today, but it is
   the kind of thing that silently breaks a menu after a library update.

## What I'll do

### A. Make Appearance (and every similar pop-up) actually visible
- Convert the Appearance panel to the app's standard portal-based popover so it
  renders above everything instead of inside a clipped strip.
- Sweep the same pattern everywhere it can bite: the Presenter transition menu,
  Canvas toolbars, tag inputs, rich-text pickers, and the podcast control strips.
  Any hand-rolled `absolute` panel sitting inside a scrolling/overflow-hidden
  container becomes a portal popover.
- Verify each one opens fully on desktop (1280) and mobile (390 portrait +
  landscape) with a browser pass.

### B. Make appearance choices real and consistent
- Persist the chosen text template on the topic (alongside the existing card
  background) so it survives reload and renders identically in the List editor,
  Canvas editor, Presenter, Cinematic, Podcast canvas and the offline export.
- Add a small "reset to course default" for the template, matching the existing
  background reset.

### C. Make formatting feel reliable
- Keep the selection highlighted while the toolbar is used, and when no text is
  selected show a one-line hint ("select some text first") instead of doing
  nothing silently.
- Ensure colour/size/highlight write inline CSS (not legacy `<font>` markup) so
  the result survives sanitising and looks the same in presentation modes.

### D. Application-wide check for gaps, errors and redundancy
Module-by-module pass, each verified in the browser and with the existing test
suite, fixing whatever is broken:
- Course editor (list + canvas): card background, free placement, guides,
  quick jump, history, templates, import.
- Media library, gallery, albums, folders, tagging, bulk actions.
- Presenter (regular + cinematic): navigation keys, drawing tools, spotlight,
  laser, media enlarge, offline export bundle.
- Podcast (regular + canvas): mode chooser, media sizing, controls, script never
  shown to the audience.
- User management, roles/access, watermark, admin dashboard, 2FA.
- Offline authoring: create/edit course + topic offline, queue, sync, conflicts.
- Fix the ref warning and remove duplicate/dead appearance code paths found on
  the way.

## Technical notes
- Root cause of (1): `overflow-x-auto` on the action bar in
  `src/components/TopicEditor.tsx` establishes a scroll container, which also
  clips vertically; the Appearance panel is an `absolute` child of it.
  Radix menus (Insert, AI) escape via portal, which is why only Appearance looks
  dead. Fix = use `@/components/ui/popover` (portalled) for the panel.
- (2): `templateStyles` in `TopicEditor.tsx` is local state rendered as a
  `<style>` tag; needs a persisted field on the topic and a shared renderer used
  by presentation surfaces so there is one source of truth.
- (4): `DropdownMenuTrigger asChild` wrapping a non-forwardRef child in
  `CourseSidebar.tsx`.
- No database schema change unless persisting the template requires a new
  column; if so it will be a single additive column with existing tenant RLS.

## What I'd like to confirm
Persisting the text template per topic is the behaviour I assume you want
(each topic can look different). If you'd rather set it once per course and have
all topics inherit it, say so and I'll wire it at course level instead.
