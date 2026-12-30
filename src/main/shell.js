// What the bar and the dock share: the open windows, the front app, the installed apps and their icons, from
// helpers/shell.ps1. It works only while one of them is on.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const { Helper } = require('./helper');

const APPS_FRESH_MS = 60000;
const REST_MS = 3000;
const same = (a, b) => Boolean(a) && Boolean(b) && a.toLowerCase() === b.toLowerCase();
const base = (file) => path.win32.basename(file || '');

/** Whether a window `{ path, app }` belongs to an installed app `{ id, target, args }`: 2 surely, 1 by its program, 0 not. */
function belongs(window, app) {
  if (same(window.app, app.id)) return 2;
  if (same(app.id, 'Microsoft.Windows.Explorer')) return same(base(window.path), 'explorer.exe') ? 2 : 0;
  // A browser's web app has its own name; its browser's other windows are not its.
  if (/_crx_/i.test(window.app || '') || /_crx_|--app-id=/i.test(`${app.id} ${app.args || ''}`)) return 0;
  if (!app.target || !window.path) return 0;
  if (same(window.path, app.target)) return 1;
  // Discord and its like: the program sits in a folder per version beside the starter.
  const folder = path.win32.dirname(app.target).toLowerCase();
  const isStarter = same(base(app.target), 'update.exe') ? new RegExp(`--processStart\\s+"?${base(window.path).replace(/[.+()[\]]/g, '\\$&')}`, 'i').test(app.args || '') : same(base(app.target), base(window.path));
  return isStarter && path.win32.dirname(window.path).toLowerCase().startsWith(`${folder}\\app-`) ? 1 : 0;
}

function appOf(window, apps) {
  let best = null, score = 0;
  for (const app of apps) { const s = belongs(window, app); if (s > score) { best = app; score = s; if (s === 2) break; } }
  return best || { id: '', path: window.path, target: window.path, args: '', name: base(window.path).replace(/\.exe$/i, '').replace(/^./, (c) => c.toUpperCase()) };
}
const keyOf = (app) => (app.id || app.path || '').toLowerCase();

class Shell extends EventEmitter {
  constructor(underglow) {
    super();
    this.setMaxListeners(20);
    this.underglow = underglow;
    this.isTrial = Boolean(process.env.UNDERGLOW_DEV);   // a test copy: takes no room and leaves the taskbar be
    this.users = new Set();
    this.windows = [];
    this.front = null;
    this.status = {};
    this.apps = [];
    this.appsAt = 0;
    this.icons = new Map();
    this.iconFolder = underglow.iconFolder;   // files' icons, kept: a drive that sleeps isn't woken to show them
    this.helper = new Helper('shell', path.join(underglow.src, 'helpers', 'shell.ps1'));
    this.helper.on('line', (line) => this.heard(line));
    this.helper.on('ended', () => { if (this.users.size) setTimeout(() => this.users.size && this.begin(), 2000); });
    const mine = (event) => [underglow.bar?.win, underglow.dock?.win, underglow.launchpad?.win].some((win) => win && !win.isDestroyed() && win.webContents === event.sender);
    underglow.panels.handle('shell-icon', (event, app) => (mine(event) ? this.icon(app || {}) : null));
  }

  use(who, on) {
    if (on === this.users.has(who)) return;
    if (on) this.users.add(who); else this.users.delete(who);
    if (on && this.users.size === 1) this.begin();
    this.rest();
  }

  /** The helper let go once no one uses it, but not at once: the room is to be given back first, and one switched off and
   *  on again would meet the old helper's room still there, and be put below it. */
  rest() {
    clearTimeout(this.resting);
    this.resting = setTimeout(() => { if (!this.users.size) this.helper.stop(); }, REST_MS);
  }

  async begin() {
    await this.helper.ask({ do: 'watch', on: true, parent: process.pid });
    await this.listApps();
    this.emit('begun');
  }

