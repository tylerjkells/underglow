// "Your Videos": the user's own videos for the desktop (the live wallpaper's base plane), in a library of their own
// (Desktop Video, each in a folder of its own, linked to the original rather than copied where Windows allows it).
// The window (videos/videos.html, iBaila's page) lists them, adds one, picks one and removes one.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, dialog, ipcMain, systemPreferences } = require('electron');

const EXTENSIONS = ['mp4', 'm4v', 'mov', 'webm', 'mkv'];

class Videos {
  constructor(underglow) {
    this.underglow = underglow;
    this.win = null;
    this.answers();
  }

  folder() { return path.join(app.getPath('userData'), 'Desktop Video'); }
  listFile() { return path.join(this.folder(), 'videos.json'); }

  /** The library: entries whose file is gone are dropped. */
  list() {
    let entries;
    try { entries = JSON.parse(fs.readFileSync(this.listFile(), 'utf8')); } catch { entries = []; }
    const kept = entries.filter((e) => typeof e?.name === 'string' && this.fileOf(e.name) && fs.existsSync(this.fileOf(e.name)));
    if (kept.length !== entries.length) this.save(kept);
    return kept.sort((a, b) => b.added - a.added);
  }

  save(entries) {
    fs.mkdirSync(this.folder(), { recursive: true });
    fs.writeFileSync(this.listFile(), JSON.stringify(entries));
  }

  /** A video's file from its name (`<8 hex>/<file>`), inside the library only. */
  fileOf(name) {
    if (typeof name !== 'string' || !/^[0-9a-f]{8}\/[^/\\]+$/.test(name)) return null;
    const file = path.normalize(path.join(this.folder(), name));
    return file.startsWith(path.normalize(this.folder()) + path.sep) ? file : null;
  }

  has(name) { return this.list().some((e) => e.name === name); }

  add(source) {
    const ext = path.extname(source).slice(1).toLowerCase();
    if (!EXTENSIONS.includes(ext) || !fs.statSync(source).isFile()) return null;
    const dir = crypto.randomBytes(4).toString('hex');
    const name = `${dir}/${path.basename(source)}`;
    fs.mkdirSync(path.join(this.folder(), dir), { recursive: true });
    const target = path.join(this.folder(), dir, path.basename(source));
    try { fs.linkSync(source, target); } catch { fs.copyFileSync(source, target); }
    this.save([{ name, original: source, added: Date.now() }, ...this.list()]);
    return name;
  }

  remove(name) {
    const file = this.fileOf(name);
    if (!file) return;
    fs.rmSync(path.dirname(file), { recursive: true, force: true });
    const rest = this.list().filter((e) => e.name !== name);
    this.save(rest);
    if (this.underglow.settings.get().wallpaper.video === name) this.use(rest[0]?.name || null);
  }

  use(name) {
    this.underglow.settings.set({ wallpaper: name ? { video: name, videoIsOn: true } : { video: null, videoIsOn: false } });
  }

  open() {
    if (this.win) { this.win.show(); this.win.focus(); return; }
    const win = this.win = new BrowserWindow({
      width: 560, height: 600, center: true, frame: false, resizable: false, minimizable: false, maximizable: false,
      fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, show: false, title: 'Your Videos', backgroundColor: '#141418',
      webPreferences: { preload: this.underglow.preload, sandbox: true, contextIsolation: true },
    });
    win.once('ready-to-show', () => win.show());
    win.on('closed', () => { if (this.win === win) this.win = null; });
    win.loadURL(this.underglow.pageUrl('videos/videos.html'));
  }

  answers() {
    const fromPage = (event) => this.win && event.sender === this.win.webContents;
    ipcMain.handle('videos-list', () => ({
      videos: this.list(),
      current: this.underglow.settings.get().wallpaper.video || null,
      accent: `#${systemPreferences.getAccentColor().slice(0, 6)}`,
    }));
    ipcMain.handle('videos-add', async (event) => {
      if (!fromPage(event)) return null;
      const picked = await dialog.showOpenDialog(this.win, {
        title: 'Choose a video for your desktop', properties: ['openFile'], filters: [{ name: 'Videos', extensions: EXTENSIONS }],
      });
      const source = !picked.canceled && picked.filePaths[0];
      const name = source ? this.add(source) : null;
      if (name) this.use(name);
      return name;
    });
    ipcMain.on('videos-pick', (event, name) => { if (fromPage(event) && this.has(name)) this.use(name); });
    ipcMain.on('videos-remove', (event, name) => { if (fromPage(event)) this.remove(name); });
    ipcMain.on('videos-close', (event) => { if (fromPage(event)) this.win.close(); });
    ipcMain.on('open-videos', () => this.open());
  }
}

module.exports = { Videos };
