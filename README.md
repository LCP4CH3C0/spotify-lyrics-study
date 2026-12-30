# Lyrics Study for Spotify

Study a language with the songs you listen to. A small open-source extension for the Spotify desktop app that turns Spotify's own lyrics view into a study aid:

- **the translation of every line**, under it or side by side;
- **the translation of the word under the pointer**, with other meanings and the translation of the whole line;
- **a click on a word jumps to it** in the song, to hear it again.

**Status: beta.** It works, but it is new: please [report](https://github.com/LCP4CH3C0/spotify-lyrics-study/issues) what goes wrong.

> **It uses the network.** While it is on and the lyrics are open, the lyrics lines on screen and each word you rest the pointer on are sent to Google Translate. Nothing else: no account data, no track identifiers, no listening history. It can be switched off in its panel. [Details](docs/LYRICS-STUDY.md#it-uses-the-network)

Part of a family of Spotify extensions, each in its own repository, that can be installed alone or together:

- [Lyrics Color](https://github.com/LCP4CH3C0/spotify-lyrics-color): your own colors for the lyrics view.
- **Lyrics Study** (this one).
- [Audio Visualizer](https://github.com/LCP4CH3C0/spotify-lyrics-audiovisualizer): columns that move with the song.
- [spotify-lyrics-suite](https://github.com/LCP4CH3C0/spotify-lyrics-suite): the three at once.

## Install on Windows

1. Install Spotify from [spotify.com/download](https://www.spotify.com/download) (recommended) or from the [Microsoft Store](https://apps.microsoft.com/detail/9ncbcszsjrsb). Open it and log in at least once.
2. [Download `install-spotify-lyrics-study.cmd`](https://github.com/LCP4CH3C0/spotify-lyrics-study/releases/latest/download/install-spotify-lyrics-study.cmd). If the browser asks, choose to keep the file.
3. Unblock it: right-click the file > **Properties** > tick **Unblock** at the bottom of the General tab > **OK**.
4. Double-click `install-spotify-lyrics-study.cmd`.

Spotify restarts with a button with two letters in the bottom bar. Play a song with time-synced lyrics, open the lyrics, and the translations appear. The button opens the panel, where you choose the language of the translations (by default, the language Spotify is set to).

**Why step 3?** Windows marks every file downloaded from the internet and does not run a marked script; with Smart App Control on, a double-click only says the file was blocked. "Unblock" removes the mark from this one file and changes nothing else. The file is about ten lines long, so you can read it in Notepad first: it fetches the rest of the installer from this repository.

**One command**, instead of steps 2 to 4, in a normal PowerShell window (not "Run as administrator"):

```powershell
iwr -useb https://raw.githubusercontent.com/LCP4CH3C0/spotify-lyrics-study/main/scripts/install.ps1 | iex
```

The installer is the one [Lyrics Color](https://github.com/LCP4CH3C0/spotify-lyrics-color) uses: it installs [Spicetify](https://spicetify.app) if you do not have it, copies the extension and patches Spotify. On the spotify.com version it also registers a scheduled task that puts the extension back after a Spotify update; on the Microsoft Store version, open Spotify through the "Spotify (Spicetify)" shortcut it creates. It never asks for administrator rights. [SECURITY.md](SECURITY.md) lists everything it changes.

**macOS and Linux:** `bash scripts/install.sh` from a clone, without `sudo`. Not yet checked on a real Mac or Linux machine.

## Uninstall

Open the Start menu and choose **"Uninstall Lyrics Study"**, or double-click `uninstall-spotify-lyrics-study.cmd` from a clone. On macOS and Linux, run `lyrics-study-uninstall.sh` from the Spicetify config folder. The other extensions of the family, if you have them, keep working. **"Uninstall all Spotify lyrics extensions"**, there when you have two or more, removes them all at once. Your settings stay inside Spotify, under `lyrics-study:settings`; "Restore defaults" in the panel erases them.

## How it works, and its limits

See [docs/LYRICS-STUDY.md](docs/LYRICS-STUDY.md): every setting of the panel, what it sends, how it finds the words without changing Spotify's page, and what it gets wrong. In short: machine translation of lyrics is rough, a single word is translated without its sentence, and languages written without spaces (Japanese, Chinese, Thai) are not split into words.

## Disclaimer

This project is not affiliated with or endorsed by Spotify or Google. It relies on [Spicetify](https://github.com/spicetify/cli), which modifies the local Spotify client files, and on an unofficial Google Translate endpoint that Google may limit or change. Use it at your own risk. `spicetify restore` or reinstalling Spotify brings back the original files.

## License

MIT. See [LICENSE](LICENSE).
