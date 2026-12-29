# Notice

Underglow began as a remake of **iBaila** (by YoMilly, https://aestheticmac.com/ibaila). It was made by a licensed
owner of iBaila, with the creator's permission to recreate and modify it, and is published with their permission. It is a separate app:
YoMilly doesn't make or support it.

## Taken from iBaila 1.15.3 for Windows

These are iBaila's own pages and helpers. They were changed only to give each page a Content-Security-Policy, call
it "Underglow", and make the edits listed under each one.

| Where | What | Changed |
|---|---|---|
| `src/light/` (not `package.json`) | the edge light: pages, engine, shaders, audio meter, tray-icon drawing | The audio meter also tells the notch how loud the music is |
| `src/desktop/` | the glass desktop player, its lyrics, search and lists | The volume slider acts while it's dragged. Underglow's own designs and lyric styles are added (below) |
| `src/panel/`, `src/clock/` | the playlist panel and the desktop clock | Both tell where they were grabbed, for dragging. The panel moves its rows up as the queue moves on |
| `src/wallpaper/`, `src/videos/` | the live wallpaper and "Your Videos" | — |
| `src/settings/` | the settings window | Underglow's name. The browser-extension row and "Check for Updates" are taken out. A Design row picks the player's design, and Underglow's own parts have their pages |
| `src/lightpicker/`, `src/lyricpicker/` | the look pickers | Only the free lyric looks and Underglow's own are offered |
| `src/effects/` | the sound-effects panel | — |
| `src/artist/` | the artist page | — |
| `src/chooser/` | "Music is playing in two places" | — |
| `src/player/` | the hidden player for your own songs | — |
| `src/lyricsearch/` | "Search for lyrics" | Its words say LRCLIB, not Genius |
| `src/curtain/` | Clear the Desk's curtain | The inline script moved to `curtain.js` |
| `src/stickermaker/`, `src/shared/` | the sticker cutter and shared page code | — |
| `src/i18n/` | the translations (9 languages) | — |
| `src/helpers/smtc.ps1` | reads what Windows says is playing | A maximized window no longer counts as full screen while the taskbar is away |
| `src/helpers/spotify-agent.ps1` | presses Play in the Spotify app (UI Automation) | Also loads Underglow's own `spotify-library.ps1`. The app-volume part is taken out: Underglow's own `volume.ps1` does that |
| `src/helpers/loopback.ps1` | hears one app's sound (Windows process loopback) | — |
| `src/helpers/effects.ps1` | the sound effects (an audio-processing object on the music app) | Its "turned down" marker lives in `%APPDATA%\Underglow` |
| `src/helpers/desktop-layer.ps1` | puts the wallpaper behind the desktop icons | — |

## Third-party parts that came with iBaila

- `src/models/u2netp.onnx`: U²-Net (small), by Xuebin Qin et al. [Apache License 2.0](licenses/u2net.txt). It cuts out stickers.
- `src/vendor/ort/`: ONNX Runtime Web, by Microsoft. [MIT License](licenses/onnxruntime.txt). It runs the model in the page.

## Third-party parts Underglow adds

- [electron-updater](https://github.com/electron-userland/electron-builder) and the packages it needs: MIT License (one or two ISC, BlueOak or
  Python-2.0). It downloads and installs new versions.

## Underglow's own

Everything in `src/main/` is new, and so are `src/helpers/run.ps1`, `src/helpers/spotify-library.ps1` (reads and plays
the user's playlists), `src/helpers/volume.ps1`, `src/helpers/shell.ps1`, `src/helpers/tray.ps1`, `src/stickers/`, `src/cornerlyrics/` (lyrics over apps) and `src/switcher/` (the playlist switcher).

Underglow also has its own player designs and lyric styles. They were written for Underglow from scratch, on the same page API
as the free Albums player and the free lyric styles. No code, artwork, names or ideas were taken from the paid packs,
and their files were never opened:

- **Player designs**: Turntable (`src/desktop/players/turntable.*`) and Cassette (`src/desktop/players/cassette.*`),
  with the keys they share in `src/desktop/players/underglow-kit.*`.
- **Lyric styles**: Split-Flap, Orbit and Dot Matrix (`src/desktop/underglowlyrics.js`).
- **Headlines widget**: the page in `src/news/`, fed by `src/main/news.js` and `src/main/newsfeeds.js`. iBaila has
  nothing like it.
- **Weather, Calendar, Scores, Your Listening, Visualizer, System and Focus Timer widgets**: the pages in
  `src/widgets/`, fed by `src/main/underglowwidget.js` and one file each in `src/main/` (`weather.js`, `calendar.js` with
  its calendar reader `ical.js`, `scores.js`, `listening.js`, `visualizer.js`, `system.js`, `focus.js`), and the
  helper `src/helpers/underglow-stats.ps1`. iBaila has nothing like them.

Underglow also gets its data in its own ways:

- **Lyrics**: from LRCLIB (lrclib.net), not Genius. Lyrics picked by hand are remembered in `lyrics-picks.json`.
- **Artist pages**: from Deezer's public API and Wikipedia's summary API. iBaila read Apple Music's web pages for
  these; Underglow doesn't.
- **Albums, songs, search and wallpaper clips**: from Apple's iTunes Search API.
- **Headlines**: from the news sites' own public RSS and Atom feeds, any feed you add, and a Google News search
  (news.google.com/rss) for each topic you add.
- **Weather**: from Open-Meteo (open-meteo.com), for the city you pick. Underglow never works out where the PC is.
- **Calendar**: from the private iCal links you add, read straight from the calendar's own server.
- **Scores**: from ESPN's public scoreboard data (site.api.espn.com), logos included.
- **Your Listening, System, Visualizer and Focus Timer**: nothing from the web. Your listening is counted by Underglow
  and kept in `listening.json`; the PC's load comes from Windows itself.

None of the sources above need an account or key. Each is sent only what it is looking for (a song, album or artist name, a
headlines topic, a city's place, a team), with Underglow's own user-agent. The headlines' words are shown as plain text,
and only their links to web pages are opened. A calendar's private link lets anyone who has it see that calendar:
Underglow keeps it only in `settings.json` and never writes it to its log (only the server's name).

The notch, top bar, dock, launchpad and tray menu (`src/notch/`, `src/bar/`, `src/dock/`, `src/launchpad/`, `src/tray/`) are
Underglow's own too. NotchNook and MyDockFinder gave the idea of a notch and a dock on Windows; none of their code or artwork was used.

- **Claude**: sessions are read from the files Claude Code keeps on the PC. The notch's chat runs the user's own, unmodified Claude
  Code with whichever sign-in they gave it, so what is typed there goes to Anthropic. Underglow never sees that sign-in, and doesn't
  come with Claude Code. Anthropic neither makes nor endorses Underglow.

## Left out on purpose

| What | Why |
|---|---|
| iBaila's license code and `license.bin` | Not Underglow's to copy, and Underglow needs none |
| The paid Lyrical iBaila and Stylish iBaila packs | Paid add-ons. Never unlock or copy them |
| Spotify control through its debugging port | iBaila restarts Spotify with `--remote-debugging-port=47825`. That port has no password, so any program on the PC could take over the Spotify app. Underglow presses Spotify's buttons through UI Automation instead |
| Reading music.apple.com's pages | Scraping. The public APIs above are used instead |
| The browser extension | Its local WebSocket would need a pairing secret, and iBaila's extension ID and key belong to iBaila |
| The welcome window and iBaila's own updates | Underglow has its own updates, from its own releases |

## Using this code

Underglow is published with the permission of iBaila's creator, YoMilly. iBaila's name, pages and helpers are still theirs, and that
permission is for Underglow; it doesn't pass on to other projects. There is no open-source license on this repo: you're welcome to
install Underglow, use it and read the code, but please ask before reusing it in something of your own. The third-party parts keep their own
licenses, in [`licenses/`](licenses).
