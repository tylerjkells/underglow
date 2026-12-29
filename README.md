# Underglow

**A Windows desktop that moves with your music.** Play a song in Spotify, Apple Music or a browser, and Underglow adds light around
your screen, a glass player with synced lyrics, a notch, widgets, and a dock and top bar if you want them.

![A purple desktop with Underglow's notch open at the top, a turntable player and a weather widget](docs/images/desktop.png)

Underglow grew out of [**iBaila**](https://aestheticmac.com/ibaila) by YoMilly, and is shared with their permission. It's its own app now: please
bring questions about it here, not to them. [What came from iBaila](NOTICE.md).

## Install

You need Windows 10 or 11 (64-bit). There's no account to make and no administrator password to enter.

1. Open [**the newest release**](https://github.com/tylerjkells/underglow/releases/latest). Only download Underglow from this page.
2. Under **Assets**, download the file named `Underglow-Setup-….exe`, and run it.
3. Windows will say it doesn't know the app, because the installer isn't signed. Click **More info**, then **Run anyway**.

Underglow opens by itself when it's done. If it doesn't, find it in the Start menu.

## Your first five minutes

1. **Play a song** in Spotify, Apple Music or YouTube Music. The light, the player and the notch pick it up by themselves. The player
   sits on your desktop, behind your windows, so minimize them to see it.
2. **Find the tray icon.** It's by the clock, showing the album cover. If you don't see it, click the **^** there: Windows hides new
   icons. Click Underglow's icon for **Settings**, or right-click it for quick switches.
3. **Point at the top middle of the screen.** The notch opens, with your music, a file shelf, notes, sound and Claude.
4. **Drag things where you want them.** The player, clock, playlist and widgets all move.
5. **Make it start with your PC**: Settings → General → **Start with Windows**.

### Things that wait for you

| What | How to turn it on |
|---|---|
| Top bar | Settings → Top bar |
| Dock (puts the Windows taskbar away while it's on) | Settings → Dock |
| Weather | Settings → Widgets, then pick your city |
| Calendar | Settings → Widgets, then paste your calendar's private iCal link. It says where to find it |
| Scores | Settings → Widgets, then pick your teams |

On screens narrower than 4000 pixels, which is most of them, the widgets start turned off so they don't pile up. Turn on the ones you want by
right-clicking the tray icon → **Widgets**.

### Chat with Claude in the notch (optional)

![Two notches: one lists Claude sessions with their progress, the other shows a question answered](docs/images/claude.png)

This needs [Claude Code](https://code.claude.com/docs/en/setup) on the same PC, and a Claude plan that includes it. Open the notch, pick the
star and ask something. The first time, click **Sign In**, finish in your browser, then click **Try Again**.

Everyone uses their own Claude Code and their own sign-in: nothing is shared through Underglow. What you ask goes to Claude and counts toward
your own plan's limits. Your list of sessions is only read from this PC and isn't sent anywhere. Claude Code is made by Anthropic, which has no
part in Underglow.

## Handy shortcuts

| Keys | What they do |
|---|---|
| Ctrl+Alt+P | Switch Spotify playlist |
| Ctrl+Alt+L | Move the lyrics to the next corner |
| Ctrl+Alt+Shift+L | Turn the corner lyrics on or off |

## If something's off

- **The top bar or dock won't show.** They wait while MyDockFinder is running. Quit it first.
- **The Windows taskbar is gone.** The dock put it away. Turn the dock off in Settings, or quit Underglow, and it comes back. If the PC
  lost power while the dock was on, start Underglow again and turn the dock off.
- **You see two of everything.** iBaila is running too. Quit it.
- **The wrong app's music shows.** Pick where you listen with the source button on the player.
- **Playlists or the queue are empty.** They come from the Spotify app, which has to be installed and in English.
- **The lyrics are wrong or missing.** Open the player's lyrics menu, choose **Search for Lyrics** and pick the right ones.
- **The Claude chat asks you to sign in again.** Its sign-in is separate from the Claude app's, and it runs out now and then.

Still stuck? [Open an issue](https://github.com/tylerjkells/underglow/issues) and say what you did and what you saw.

## Your privacy

Underglow has no account, no ads and no tracking. It looks up lyrics, covers, weather, scores and headlines on public services, and sends each
only what it's looking for, such as a song's name or your city. Your settings, notes, listening history and calendar links stay on your PC.
[Where the data comes from](NOTICE.md#underglows-own).

## Update or uninstall

- **Update**: Underglow looks for a new version once a day and tells you in the notch. Click **Update**: it downloads, installs and opens
  again by itself, with your settings kept. To look right away, go to Settings → General → **Check for Updates**. If you have
  0.8.0 or older, install the newest release over it once; it can't update itself yet.
- **Uninstall**: quit Underglow (right-click its tray icon), then remove it in Windows Settings → Apps → Installed apps. Your settings stay in
  `%APPDATA%\Underglow`; delete that folder too if you don't want them.

## More

- [The full guide](docs/guide.md): every feature, setting and file
- [Working on Underglow](docs/development.md): running it from the code, how it's built, tests
- [NOTICE.md](NOTICE.md): what came from iBaila, where the data comes from, and what was left out
