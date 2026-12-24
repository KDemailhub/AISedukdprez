# Mobile compatibility pass for production readiness

## Where the app stands today

Confirmed by reading the code:

- Already phone-aware: Header (drawer menu), Course Editor shell, Media Library, Media Gallery, Presenter, Podcast, User Management, Topic Editor. These use the 768px mobile switch and drawer/sheet layouts.
- Partly phone-aware: Albums (detail/list adapt, slideshow does not), Media expanded view, Drawing tools (touch-driven, but the dock is sized for a big screen).
- Not phone-aware at all: Canvas slide builder, Cinematic (canvas) player chrome, Knowledge Base panel, Import/Export panel, Sentence-to-media linking list, Admin dashboard tables, 3D model viewer.
- Touch blockers found: the canvas builder moves frames with mouse-only events, so nothing can be dragged with a finger; picture-to-topic and tag-to-picture linking use desktop drag-and-drop, which does nothing on touch.

## Decisions being applied

- Phones: viewing, presenting and light editing (text, reordering, linking existing media). Free canvas layout stays a laptop/tablet job.
- Tablets: full experience, including canvas building, with finger-sized controls.
- First priority: Podcast, then Media Library/Gallery, then the rest.

## What will change

### 1. Podcast on a phone (first)
- Player controls, language picker and mode chip laid out for narrow portrait screens with finger-sized buttons.
- Canvas playback letterboxed to fit the screen instead of being cut off, in portrait and landscape.
- Tap-to-enlarge media sized to the viewport with a clear close target.
- Language and "prepare languages" dialogs become full-height sheets on phones.

### 2. Media Library and Gallery on a phone
- Tag and folder panels become sheets rather than fixed side columns.
- A touch alternative to every drag action: tagging pictures, moving to folders and adding to albums all get a tap-based "apply to selection" path. Desktop drag-and-drop keeps working exactly as now.
- Upload, bulk actions, comparison view and the album slideshow adapt to narrow screens.
- 3D model viewer gets finger orbit/zoom and the existing mobile size guard stays.

### 3. Presenter and drawing on a phone
- Drawing dock reflows to a compact bar; recording-area handle stays usable with a finger.
- Enlarged media, navigation and overlays respect safe areas and stay tappable.

### 4. Course Editor: light editing on a phone
- Topic text editing, topic/course reordering and linking existing media work by touch (reorder via tap "move up/down", not only drag).
- Sentence-to-media linking list becomes a stacked, tappable layout.
- Canvas builder shows a short, friendly notice on phones: "Slide layout needs a larger screen — open this on a tablet or computer." Everything else in the topic stays editable. On tablets the builder is fully enabled with larger handles and pinch-zoom/two-finger pan.

### 5. Admin, Users, Knowledge Base, Import/Export
- Tables become stacked cards on phones so nothing is clipped.
- Knowledge Base and Import/Export panels get sheet layouts and full-width buttons.

### 6. Safety and verification
- Every change is layout-and-input only; no data, permissions, backend or save logic is touched, so nothing can corrupt content.
- Desktop layouts stay byte-for-byte the same wherever mobile-only branches are added.
- Automated checks on phone, tablet and desktop sizes for each module, plus the existing full test suite and a production build.

## Plain-English impact

Nothing changes for anyone on a laptop. On a phone you will be able to listen to podcasts, browse and tag media, present, and do everyday text edits comfortably. Designing slide layouts by finger on a small phone stays off the table because the precision needed makes it error-prone; a tablet does the full job.

## Technical notes

- Continue using the existing 768px `useIsMobile` switch; add a tablet branch only where canvas gating needs it.
- Canvas builder: migrate mouse handlers to pointer events with `touch-action: none` on the stage, keeping mouse behaviour identical; add pinch-zoom/two-finger pan.
- Drag-and-drop: keep HTML5 DnD; add a parallel tap-selection path sharing the same mutation functions, so no write logic is duplicated.
- Respect `env(safe-area-inset-*)`, keep 44px minimum touch targets, avoid `100vh` in favour of dynamic viewport units in full-screen players.
