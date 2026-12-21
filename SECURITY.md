# Security and transparency

This extension changes how an app on your computer looks, sends text to a translation service, and its installer runs commands for you. This page lists what it touches and what it sends, so you can check before trusting it.

| File | What to look for |
|---|---|
| `extension/lyricsStudy.js` | The code that runs inside Spotify |
| `scripts/install.ps1`, `scripts/install.sh` | The installers, Windows and macOS/Linux |
| `scripts/uninstall.ps1`, `scripts/uninstall.sh` | The uninstallers |
| `scripts/repair.ps1` | Windows, spotify.com version: re-applies Spicetify after a Spotify update, from a scheduled task at logon |

The installer, uninstaller and repair script are the same files as in [Lyrics Color](https://github.com/LCP4CH3C0/spotify-lyrics-color), word for word, except for a short "product" block at the top that names this extension. What they change, step by step, is in the [SECURITY.md of Lyrics Color](https://github.com/LCP4CH3C0/spotify-lyrics-color/blob/main/SECURITY.md#what-the-installer-does); here they install `lyricsStudy.js` instead of `lyricsColor.js`, and the Start menu entry is "Uninstall Lyrics Study".

## What the extension sends

While the main switch in its panel is on and the lyrics are showing:

- **The text of the lyrics lines on screen goes to Google Translate**, a group of lines per request, to show their translations.
- **Each word you rest the pointer on goes to Google Translate**, once per word, while "Translate the word under the pointer" is on.

The address is `https://translate.googleapis.com/translate_a/single?client=gtx`, with the text, `sl=auto` (detect the language) and the language you chose. It is an unofficial endpoint that needs no key, and Google sees your IP address, as with any request. Nothing else goes to Google: no account data, no track or artist names as such, no listening history, no identifier of you. Translations are kept in memory only and are gone when Spotify closes.

While "Click a word to jump to it" is on, it also asks **Spotify itself**, once per track, for its analysis of the track that is playing, through Spicetify, the way the app's other requests go.

With the main switch off, it sends nothing.

## What the extension does inside Spotify

- Reads the lyrics lines Spotify draws, and two properties (`text`, `start`) of the component that draws each line.
- Marks the hovered word with the CSS highlight API, and shows translations with a stylesheet and an attribute on the element that holds each line's text. It does not wrap, insert or replace anything inside the lyrics.
- Adds a button to the bottom bar and an item to the profile menu, which open its panel.
- Saves its settings in Spotify's local storage, under `lyrics-study:settings`.

It does not read or change anything outside the lyrics view, does not touch your account, playlists or other extensions, and runs no code from the network.

## Reporting a problem

Open an issue in this repository. If it is something that should not be public yet, say so in the issue without the details and a private channel will be arranged.
