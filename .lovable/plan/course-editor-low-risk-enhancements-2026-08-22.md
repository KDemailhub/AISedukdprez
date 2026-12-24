# Course Editor — low-risk enhancements

A set of additive improvements to the editor. None of them change data model, RLS, presenter/podcast rendering, or the existing rich-text behaviour — each is opt-in UI or a small hook on top of what already exists.

## Tier 1 — quick wins (recommended first)

1. **Save status + word/read-time chip**
   Small header chip: "Saved / Saving… / Unsaved (offline queued)" plus word count and estimated speaking time (words ÷ 150 wpm). Uses the existing debounce-save state, so no new writes.

2. **Editor keyboard shortcuts**
   Ctrl/Cmd+S (force save), Ctrl+Enter (next topic), Alt+↑/↓ (reorder current topic), Ctrl+D (duplicate topic). Bound only while the editor pane has focus, so Presenter hotkeys stay untouched.

3. **Duplicate topic**
   "Duplicate" in the topic row menu — copies title, content, card background, and media links into a new draft placed right after the original. Reuses the existing add-topic + link paths, so it works offline too.

4. **Topic search / quick jump inside the course**
   Ctrl+K palette listing topics of the current course by title and content snippet; Enter jumps to it. Read-only over already-loaded data.

5. **Sticky formatting toolbar**
   The rich-text toolbar sticks to the top of the editing area when scrolling long topics, instead of scrolling out of view.

## Tier 2 — authoring quality

6. **Content health hints (non-blocking)**
   Inline badges when a topic looks presentation-unfriendly: no media linked, very long paragraph (>120 words) that will overflow a slide, empty content, missing title. Purely advisory, dismissible.

7. **Slide-fit preview toggle**
   A "Fits on slide?" toggle that renders the topic content inside a 16:9 frame at presenter typography, showing an overflow warning line. Reuses the existing safe-area guide logic in the canvas editor.

8. **Paste cleanup**
   On paste from Word/Docs, strip class/style noise but keep bold/italic/lists/colour — reduces the odd stray markup that currently reaches the presenter.

9. **Bulk topic actions in the sidebar**
   Multi-select topics to publish/unpublish, move to another course, or archive in one go. Uses existing update paths per row (serial, offline-safe).

10. **Per-topic notes field (speaker notes)**
    Optional private notes shown only in the editor, never in Presenter/Podcast/offline export. Needs one nullable text column.

## Tier 3 — bigger, only if you want them

11. **Section headers / grouping** for long courses (a topic flagged as a divider).
12. **Reusable content snippets** — save a formatted block once, insert into any topic.
13. **Side-by-side revision diff** in the existing history dialog (currently preview-only text).

## Technical notes

- Items 1–9 and 11–13 need no schema change; item 10 adds one nullable `topics.notes` column with the standard grants/RLS already used for topics.
- Duplicate/bulk actions route through the existing hooks (`useCourses`, `useMedia`) so the offline outbox and undo/redo history keep working.
- Shortcuts register on the editor container, not `window`, to avoid clashing with Presenter, Podcast, and the drawing canvas hotkeys.
- No changes to `SimpleRichTextEditor`'s contentEditable model beyond the paste sanitiser and sticky toolbar wrapper.

## Suggested first batch

Items 1, 2, 3, 4, 5 — one pass, all additive, immediately useful.
