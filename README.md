# Underglow

A desktop that moves with your music: whatever plays on Windows (Spotify, Apple Music, YouTube Music in a browser,
your own song files). This is a personal remake of iBaila; see [NOTICE.md](NOTICE.md) for what came from it and
what was left out.

- **Edge light**: light around the screen edges that moves with the beat, in 22 looks.
- **Desktop player**: a glass player above the desktop icons, with synced lyrics, album shelves, search and artist
  pages. It comes in three designs: Albums, plus Underglow's own **Turntable** (the song's record spinning, its tonearm
  following the song) and **Cassette** (a tape with the song written on its label, its reels winding as it plays).
- **Lyric styles**: the free ones plus Underglow's own **Split-Flap** (a departures board), **Orbit** (words riding a
  ring) and **Dot Matrix** (a sign of little lamps).
- **Playlist panel**: "Continue Playing", a mix of the playing artist and the artists featured on the song. It can
  also show the **Queue** (what Spotify plays next) or a folder of your own songs.
- **Notch**: a black shape at the top middle of the screen with the song's cover and beat, a running timer, and Claude
  Code at work. Point at it and it opens: a player with volume, the weather, your next event and the focus timer; a
  **shelf** to drop files on and drag them out of; **notes** and to-dos; **sound** outputs and each app's volume; and
  your **Claude Code** sessions with their step and progress, a chat with Claude right there (through your own Claude Code and plan), with a word when one finishes or needs you (read from the files Claude Code keeps on
  this PC, sent nowhere).
- **Top bar** (off to begin with): the PC's menu, the app in front and its windows; weather, the system tray's icons, Bluetooth, network,
  sound (scroll on it), search, quick settings and the clock.
- **Dock** (off to begin with): your apps, growing under the pointer, with window previews, a **Launchpad**
  and the Trash. The launchpad opens on your favorites (apps, games, files or folders from any drive), with every
  installed app and a search beside them. Drag to reorder, drag up to remove, drop files on it to add them. It floats over your
  windows and can stay, make way for them, or hide when not used. It puts Windows' taskbar away and
  gives it back when it's turned off or Underglow quits. The bar and the dock wait while MyDockFinder runs.
- **Lyrics over apps**: the line being sung, word by word, in a corner over your apps, with the next line under it.
  The song, artist and album stand with it. Clicks go through it and it fades from under the pointer.
  It can stand under the notch instead, or have play and skip buttons of its own. **Ctrl+Alt+L** moves it to the next corner.
- **Screen care (OLED)**: everything drifts slowly about its place, what stands still dims until the mouse is near, and
  it all fades out while you're away.
