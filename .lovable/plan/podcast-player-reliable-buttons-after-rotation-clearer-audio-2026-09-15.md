# Podcast player: reliable buttons after rotation, clearer audio options, and a "getting ready" indicator

Three things, all inside the podcast player. No change to courses, topics, translations, media or permissions.

## 1. Buttons after rotating the phone

It is not your mistake — there is a real reason this happens.

The control bar hides itself after 3 seconds of no activity by sliding down out of view, but it stays "tappable" the whole time and its slide takes a fraction of a second. When you rotate the phone, the bar is re-measured and re-positioned while it may also be mid-slide, so a tap can land where a button *used to be*. The first tap also counts as "wake the controls up", so it often only brings the bar back instead of pressing anything.

What will change:
- While the bar is hidden or sliding, it stops accepting taps entirely. The first tap simply brings the controls back; the next tap presses the button you see. No more "I tapped play and nothing happened, or the wrong thing happened".
- On rotation the player re-measures itself and shows the controls immediately, so you are never left tapping a moving target.
- Buttons keep a minimum finger-sized tap area in both portrait and landscape, and the bar wraps to two rows instead of squeezing when the screen is narrow.

Effect: on a computer nothing looks or behaves differently. On a phone, taps become predictable after every rotation.

Important: this fix only changes when the control bar accepts a tap and how it is measured. Playback itself, the slide/media display, language handling and every existing button action stay exactly as they are — audio never stops, restarts or changes because of a rotation.

## 2. "Audio track" becomes "Audio options"

Renamed and re-grouped so it reads like a normal media player:

- **Voice style** — System default / Male / Female (only the ones the device actually offers appear).
- **Accent** — listed when the device has more than one for the chosen language (for example UK and US English), shown as friendly labels, never engine names.
- A quiet line under the group: *"Leave these on system default and your device picks the best available audio automatically."*
- If the device offers no choice at all, the group shows a single calm line saying the system default will be used, instead of a dropdown with one meaningless entry.

Nothing in the wording hints at how the audio is produced.

Trade-off you should know: male/female is worked out from the names the device reports, and a few devices name their audio in ways nobody can classify. Those simply stay under "System default" rather than being guessed wrong.

## 3. A gentle "preparing" indicator

While the player is starting, switching language or recovering, a subtle indicator appears — a small pulsing dot with the phrase "Preparing topic…" — and the transport buttons are visibly dimmed and inactive for that moment. As soon as playback begins they light up again.

This uses the status the player already tracks, so it is honest — it never shows a spinner when nothing is happening, and it can never get stuck: if preparation does not complete within a few seconds the controls re-enable themselves and the status says what went wrong.

Effect: no more tapping around wondering whether anything is happening.

## Technical notes

- `useAutoHideChrome`: add an `interactive` flag (false while hidden and during the slide transition) and an `orientationchange` / `visualViewport` resize listener that calls `reveal()` and forces re-measure. Existing pinned behaviour unchanged.
- `PodcastView.tsx`: apply `pointer-events-none` to the transport wrapper when not interactive; move `chromeH` measurement into a ResizeObserver with a correct dependency array (currently re-subscribes every render) plus an orientation-triggered re-measure; wrap the control row.
- Settings sheet: replace the single "Audio track" select with an "Audio options" group — voice style (using the existing `isLikelyMale` / female heuristics in `useTTS.ts`, promoted to a shared classifier), accent select derived from the regional tags present in `getVoicesForLanguage`, both resolving to the existing `voiceIndex` so the playback path is untouched.
- Busy state derives from `tts.status` (`starting` | `switching` | `recovering`) with a safety timeout; disabled styling only — handlers stay mounted.
- Tests: voice-classification unit tests, and a chrome-interactivity test asserting no taps register while hidden.
