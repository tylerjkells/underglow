// The playlist switcher (switcher/): a small panel over any app, opened by its shortcut or from the tray. Type to narrow
// the lists, Enter plays: the user's Spotify playlists, and the folders of songs they added to Underglow.
const { BrowserWindow, ipcMain, screen } = require('electron');

const WIDTH = 460;
const HEIGHT = 560;

class Switcher {
  constructor(underglow) {
    this.underglow = underglow;
    this.win = null;
    this.busy = null;     // { name } while a pick is starting, { name, failed } when it didn't
    underglow.spotifyLists.on('change', () => this.publish());
    const mine = (event) => this.win && event.sender === this.win.webContents;
    ipcMain.handle('switcher-hello', (event) => (mine(event) ? this.model() : null));
    ipcMain.on('switcher-pick', (event, id) => { if (mine(event)) this.pick(id); });
    ipcMain.on('switcher-refresh', (event) => { if (mine(event)) underglow.spotifyLists.refresh(true); });
    ipcMain.on('switcher-close', (event) => { if (mine(event)) this.close(); });
  }

  model() {
    const { spotifyLists, folders } = this.underglow;
    return {
      lists: spotifyLists.list.map((e, i) => ({ id: `spotify:${i}`, title: e.name, line: [e.kind, e.by].filter(Boolean).join(' · '), pinned: e.pinned, heart: e.name === 'Liked Songs' })),
      folders: folders.all().map((f) => ({ id: `folder:${f.id}`, title: f.name, line: 'On this PC' })),
      reading: spotifyLists.reading, error: spotifyLists.error, busy: this.busy,
    };
  }

  publish() { if (this.win && !this.win.isDestroyed()) this.win.webContents.send('switcher', this.model()); }

  toggle() { if (this.win) this.close(); else this.open(); }

  open() {
    if (this.win) { this.win.focus(); return; }
    this.busy = null;
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    const height = Math.min(HEIGHT, area.height - 40);
    const win = this.win = new BrowserWindow({
      width: WIDTH, height, x: Math.round(area.x + (area.width - WIDTH) / 2), y: Math.round(area.y + (area.height - height) * 0.38),
      frame: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true,
      alwaysOnTop: true, show: false, title: 'Switch playlist', backgroundColor: '#141418',
      webPreferences: { preload: this.underglow.preload, sandbox: true, contextIsolation: true },
    });
    win.once('ready-to-show', () => { if (!win.isDestroyed()) { win.show(); win.focus(); } });
    win.on('blur', () => { if (this.win === win) this.close(); });
    win.on('closed', () => { if (this.win === win) this.win = null; });
    win.webContents.on('console-message', (event) => { if (event.level === 'error') console.warn(`[switcher] ${event.message}`); });
    win.loadURL(this.underglow.pageUrl('switcher/switcher.html'));
    this.underglow.spotifyLists.refresh();
  }

  close() {
    const win = this.win;
    this.win = null;
    if (win && !win.isDestroyed()) win.destroy();
  }

  async pick(id) {
    const [where, key] = [String(id).slice(0, String(id).indexOf(':')), String(id).slice(String(id).indexOf(':') + 1)];
    const { player, playlist, files, folders, spotifyLists } = this.underglow;
    if (where === 'folder' && folders.get(key)) {
      playlist.show(key);
      files.playFolder(key, 0);
      this.close();
      return;
    }
    const entry = where === 'spotify' && spotifyLists.list[Number(key)];
    if (!entry || (this.busy && !this.busy.failed)) return;
    const busy = this.busy = { name: entry.name };
    this.publish();
    const started = await player.playList(entry);
    if (this.busy !== busy) return;
    this.busy = started ? null : { name: entry.name, failed: true };
    if (started) this.close(); else this.publish();
  }
}

module.exports = { Switcher };
