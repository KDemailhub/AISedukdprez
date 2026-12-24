# Make the editor tell the truth: device preview, guides, and clear cues

The video shows three real defects, not cosmetic ones. All three come from the
same root: the guide overlay and the device toggle are measuring the wrong box.

## What is actually broken

1. **The Laptop / Tablet / Phone toggle does nothing.** The writing area is
   still full width after picking Phone — the chip even says "previewing Phone
   · shown at 98%". The toggle stores a choice but no element is ever
   constrained to that device's width, so nothing reshapes and no guide changes.

2. **Guide labels overlap the content and the Podcast Script.** The overlay is
   drawn over a box that includes the formatting toolbar and is rendered with a
   CSS `zoom`, so the labels land outside the box: "Screen 1" sits over the
   status chips above, and "Scrolls in Presenter / Podcast" and "Mobile safe"
   land on top of the Podcast Script heading below.

3. **"Screen 1" is not screen 1.** The framed area includes the toolbar strip
   and uses a fixed 16:9 height regardless of the device you picked — so the
   line it draws is not where the presenter actually cuts off.

## What I will change

**A. Device toggle that visibly reshapes the page**

Picking a device constrains the writing area to that device's real proportions
and draws a thin device frame around it, so Phone looks like a phone and Laptop
looks like a laptop. The slide column keeps the course's slide format and is
scaled down to fit inside the frame — same photocopy behaviour as playback, so
what you see is what the audience sees. The toggle stays a lens: it never
changes saved content or the course format.

**B. Guides that measure the writing surface only**

- The frame is drawn over the editable area, excluding the toolbar.
- Screen height uses the selected device's aspect ratio, so switching to Phone
  immediately shows more screen boundaries — the honest answer to "will this
  scroll on a phone?".
- Labels move into reserved gutters (a small margin band around the writing
  area) so they can never sit on the content, the chips above, or the Podcast
  Script below. Reserved space means the Podcast Script gets pushed down, not
  covered.
- The overlay is measured in the same coordinate space as the scaled column, so
  the lines stay accurate at any zoom.

**C. One plain-language cue line, replacing the jargon chips**

Today there are three chips of technical text. They collapse into one readable
sentence that updates live, e.g.

```text
Fits 1 screen on Laptop · 2 screens on Phone — the rest scrolls during playback
```

with the format detail ("Comfortable, 736px column") moved to a hover tooltip
so it is available without shouting.

## How you will use it (the workflow this creates)

1. Pick the course's slide format once, when you start the course. Comfortable
   is right for most teaching decks.
2. Write the topic with the Laptop lens on — that is how it will look on a
   projector.
3. Before you finish, flip to Phone. If the cue line says more than one screen
   and you do not want scrolling, cut content or split the topic.
4. Free placement (the 16:9 stage) is for slides that must never scroll —
   it always fits exactly one screen on every device.

That is the whole mental model: one format per course, one lens while writing,
one sentence telling you what happens on playback. Nothing per-topic, nothing
that can drift out of sync.

## Technical notes

- `TopicEditor.tsx`: `columnHostRef` gets `maxWidth: deviceDef.width` and an
  aspect-ratio device frame; `editorScale` measures against that host, and
  drops the `zoom` in favour of a `transform: scale` wrapper with a matching
  height reservation so following sections lay out correctly.
- `StageGuides.tsx`: takes a new `ratio` prop (from `PREVIEW_DEVICES`) instead
  of hardcoded 16:9, targets the editable surface rather than the padded card,
  and reports per-device screen counts; labels render inside reserved gutters.
- The mobile-safe band becomes redundant once the Phone lens exists and is
  removed to reduce noise.
- No schema change, no change to stored topic HTML, no change to playback code.
- Verification: typecheck, build, and a browser pass switching Laptop/Tablet/
  Phone on a topic with podcast mode on, confirming no overlap and that the
  screen count matches Presenter at the same size.
