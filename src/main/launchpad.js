// The launchpad (launchpad/launchpad.html), opened from the dock: the user's favorites first, then every installed app,
// and a search through both. A favorite is anything that opens: an app { name, id }, or a program, file or folder
// anywhere { name, path }. Kept in the settings as dock.favorites.
const fs = require('fs');
const path = require('path');
const { ipcMain, shell } = require('electron');
const { keyOf } = require('./shell');

const LEAVE_MS = 170;
const MOST = 200;
const LONGEST_NAME = 80;
/** Not apps, though the Start menu lists them. */
const NOT_APPS = /\b(uninstall|readme|read me|release notes|documentation|help|manual|website|web site|license|changelog|faq)\b/i;
const NOT_PROGRAMS = /\.(url|htm|html|txt|chm|pdf|rtf|ini|xml)$/i;

function appsToShow(apps) {
  const seen = new Set();
  return apps.filter((a) => {
    if (!a.name || NOT_APPS.test(a.name) || NOT_PROGRAMS.test(a.target || '') || /^https?:/i.test(a.id) || seen.has(a.name)) return false;
    seen.add(a.name);
    return true;
  }).sort((a, b) => a.name.localeCompare(b.name));
}

/** What a file is called to begin with: a program or a shortcut without its ending, a folder as it is. */
const nameOf = (file) => path.win32.basename(file).replace(/\.(lnk|url|exe|bat|cmd)$/i, '') || file;

/** The favorites as kept, whatever the settings hold: each once, with a name and something to open. */
function favoritesOf(kept) {
  const seen = new Set();
  return (Array.isArray(kept) ? kept : []).filter((f) => {
    if (!f || typeof f.name !== 'string' || !f.name || !(typeof f.id === 'string' ? f.id : typeof f.path === 'string' && path.win32.isAbsolute(f.path))) return false;
    if (seen.has(keyOf(f))) return false;
    seen.add(keyOf(f));
    return true;
  }).slice(0, MOST).map((f) => (f.id ? { name: f.name, id: f.id } : { name: f.name, path: f.path }));
}

class Launchpad {
  constructor(underglow) {
    this.underglow = underglow;
    this.win = null;
    const mine = (event) => this.win && event.sender === this.win.webContents;
    const on = (channel, act) => ipcMain.on(channel, (event, value) => { if (mine(event)) act(value); });
    underglow.panels.handle('launchpad-apps', (event) => (mine(event) ? this.model() : null));
    on('launchpad-open', (key) => { const found = this.find(key); this.close(); if (found) this.launch(found); });
    on('launchpad-menu', (at) => this.menu(at || {}));
    on('launchpad-add', (at) => this.win.popup([
      { label: 'Game, App or File…', click: () => this.choose('openFile') },
      { label: 'Folder…', click: () => this.choose('openDirectory') },
    ], at));
    on('launchpad-name', (value) => this.rename(value?.key, value?.name));
    on('launchpad-order', (keys) => { if (Array.isArray(keys)) this.order(keys); });
    on('launchpad-close', () => this.close());
  }

  // ---- the favorites ----

  favorites() { return favoritesOf(this.underglow.settings.get().dock.favorites); }
  isFavorite(item) { return this.favorites().some((f) => keyOf(f) === keyOf(item)); }
  save(favorites) { this.underglow.settings.set({ dock: { favorites: favoritesOf(favorites) } }); this.publish(); }
  add(items) { this.save([...this.favorites(), ...items]); }
  remove(key) { this.save(this.favorites().filter((f) => keyOf(f) !== key)); }
  order(keys) { const at = (f) => { const i = keys.indexOf(keyOf(f)); return i < 0 ? MOST : i; }; this.save(this.favorites().sort((a, b) => at(a) - at(b))); }
  rename(key, name) {
    const text = String(name || '').trim().slice(0, LONGEST_NAME);
    if (text) this.save(this.favorites().map((f) => (keyOf(f) === key ? { ...f, name: text } : f)));
  }

