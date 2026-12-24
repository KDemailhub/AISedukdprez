## Confirmed understanding

- **Course Editor canvas mode:** keep it as an editor only. Do not add presenter rails or playback controls there.
- **Presenter regular mode:** keep current behavior: topic card/content plus all topic-attached presentation media in the bottom carousel.
- **Presenter cinematic/canvas mode:** add a proper right-side rail for navigation and make hotkeys mirror the rail exactly.
- **Podcast regular + canvas modes:** use **strict sentence links only**. Podcast must not show unrelated topic presentation media. Unlinked sentences show topic content/card; linked sentences show only the linked media.

## Plan

1. **Rework Presenter cinematic navigation into explicit slide/media actions**
   - Add named actions inside `CinematicPresenter`: start, previous frame/topic, next frame/topic, previous media, next media, end.
   - Treat topic/frame navigation and media navigation as separate actions instead of relying on “right arrow opens first media, then advances”.
   - Ensure frame/topic changes close the current media overlay, while media changes stay within only the active topic’s attached media.

2. **Restore/enhance the right-side rail in Presenter cinematic mode**
   - Put the rail on the right side/lower-right style, away from the main topic card.
   - Include controls for:
     - Start
     - Previous frame/topic
     - Next frame/topic
     - Previous media
     - Next media
     - End
     - Regular/Cinematic switch
     - Fullscreen
     - Exit
   - Keep existing useful tools: zoom, draw, laser, blank screen, pin, auto-advance/background if they still fit without clutter.
   - Add clear tooltips so each icon’s behavior is obvious.

3. **Align Presenter cinematic hotkeys with the rail**
   - `Home` = start
   - `End` = end
   - `ArrowUp` / `PageUp` = previous frame/topic
   - `ArrowDown` / `PageDown` = next frame/topic
   - `ArrowLeft` = previous media for the active topic
   - `ArrowRight` / `Space` = next media for the active topic
   - `Esc` = close media overlay first, then exit fullscreen/cinematic as currently expected
   - Keep draw/laser/blank/zoom hotkeys intact.

4. **Fix media overlay boundary behavior**
   - If there is no media, media controls should be disabled and hotkeys should do nothing for media.
   - If media is already at the first/last item, previous/next media should not unexpectedly jump slides unless the rail action is explicitly frame/topic navigation.
   - This avoids the current confusing behavior where media navigation and topic navigation blur together.

5. **Make Podcast regular display topic card/content plus only linked media**
   - Replace the current “empty media area” for unlinked sentences with the topic card/content view.
   - Keep a linked-media strip below, but populate it only from `sentence_media_links`, not all presentation media attached to the topic.
   - During playback: current sentence linked → show that linked media; current sentence unlinked → show topic card/content.

6. **Make Podcast canvas strict and cinematic**
   - Canvas mode remains driven by `CinematicPresenter` with chrome hidden.
   - Current sentence linked → zoom/cross-fade to the linked media only.
   - Current sentence unlinked → cross-fade back to the topic frame/card content.
   - Do not show general topic-attached media in podcast canvas unless that media is explicitly sentence-linked.

7. **Regression checks**
   - Verify Presenter regular still shows all attached presentation media.
   - Verify Presenter cinematic rail buttons and hotkeys perform the same actions.
   - Verify Podcast regular shows no unrelated topic media.
   - Verify Podcast canvas does not zoom to unrelated media and falls back to topic frame/card on unlinked speech.
   - Verify rotated/angulated frames still render in cinematic presenter.