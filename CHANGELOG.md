# Changelog

All notable changes to this project are listed here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.0] - 2026-12-25

### Added

- With two or more extensions of the family installed, one more Start menu entry, "Uninstall all Spotify lyrics extensions", removes them all at once (on macOS and Linux, `spotify-lyrics-uninstall-all.sh` in the Spicetify config folder). It goes away when only one is left.

### Changed

- The log of the repair task says whether the extensions really are in Spotify after a repair, and a repair that leaves them out is logged as failed.

## [0.1.0] - 2026-12-21

First public version, as a beta.

### Added

- Spicetify extension that adds translations to Spotify's own lyrics view:
  - the translation of every line, below it or side by side;
  - the translation of the word under the pointer, with other meanings and the translation of the whole line;
  - a click on a word jumps to that word in the song.
- Panel, from a button in the bottom bar or the profile menu: main switch, language of the translations (63 languages, the default following Spotify's), layout, sizes and alignment of the lyrics and of the translations, the hover box and the click on a word.
- Installer and uninstaller for Windows, macOS and Linux, shared with [Lyrics Color](https://github.com/LCP4CH3C0/spotify-lyrics-color) and [Audio Visualizer](https://github.com/LCP4CH3C0/spotify-lyrics-audiovisualizer). On Windows with the spotify.com version, a scheduled task puts the extension back after a Spotify update.
- Tests: the extension logic in Node, and live tests that drive the real Spotify on Windows.

### Fixed before release

- The word box stayed on screen when a panel or another extension's screen opened over the lyrics while the pointer rested on a word.
