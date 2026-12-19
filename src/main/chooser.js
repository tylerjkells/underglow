// "Music is playing in two places — which one do you want to hear?" (chooser/, iBaila's page): shown when two or more
// apps play a song at once, held for 1.5 s, unless the user has chosen where they listen. Keeping one pauses the
// others; "Keep all playing" just closes it. The same set of players isn't asked about twice in a row.
const { BrowserWindow, ipcMain } = require('electron');

const STEADY_MS = 1500;
const LEAVE_MS = 260;

/** A player's name and logo, from Windows' name for its app. */
function describe(app = '') {
  if (/spotify/i.test(app)) return { name: 'Spotify', kind: 'spotify' };
  if (/applemusic|itunes/i.test(app)) return { name: 'Apple Music', kind: 'appleMusic' };
  const browsers = [[/msedge|edge/i, 'Microsoft Edge'], [/chrome/i, 'Chrome'], [/firefox|308046b0af4a39cb/i, 'Firefox'],
    [/brave/i, 'Brave'], [/opera/i, 'Opera'], [/vivaldi/i, 'Vivaldi']];
  const browser = browsers.find(([pattern]) => pattern.test(app));
  if (browser) return { name: browser[1], kind: 'browser' };
  const last = app.split(/[!\\/]/).pop().replace(/\.exe$/i, '');
  return { name: last || 'A player', kind: 'browser' };
}

class Chooser {
  constructor(underglow) {
    this.underglow = underglow;
    this.win = null;
    this.players = [];
    this.asked = '';        // the set last asked about
    this.pending = null;    // { key, players, timer } waiting to be steady
    underglow.nowPlaying.on('line', (line) => { if (Array.isArray(line.sessions)) this.heard(line.sessions); });
    this.answers();
  }

  heard(sessions) {
    const players = sessions
      .filter((s) => s.playing && s.title && s.app && !/underglow|electron/i.test(s.app))
      .map((s) => ({ app: s.app, source: describe(s.app).kind, title: s.title, artist: s.artist || '', ...describe(s.app) }));
    const key = players.map((p) => p.app).sort().join('\n');
    if (players.length < 2) {
      clearTimeout(this.pending?.timer);
      this.pending = null;
      this.asked = '';
      if (this.win) this.hide();
      return;
    }
    if (this.win) { this.players = players; this.win.webContents.send('chooser-players', players); return; }
    if (key === this.asked || this.underglow.settings.get().listenChoice) return;
    if (this.pending?.key === key) { this.pending.players = players; return; }
    clearTimeout(this.pending?.timer);
    this.pending = { key, players, timer: setTimeout(() => { const { players: now } = this.pending; this.pending = null; this.asked = key; this.open(now); }, STEADY_MS) };
  }

  area() { return this.underglow.desk.display().workArea; }

  place({ width, height }) {
    const area = this.area();
    const w = Math.max(320, Math.round(width));
    const h = Math.max(200, Math.round(height));
    return { x: Math.round(area.x + (area.width - w) / 2), y: Math.round(area.y + (area.height - h) / 2 - h * 0.08), width: w, height: h };
  }

  open(players) {
    this.players = players;
    const win = this.win = new BrowserWindow({
      ...this.place({ width: 520, height: 300 }), frame: false, transparent: true, resizable: false, movable: false,
      minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, alwaysOnTop: true,
      hasShadow: false, show: false, backgroundColor: '#00000000', title: 'Underglow',
      webPreferences: { preload: this.underglow.preload, sandbox: true, contextIsolation: true },
    });
    win.setAlwaysOnTop(true, 'floating');
    win.once('ready-to-show', () => { if (!win.isDestroyed()) win.showInactive(); });
    win.on('closed', () => { if (this.win === win) this.win = null; });
    win.loadURL(this.underglow.pageUrl('chooser/chooser.html'));
  }

  /** The page fades its tiles out; the window goes after. */
  hide() {
    const win = this.win;
    this.win = null;
    this.players = [];
    if (!win || win.isDestroyed()) return;
    win.webContents.send('chooser-players', []);
    setTimeout(() => { if (!win.isDestroyed()) win.destroy(); }, LEAVE_MS);
  }

  answers() {
    const mine = (event) => this.win && event.sender === this.win.webContents;
    ipcMain.handle('chooser-hello', (event) => (mine(event) ? this.players : []));
    ipcMain.on('chooser-size', (event, size) => {
      if (!mine(event) || !size) return;
      this.win.setBounds(this.place({ width: Number(size.width) || 520, height: Number(size.height) || 300 }));
    });
    ipcMain.on('chooser-keep', (event, app) => {
      if (!mine(event)) return;
      if (typeof app === 'string' && this.players.some((p) => p.app === app)) {
        for (const other of this.players) if (other.app !== app) this.underglow.nowPlaying.command(`pause-app ${other.app}`);
      }
      this.hide();
    });
  }
}

module.exports = { Chooser, describe };