  async listApps() {
    if (Date.now() - this.appsAt < APPS_FRESH_MS) return this.apps;
    const { ok, apps } = await this.helper.ask({ do: 'apps' }, 30000);
    if (ok) { this.apps = apps; this.appsAt = Date.now(); this.emit('change'); }
    return this.apps;
  }

  /** Another dock (MyDockFinder) at work: Underglow's wait. */
  get isBlocked() { return Boolean(this.status.rival) && !this.isTrial; }

  heard(line) {
    if ('under' in line) { this.emit('under', line.under); return; }
    if ('tint' in line) { this.emit('tint', line.tint); return; }
    if (line.status) { this.status = line.status; this.emit('status'); return; }
    if (!line.windows) return;
    this.windows = line.windows;
    const { front } = line;
    // Underglow's own bar, dock and widgets take the front for a moment as they are used: what was in front still is.
    if (front && (front.desktop || !same(front.path, process.execPath) || line.windows.some((w) => w.id === front.id))) this.front = front;
    this.emit('change');
  }

  appOf(window) { return appOf(window, this.apps); }

  async icon({ id, path: file }) {
    const key = keyOf({ id, path: file });
    if (!key) return null;
    if (!this.icons.has(key)) this.icons.set(key, id ? this.askIcon({ id }) : this.iconOfFile(file));
    const url = await this.icons.get(key);
    if (!url) this.icons.delete(key);
    return url;
  }

  async askIcon(what) {
    const a = await this.helper.ask({ do: 'icon', ...what, size: 128 });
    return a.ok ? `data:image/png;base64,${a.png}` : null;
  }

  iconFile(file) { return this.iconFolder && path.join(this.iconFolder, `${crypto.createHash('sha1').update(file.toLowerCase()).digest('hex')}.png`); }

  async iconOfFile(file) {
    const kept = this.iconFile(file);
    const png = kept && await fs.promises.readFile(kept).catch(() => null);
    if (png) return `data:image/png;base64,${png.toString('base64')}`;
    const url = await this.askIcon({ path: file });
    if (url && kept) fs.promises.mkdir(this.iconFolder, { recursive: true }).then(() => fs.promises.writeFile(kept, Buffer.from(url.split(',')[1], 'base64'))).catch((error) => console.warn('[shell] icon not kept:', error.message));
    return url;
  }

  forgetIcon(file) { this.icons.delete(keyOf({ path: file })); const kept = this.iconFile(file); if (kept) fs.rmSync(kept, { force: true }); }

  launch(app) {
    if (app.id) this.underglow.panels.open({ app: app.id }); else if (app.path) this.underglow.panels.open({ path: app.path });
  }

  stop() { clearTimeout(this.resting); this.users.clear(); this.helper.stop(); }

  /** A window of Underglow's own brought before the others, once it shows. */
  async bringForward(win) {
    if (!win || win.isDestroyed() || (win.isVisible() && win.isFocused())) return;
    if (!win.isVisible()) await new Promise((resolve) => { win.once('show', resolve); setTimeout(resolve, 3000); });
    if (win.isDestroyed() || win.isFocused()) return;
    const buffer = win.getNativeWindowHandle();
    await this.helper.ask({ do: 'activate', id: Number(buffer.length >= 8 ? buffer.readBigUInt64LE(0) : buffer.readUInt32LE(0)) }, 4000);
    this.rest();
  }

  /** Whether an app or game fills the display. */
  isCovered() {
    const { screen } = require('electron');
    const d = screen.dipToScreenRect(null, this.underglow.desk.display().bounds);
    return this.underglow.fullscreen.some((r) => {
      const [x, y, w, h] = Array.isArray(r) ? r : [r.x, r.y, r.width, r.height];
      return x < d.x + d.width && y < d.y + d.height && x + w > d.x && y + h > d.y;
    });
  }
}

module.exports = { Shell, belongs, appOf, keyOf };
