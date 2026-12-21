# Lyrics Study

A Spicetify extension of the same family as [Lyrics Color](https://github.com/LCP4CH3C0/spotify-lyrics-color), and separate from it. It turns Spotify's own lyrics view into a study aid for people learning the language of a song.

**Status: beta.** It works; it is new, and the details may still change. To install it, see the [README](../README.md#install-on-windows).

## What it does

| Feature | How to use it |
|---|---|
| Word translation | Rest the pointer on a word of the lyrics. A box shows the word, its translation, other meanings, and the translation of the whole line. |
| Jump to a word | Click a word. The song jumps to that word instead of the start of the line. |
| Line translations | Every line shows its translation in smaller type: underneath it, or beside it. |

## The panel

The button with two letters in the bottom bar, next to the Lyrics Color droplet, opens the panel. So does the profile menu (top right) > "Lyrics Study". Either one shows the lyrics first when they are not already showing, the way Lyrics Color does. Changes apply at once and are saved on the device, under the key `lyrics-study:settings`.

| Setting | What it does |
|---|---|
| Lyrics Study | The main switch. Off leaves the lyrics exactly as Spotify shows them and sends nothing. |
| Translate into | The language of the translations. The first entry follows the language Spotify is set to, and is what a fresh install uses. The others are the 63 languages the Spotify app itself can be set to, each named in its own language. Google Translate knows many more; they are left out to keep the list short. |
| Line translations | Off, below the line (the default), or side by side. Side by side puts a thin line down the middle of the page, the lyrics to the left of it and each translation to the right of its line. It needs at least 260 pixels for the translations; in a narrow window, and in the side panel, the translation goes below the line instead. |
| Lyrics size | Small, medium or large: 0.75, 1 or 1.25 of the size Spotify gives the lyrics. Medium leaves them as they are. Smaller lyrics wrap less, which helps side by side. |
| Translation size | How big the translations are next to the lyrics as shown: small, medium or large (0.5, 0.75 or 1 of their size). Large is the size of the lyrics. Spotify's zoom makes everything bigger together; these two change the lyrics and the translations each on its own. |
| Lyrics alignment, Translation alignment | Left, center or right, each on its own. Left is how Spotify shows the lyrics. Side by side, right-aligned lyrics with left-aligned translations meet at the dividing line. |
| Translate the word under the pointer | The box on hover. |
| Restore defaults | At the bottom, next to the version. Asks for a second click, then puts every setting back. |
| Click a word to jump to it | Off, a click always goes to the start of the line, as in Spotify. |

## It uses the network

Lyrics Color makes no network requests. **This extension does**, and that is why it is a separate file:

- The text of the lyrics on screen is sent to Google Translate, a group of lines per request.
- Each word you rest the pointer on is sent to Google Translate, once per word.

Nothing else is sent to Google: no account data, no track identifiers, no listening history.

While "Click a word to jump to it" is on, the extension also asks **Spotify itself**, once per track, for its analysis of the track that is playing (where each sound starts). That goes through Spicetify to Spotify's own servers, the way the app's other requests do, and nowhere else. Translations are kept in memory only and are gone when Spotify closes.

The endpoint (`translate.googleapis.com/translate_a/single?client=gtx`) is unofficial and needs no key. Google may limit it or change it without notice. It was chosen to test the idea, not as a final choice.

## How it works

- **No changes to Spotify's elements.** The word under the pointer is found from the pointer position (`caretRangeFromPoint`). The hovered word is marked with the CSS highlight API. The line translations are drawn by a stylesheet from an attribute that the extension sets on the element holding the line's text. Nothing is wrapped, inserted or replaced inside the lyrics.
- **Lines drawn anew keep their translation.** Spotify builds a new element for a line when it becomes the current line and when it stops being it. The extension watches the list of lines and puts the translation back on the new element before the page is painted. Without that, those two lines lost their translation for up to half a second on every line change.
- **Side by side is two columns per line.** The first column is as wide as the line always was, so the lyrics wrap exactly as before. The translation hangs out of a second column with no width of its own. A row is as tall as the taller of the two, so a long translation makes its line taller and never runs into the next one.
- **The dividing line is the reference.** It stands in the middle of the part of the page the lyrics have (the nearest element that clips or scrolls). Spotify's lyrics column is much wider than the text in it, so the text itself is measured: the longest line of the lyrics ends 24 pixels left of the dividing line, and the translations start 24 pixels right of it. The translations get the same width as the lyrics (never less than 260 pixels, never more than the page has), so the two sides mirror each other: centered lyrics and centered translations sit at the same distance from the line. To get there, every line of the list, translated or not, is moved sideways by the same amount with a CSS transform, so Spotify's own layout, wrapping and scrolling are untouched. Lyrics too wide to end at the middle are moved left as far as a 24 pixel margin allows, and the dividing line then stands right of the middle.
- **The dividing line is one line.** It is drawn as the background of the list of lines, so it runs the whole length of the lyrics, is not broken between lines and does not fade with the lines already sung. (The element that scrolls would be the natural place, but Spotify covers it with the background of the lyrics, and a line drawn there is never seen. That was tried.)
- **Cut-off words are looked up whole.** Lyrics write "'cause", "'til", "'em". On its own the short form is another word, and the translator gets it wrong with or without the apostrophe ("'cause" comes back as "causa", a reason). For a short list of such English words, the full word is translated and the box says so: `'Cause (because) → porque`. This only happens when the apostrophe is there in the lyrics.
- **Line timing comes from the page.** Each line Spotify draws knows when it starts. The extension reads that from the component that drew the line, so it asks Spotify's servers for nothing.
- **Word timing is an estimate.** Spotify has timing per line only, not per word. This is not the app throwing it away: asked directly (`color-lyrics/v2`, December 2026, Spotify 1.3.14), Spotify's lyrics service answers `LINE_SYNCED` with an empty `syllables` list for every line, for each of five popular English songs tried (lyrics from Musixmatch). `tests/live/live.test.mjs` asks again for its test song on every run. The moment of a word is guessed by assuming the line is sung at an even pace, counted in syllables (a rough count: the groups of vowels of each word): about 300 ms per syllable, never past the start of the next line, and 250 ms early on purpose. Words in brackets at the end of a line, "(ooh)", are backing vocals and are left out of the count. It is wrong when the singer holds a note or pauses in the middle of a line.
- **The jump lands on a sound.** Spotify has an analysis of every track that says when each sound starts: a note, a drum hit, a syllable. When it is available, the guess is moved to the sound that most clearly starts within a quarter of a second of it, and the jump lands 60 ms before that sound. The analysis is of the whole mix, not of the voice, so the sound may be a drum: this sharpens the guess without making it exact. Without the analysis, the estimate alone is used.
- **Clicks that are left alone.** The first word of a line, the empty part of a line, and lyrics without timing all go to Spotify's own handler, which seeks to the start of the line as always. So do clicks with Ctrl, Shift or Alt held.
- **Spotify's own translations win.** For some songs Spotify has a translation from its lyrics provider and shows it under the line. Where that is on, this extension adds nothing under that line.

## Working on it (Windows)

1. Double-click `scripts\dev-apply.cmd`. It copies `extension/lyricsStudy.js` from this folder into Spicetify, enables it and applies. Spotify restarts.
2. Play a song with time-synced lyrics in a language other than the one Spotify is set to, and open the lyrics.

Run the same file again after each change to `extension/lyricsStudy.js`. Running it with the argument `remove` takes the extension out. `node tests/lyrics-study.test.js` checks the logic without Spotify; `tests/live/run-live.ps1` drives the real Spotify (see the [testing notes of Lyrics Color](https://github.com/LCP4CH3C0/spotify-lyrics-color/blob/main/docs/TESTING.md#level-3-live-automated-tests-windows)).

## Checklist

Seen working in Spotify 1.3.13 on Windows so far: the panel, the translations below and side by side. The rest is still to be checked there. `node tests/lyrics-study.test.js` covers the logic and runs the whole extension against a fake page, which says nothing about Spotify's real page or about how anything looks.

- [ ] The button appears in the bottom bar next to the droplet, and its icon reads as "translate".
- [ ] The panel opens, and every setting takes effect at once and survives a restart.
- [ ] Choosing another language replaces the translations on screen.
- [ ] Side by side: the translations sit to the right of the lines, lined up with the first line of each, and nothing is cut off at the right edge.
- [ ] Side by side: one unbroken line stands in the middle of the page, with the same space between it and the longest line of the lyrics as between it and the translations.
- [ ] Side by side: it stays in the middle when the window is resized and when the side panels open or close.
- [ ] Translation size: each choice changes the translations and nothing else; large really is the size of the lyrics.
- [ ] The button in the bottom bar is green with a dot under it while the translations are on, and plain when they are off.
- [ ] The panel reads like the Lyrics Color panel: titled parts between thin lines, every setting on one row with its control on the right, version and "Restore defaults" at the bottom.
- [ ] Lyrics size: small and large change the lyrics, the translations follow in proportion, and the current line still scrolls into view.
- [ ] Side by side with both alignments centered: lyrics and translations sit at the same distance from the dividing line, with the same margin at both edges of the page.
- [ ] Alignment: each of the two changes its own text, below and side by side, and side by side the dividing line stays between the texts.
- [ ] Clicking a word lands closer to it than before the jump used the sounds of the track.
- [ ] Side by side: the "Sync" button and the scrolling to the current line still work.
- [ ] Resting on "'Cause" shows `'Cause (because)` and a translation of "because".
- [ ] Side by side: the lyrics on the left wrap exactly as they do with the setting off.
- [ ] Side by side in a narrow window, and in the side panel: the translations go below.
- [ ] Translations appear under the lines a moment after the lyrics open.
- [ ] They follow the song: the next track shows its own translations, with none left over.
- [ ] The current line still scrolls into the middle of the view (the lines are taller now).
- [ ] Resting on a word marks it and shows the box; moving away hides both.
- [ ] The box stays inside the window near the edges, and hides on scroll.
- [ ] Clicking a word in the middle of a line jumps to about that word, a little early.
- [ ] Clicking the first word, or beside the text, jumps to the start of the line.
- [ ] Lyrics without timing: clicking does nothing new.
- [ ] Fullscreen lyrics and the lyrics in the side panel behave the same.
- [ ] Lyrics Color still works, and its colors apply to the translations.
- [ ] Switching "Lyrics Study" off removes the translations, the box and the word jump.

## What already exists

Looked up in December 2026, from store listings and announcements, not by trying each one:

- **Spotify itself** shows translations under the lines, for the songs where its lyrics provider has one, and nowhere else. It has no word translation, no jump to a word and no side by side view.
- **Browser extensions for the web player** already do much of this: translated lines, two-language lyrics and a dictionary on hover.
- **For the desktop app**, through Spicetify, the search found nothing equivalent. That, and jumping to a word, is what this extension adds.

## Not built yet

- Songs Spotify has no lyrics for show nothing to translate. Fetching the lyrics from another source on the internet is an idea for a later task; it has not been looked into.

## Known limits

- Languages written without spaces (Japanese, Chinese, Thai) are not split into words.
- A single word is translated without its sentence, so it gets the most common meaning, not the one it has in the line. Idioms and phrasal verbs come out wrong, and so do words that mean something else when sung: "Cause" written without its apostrophe is translated as "a reason", not as "because". The line translation in the same box gives the context, and is the one to trust when the two disagree.
- Machine translation of lyrics is rough. It is for understanding, not for quoting. Each line is translated on its own, without knowing who is singing to whom. English drops the subject where other languages cannot: "Stop breathing, if I don't see you anymore" means "I stop breathing", and comes back as an order, "Pare de respirar". A translator that reads the whole song would do better; this endpoint does not.
- It depends on two details of Spotify's page that can change with an update: the class name of the line text, and the properties (`text`, `start`) of the component that draws a line. If either changes, the feature that needs it stops and Spotify behaves as usual.