  addFiles(files) {
    const good = files.filter((f) => typeof f === 'string' && path.win32.isAbsolute(f));
    for (const file of good) this.underglow.shell.forgetIcon(file);   // a new version of it, perhaps
    this.add(good.map((file) => ({ name: nameOf(file), path: file })));
  }

  /** The launchpad covers the screen, the dialog too: it goes meanwhile, and comes back with what was chosen. */
  async choose(kind) {
    this.close();
    const answer = await this.underglow.panels.dialog('showOpenDialog', { title: 'Add to Favorites', buttonLabel: 'Add', properties: [kind, 'multiSelections', 'dontAddToRecent'],
      filters: kind === 'openFile' ? [{ name: 'Games and Apps', extensions: ['exe', 'lnk', 'url', 'bat', 'cmd'] }, { name: 'All Files', extensions: ['*'] }] : [] });
    if (answer && !answer.canceled) this.addFiles(answer.filePaths);
    if (!this.win) this.open();
  }

  // ---- what it shows ----

  model() {
    const plain = ({ id, path: file, name }) => ({ key: keyOf({ id, path: file }), id, path: file, name });
    return { favorites: this.favorites().map(plain), apps: appsToShow(this.underglow.shell.apps).map(plain) };
  }

  publish() { if (this.win && !this.win.isDestroyed()) this.win.webContents.send('launchpad-model', this.model()); }
  find(key) { return this.favorites().find((f) => keyOf(f) === key) || this.underglow.shell.apps.find((a) => keyOf(a) === key); }

  menu({ key, x, y }) {
    const item = this.find(key);
    if (!item) return;
    const { dock } = this.underglow;
    const isFavorite = this.isFavorite(item), pins = dock.pins(), isKept = pins.some((p) => keyOf(p) === key);
    this.win.popup([
      { label: 'Open', click: () => { this.close(); this.launch(item); } },
      ...(item.path && !item.id ? [{ label: 'Show in Folder', click: () => { this.close(); shell.showItemInFolder(item.path); } }] : []),
      { type: 'separator' },
      ...(isFavorite ? [{ label: 'Rename', click: () => this.win?.webContents.send('launchpad-rename', key) }, { label: 'Remove from Favorites', click: () => this.remove(key) }]
        : [{ label: 'Add to Favorites', click: () => this.add([item]) }]),
      isKept ? { label: 'Remove from Dock', click: () => dock.keep(pins.filter((p) => keyOf(p) !== key)) } : { label: 'Keep in Dock', click: () => dock.keep([...pins, item]) },
    ], { x, y });
  }

  async launch(item) {
    if (item.id) { this.underglow.shell.launch(item); return; }
    // Asked without waiting on it: a drive that sleeps takes seconds to answer.
    const isThere = await fs.promises.access(item.path).then(() => true, () => false);
    if (isThere) { this.underglow.shell.launch(item); return; }
    const answer = await this.underglow.panels.dialog('showMessageBox', { type: 'warning', message: `${item.name} isn’t there any more`, detail: `${item.path}\n\nIt was moved or deleted, or its drive isn’t connected.`,
      buttons: ['Keep It', 'Remove from Favorites'], defaultId: 0, cancelId: 0, noLink: true });
    if (answer?.response === 1) this.remove(keyOf(item));
  }

  // ---- the window ----

  toggle() { if (this.win) this.close(); else this.open(); }

  open() {
    const { shell: sh, desk, panels } = this.underglow;
    sh.listApps().then(() => this.publish());
    const win = this.win = panels.make({ page: 'launchpad/launchpad.html', bounds: desk.display().workArea, focusable: true, title: 'Underglow Launchpad' });
    win.once('ready-to-show', () => { if (this.win === win) { win.show(); win.focus(); } });
    win.on('blur', () => { if (this.win === win) this.close(); });
    win.on('closed', () => { if (this.win === win) this.win = null; });
  }

  close() {
    const { win } = this;
    this.win = null;
    if (!win || win.isDestroyed()) return;
    win.webContents.send('launchpad-leave');
    setTimeout(() => { if (!win.isDestroyed()) win.destroy(); }, LEAVE_MS);
  }
}

module.exports = { Launchpad, appsToShow, favoritesOf, nameOf };
