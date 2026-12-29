# Working on Underglow

## Run it from the code

Needs [Node.js](https://nodejs.org) 22.12 or newer.

```powershell
npm install
```

```powershell
npm start
```

Quit the installed Underglow first, or you'll see everything twice. `npm run dist` makes the installer in `dist\`.

## How it fits together

- `src/main/` is Underglow's own code: windows, settings, now playing, and the data each page needs. The pages are
  served from `ibaila://app/...`, the address iBaila's pages expect.
- Most other `src/` folders are iBaila's pages, one per window; [NOTICE.md](../NOTICE.md) says which are Underglow's own.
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
- The notch, top bar, dock, launchpad and tray menu (`src/notch/`, `src/bar/`, `src/dock/`, `src/launchpad/`, `src/tray/`) run in
  a process of their own (`src/main/panelhost.js`), started from `src/main/panels.js`. `src/helpers/shell.ps1` works with
  Windows' taskbar and windows, and `src/helpers/tray.ps1` hears the tray's icons.
- `src/main/claude.js` reads Claude Code's session files; `src/main/claudechat.js` runs `claude -p` for the notch's chat.
- `src/helpers/*.ps1` are PowerShell helpers, iBaila's and Underglow's own. Underglow starts them, and they talk one JSON line at a time.
- The live wallpaper runs in a second Underglow process (`src/main/wallhost.js`), as iBaila's does. It has its own
  graphics process, so the player's hover effects and animations can't make the video stutter. Underglow starts it
  with `--underglow-wallpaper` and talks to it over a private pipe, one JSON line at a time. The process must first
  send back a random secret Underglow gave it, and nothing else may connect. If it ends, Underglow starts it again, and
  after 5 quick failures in a row Underglow leaves it off until Underglow is restarted.

## Publishing a version

People get an update from a **published release**, not from a push.

1. Raise `version` in `package.json`, and run `npm install` so `package-lock.json` follows.
2. `npm test`, then `npm run dist`.
3. Commit, push, and make a release tagged `v<version>` with **all three** files from `dist\`: `Underglow-Setup-<version>.exe`, its
   `.blockmap`, and `latest.yml`. Without `latest.yml` the app can't see the release.

```powershell
gh release create v0.9.0 dist/Underglow-Setup-0.9.0.exe dist/Underglow-Setup-0.9.0.exe.blockmap dist/latest.yml --title "Underglow 0.9.0" --notes-file notes.md
```

`src/main/updates.js` decides when to look and what to offer; [electron-updater](https://www.electron.build/auto-update) downloads the installer
and checks it against the checksum in `latest.yml`. The installer isn't signed, so that release page is all the app trusts: keep two-factor
sign-in on for the GitHub account. The app holds no GitHub key, so it sees releases only while the repo is public.

## Tests

`npm test` runs the checks in `test/`.

## Testing hook

Set `UNDERGLOW_DEV` to a folder (see [.env.example](../.env.example)) and Underglow will:

- save a screenshot of each visible window there every 3 s;
- run any `<window>.eval.js` it finds there in that window (`wall.eval.js` runs in the wallpaper's process);
- carry out the action named in `main.do`.

The `pictures` action shows a made-up song and sessions, for the pictures in `docs/images/`.

It's for testing only. Leave it unset normally.
