# Fix embedded pictures after the privacy change, and make language preparation course-wide

## 1. Why the embedded pictures broke

Pictures attached to a topic (the Media tab, galleries, presenter media) were all switched over to the new private-file links and work.

Pictures **typed into the text** are different: when a picture is inserted into a topic's text, its address is written into the saved text itself. Those saved addresses are the old public ones. Checked against the live data: **28 topics contain such a picture address** and every one of them is the old public form, which the storage service now refuses — that is exactly the broken image in the screenshot. Good news: no expiring link was ever saved into text, so nothing in the database needs rewriting.

### The fix

One shared step that, just before text is shown, swaps any stored picture address in it for a fresh private link. It is applied everywhere topic text is displayed, so there is no module left behind:

- Topic editor (typing area and the live preview panel)
- Presenter — regular and canvas/cinematic
- Podcast view
- Slide/stage rendering and text templates
- Offline export and the saved-file viewer
- Content templates gallery

And at the moment of insertion, the editor stores the stable address (never a link with an expiry), so text saved from now on stays valid forever.

While the fresh link is being fetched, the picture shows a quiet placeholder rather than a broken icon, and a genuinely missing file shows a small "file unavailable" note instead of a broken box.

## 2. Sweep of every module

After the fix I will walk the whole app signed in — library, galleries, albums, topic editor, presenter regular, presenter canvas, podcast, archives, export — and confirm no picture, video, document or model fails to load, with the network log as evidence. Anything still pointing at the old public form gets fixed in this same pass.

Note on the errors currently in the log ("permission denied for function…"): those come from the app being read while **signed out**. Signed-in access is correctly granted — I verified the permissions directly. I will make those screens show a sign-in prompt instead of throwing errors.

## 3. Translation — how it should work, and why nothing happened

There is already a course-level "Prepare languages" screen. Two things stop it being useful today:

1. It prepares **one language at a time**, so it does not feel like "pick my languages and let it run".
2. Translation happens **on your own computer**, using the browser's built-in translator. It is free, but it exists only in **Chrome or Edge version 138 or newer, on a desktop**, and each language needs a one-time download. In any other browser the screen correctly says it cannot translate — which is most likely what you saw as "nothing is happening".

### What I will change

- **Pick many languages at once.** Tick the languages you want for the course, press Prepare, and they run one after another in the background while you keep working. A progress line shows language, topic, and how many remain.
- **Resumable and safe to interrupt.** Progress is saved per topic, so closing the dialog or the laptop simply pauses; pressing Prepare again continues where it stopped and never redoes finished work.
- **Automatic top-up.** When you later edit an English script, the affected topics are marked for review and re-prepared in the next run — you do not hunt for them.
- **Honest device message.** If your browser cannot translate, the screen says so in plain words and points to the two working routes: use Chrome/Edge on a desktop for preparation, or paste a translation in (one line per English line, which keeps the picture-per-sentence links correct).
- **Per-topic control stays** for fixing wording; course-wide becomes the normal way to work.
- Listeners only ever hear a language you have marked **Ready**, and what they hear is stored, so it plays offline and costs nothing per listen.

Voice is separate from text: the spoken voice comes from the device's installed voices. Where a language has no voice on the listener's device, the player will say so and offer the nearest available voice rather than silently reading it in English.

## Technical notes

- New `resolveHtmlMedia(html)` + `useMediaHtml(html)` in `src/lib/mediaUrl.ts` / `src/hooks/useSignedMediaUrl.ts`: parse `img`/`video`/`source` `src`, map through `storagePathFromUrl` → `signMediaUrls` (batched, cached), return rewritten HTML; synchronous first paint uses `cachedMediaUrl`.
- Applied at: `TopicEditor`, `LivePlaybackPreview`, `PresenterView`, `CinematicPresenter`, `StageSlide`/`TextTemplateStyle`, `PodcastView`, `ContentTemplatesGallery`, and `canvasExport.ts` (async sign before fetch/inline).
- `SimpleRichTextEditor.insertImage` and `TopicEditor` stage placement store `canonicalMediaUrl(url)`.
- `CourseLanguagesDialog`: multi-select language set, sequential queue with one translator per language, `AbortSignal` cancel, `refetch` between languages, existing `translationState` drives resume; per-topic `save` unchanged (tier-1 `mutate`).
- No schema changes, no RLS changes, no bucket changes, no AI/paid translation service.