- **Playlist switcher**: **Ctrl+Alt+P** opens your Spotify playlists over any app. Type to find one, Enter plays it.
- **Desktop clock**: tinted by the album art.
- **Headlines**: the time, the date and a wheel of headlines, a page at a time, from the sources you pick (42 to
  choose from, or any site's feed). Your topics are mixed in from across the web and marked, and headlines with
  words you've muted are left out. Hovering holds the page still, a long headline glides along under the pointer,
  and clicking opens the story. Right-click it for its settings.
- **Widgets**, each one on or off in the tray's Widgets menu, and set up under Settings → Widgets:
  - **Weather**: now, the next hours and the next five days for your city (Open-Meteo, no account).
  - **Calendar**: what's up next and how soon, then the rest by day, from your calendars' private iCal links
    (Google, Outlook or Apple). Repeating events, skipped and moved ones, and time zones are handled.
  - **Scores**: the teams you follow (NFL, NBA, MLB, NHL, WNBA, college, MLS and the big soccer leagues), each with
    its record and its game: live, just finished or next. Live games update every 30 seconds.
  - **Your listening**: today's listening, the week in bars, your top artists and your last songs, counted by Underglow.
  - **Visualizer**: a strip that moves with the music's loudness and beat (Ribbon, Bars or Line), with the song under it.
  - **System**: processor, memory, graphics, network and disks, with the last two minutes drawn beside them.
  - **Focus timer**: rounds of focus and breaks. It can pause the music on breaks and play it again after.
  All of them take the album art's color, can sit on a dark backdrop, and are dragged to where you want them.
- **Live wallpaper**: the song's music video, or a video of your own, behind the desktop icons.
- **Stickers**: any picture, cut out and stuck on the player, clock or playlist.
- **Sound effects**: EQ, bass, reverb and more, applied to the music app's own sound.
- **Clear the Desk**: hides every window behind a curtain of your wallpaper and leaves the music showing.
- **Tray icon**: the album art with a ring that beats.

## Install it

Windows 10 or 11, 64-bit.

1. Sign in to GitHub on that PC (this repo is private) and open **Releases**.
2. Download `Underglow-Setup-….exe` from the newest one and run it. It installs for your account only, without an
   administrator password, and adds Underglow to the Start menu.
3. Windows will say it doesn't know the app, because the installer isn't signed: **More info → Run anyway**.

To start it with Windows, turn on **Start with Windows** in Settings → General. To update, install the newer release over
the old one; your settings stay. Each PC keeps its own settings. To take them along, quit Underglow on both and copy
`%APPDATA%\Underglow\settings.json` over. It can hold your private calendar links, so never put it in this repo.

On a screen narrower than 4000 pixels, the widgets (Weather, Calendar…) start turned off, because their places are
made for a very wide one. Turn on the ones you want from the tray's Widgets menu and drag them into place.

## Run it from the code

Needs [Node.js](https://nodejs.org) 22.12 or newer.

```powershell
npm install
npm start
```

`npm run dist` makes the installer in `dist\`.

Underglow lives in the tray (by the clock). Click its icon for Settings. Turn off iBaila while Underglow runs, or you'll see
everything twice.

## Using it

- **Play something from Underglow**: search on the player, an album shelf, an artist page or the playlist. The pick plays
  in Spotify, or in the Apple Music app if that's where you listen. The player's source button sets which.
- **Switch playlist**: Ctrl+Alt+P, the tray's **Switch playlist…**, or the playlist panel's header. Underglow reads the
  list from Spotify's own window, briefly and out of sight, when the switcher opens and the list is over 10 minutes old;
  the round arrow reads it again now. It needs the Spotify app in English.
- **Queue**: click the playlist panel's header and pick **Queue** (or Settings → Playlist → Shows). Clicking a song jumps
  to it. Windows doesn't tell what comes next, so Underglow reads it from Spotify's own window: when the panel opens it,
  when a song plays that wasn't next, and every few minutes as songs change; the round arrow reads it now. The covers
  come from Spotify's public album pages. It needs the Spotify app in English.
- **Screen care**: Settings → General → Protect the screen (OLED). Windows drift a pixel every 15 seconds within 14 px
  across and 10 px down. After a minute without the mouse near, still widgets dim to 65%. After 10 minutes (or 5, 20,
  never) without a key or the mouse they fade out; the player and playlist stay, dimmed, while music plays. The edge
  light goes out five minutes after the music stops. It only cares for Underglow's own windows, not other apps'.
- **Volume**: the slider on the player's bar sets the volume of the app that plays, as in Windows' Volume Mixer.
- **Lyrics over apps**: they show when apps cover the desktop player, or always, as set under Settings → Lyrics (with
  the corner, size and backdrop). Ctrl+Alt+Shift+L turns them on or off. They follow the player's Lyrics Timing. All
  three shortcuts can be turned off in Settings → General.
- **Your own songs**: open the lists (the playlist's header), choose **Add Folder…**, or drop a folder on the
  playlist. Underglow plays them itself, and the media keys and Windows' media flyout control them. Underglow reads only the
  folders you add, and only their audio files (mp3, m4a, aac, flac, wav, ogg, opus, webm).
- **Lyrics wrong or missing**: use the player's lyrics menu, Search for Lyrics, and pick the right ones. Underglow
  remembers the pick for that song.
- **Two players at once**: Underglow asks which one to keep, unless you've set where you listen.

## Settings

Everything is in the Settings window: the player's design is under Desktop → Desktop Player → Design, the
lyric style under Lyrics → Style, the headlines' sources, topics and muted words under Headlines, and the widgets (your city, calendars and teams)
under Widgets. They're saved in `%APPDATA%\Underglow\settings.json`, and the tray's **Edit
settings file…** opens it; changes are picked up when you save. On its first run Underglow copies your settings from
iBaila.

Other files in `%APPDATA%\Underglow`:

| File | What it holds |
|---|---|
| `folders.json` | The music folders you added (just their paths) |
| `lyrics-picks.json` | Lyrics you picked by hand |
| `spotify-lists.json` | The names of your Spotify playlists, albums and artists, so the switcher opens at once |
| `news.json` | The headlines last read, so they show at once on the next start, and while offline |
| `listening.json` | Your listening, day by day, for 90 days (Settings → Widgets → Your Listening → Clear History) |
| `Stickers\` | Your stickers |
| `Clips\` | Music-video previews for the wallpaper, at most 500 MB; the oldest go first |
| `Desktop Video\` | Your own wallpaper videos |

The live wallpaper keeps its browser cache in `%APPDATA%\Underglow Wallpaper` (see below).

## How it fits together

- `src/main/` is Underglow's own code: windows, settings, now playing, and the data each page needs. The pages are
  served from `ibaila://app/...`, the address iBaila's pages expect.
- The other `src/` folders are iBaila's pages, one per window (see NOTICE.md).
- Underglow's own player designs are in `src/desktop/players/` (listed in `registry.js` and `src/main/players.js`), and
  its own lyric styles are in `src/desktop/underglowlyrics.js`.
- The headlines widget is `src/news/`. `src/main/news.js` reads the feeds every 15 minutes while someone is at the
  PC, and `src/main/newsfeeds.js` holds the list of sources and decides what to show.
- The other widgets are pages in `src/widgets/` that share `kit.js` and `kit.css`. In `src/main/`, `underglowwidget.js`
  is what they have in common (their window, menu and settings), and each has its own file for its data. A widget
  does its work only while it is on: the System widget's helper (`src/helpers/underglow-stats.ps1`) runs only then.
- Screen care is `src/main/screencare.js` (its path: `driftpath.js`); the volume is `src/main/volume.js` and
  `src/helpers/volume.ps1`.
- The lyrics over apps are `src/cornerlyrics/` and `src/main/cornerlyrics.js`; the playlist switcher is `src/switcher/`,
  `src/main/switcher.js` and `src/main/spotifylists.js`, which reads Spotify through `src/helpers/spotify-library.ps1`.
- `src/helpers/*.ps1` are iBaila's PowerShell helpers. Underglow starts them, and they talk one JSON line at a time.
- The live wallpaper runs in a second Underglow process (`src/main/wallhost.js`), as iBaila's does. It has its own
  graphics process, so the player's hover effects and animations can't make the video stutter. Underglow starts it
  with `--underglow-wallpaper` and talks to it over a private pipe, one JSON line at a time. The process must first
  send back a random secret Underglow gave it, and nothing else may connect. If it ends, Underglow starts it again, and
  after 5 quick failures in a row Underglow leaves it off until Underglow is restarted.

## Tests

`npm test` runs the checks in `test/`.

## Testing hook

Set `UNDERGLOW_DEV` to a folder (see [.env.example](.env.example)) and Underglow will:

- save a screenshot of each visible window there every 3 s;
- run any `<window>.eval.js` it finds there in that window (`wall.eval.js` runs in the wallpaper's process);
- carry out the action named in `main.do`.

It's for testing only. Leave it unset normally.
