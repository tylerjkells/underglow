// The dock (dock/dock.html): the apps kept in it, those open, the launchpad and the trash, at the bottom of the main
// display; the launchpad itself is launchpad.js. Windows' own taskbar
// is put away meanwhile, and given back when the dock goes, however Underglow ends (helpers/shell.ps1).
const fs = require('fs');
const path = require('path');
const { app, ipcMain, screen, shell } = require('electron');
const { belongs, keyOf } = require('./shell');

const HEIGHT = 420;            // room above for previews
const MOST_WIDTH = 2400;
const POINTER_MS = 12;
const REST_MS = 120;           // at the screen's edge before a hidden dock comes
const LEAVE_MS = 450;
const LAUNCH_MS = 8000;
const LOWEST = 48, HIGHEST = 88;

/** What stands in the dock: the kept apps in their order, then the open ones not kept. `windows` come front first. */
function dockItems(pins, windows, appOf, frontId) {
  const items = pins.map((pin) => ({ key: keyOf(pin), app: pin, name: pin.name, isKept: true, windows: [] }));
  for (const window of windows) {
    const found = appOf(window);
    let item = items.find((i) => i.key === keyOf(found)) || items.map((i) => [belongs(window, i.app), i]).filter(([s]) => s).sort((a, b) => b[0] - a[0])[0]?.[1];
    if (!item) items.push(item = { key: keyOf(found), app: found, name: found.name, isKept: false, windows: [] });
    item.windows.push({ id: window.id, title: window.title, min: window.min, isFront: window.id === frontId });
  }
  // Open but not kept: by when they were opened, not by which is in front, or the dock would shuffle at each click.
  const kept = items.filter((i) => i.isKept), rest = items.filter((i) => !i.isKept);
  return [...kept, ...rest.sort((a, b) => a.key.localeCompare(b.key))];
}

/** What a click on an item does: { launch } | { minimize: id } | { activate: id }. */
function clickOf(item) {
  const { windows } = item;
  if (!windows.length) return { launch: true };
  const front = windows.findIndex((w) => w.isFront);
  if (front < 0) return { activate: (windows.find((w) => !w.min) || windows[0]).id };
  if (windows.length === 1) return { minimize: windows[0].id };
  return { activate: windows[windows.length - 1].id };   // the one longest behind: click by click through all of them
}

class Dock {
  constructor(underglow) {
    this.underglow = underglow;
    this.part = 'dock';
    this.win = null;
    this.shapes = null;       // the dock's own place in the window, then its open previews'
    this.solid = false;
    this.out = true;          // shown, not tucked away
    this.launching = new Map();
    this.flag = path.join(app.getPath('userData'), 'taskbar.json');   // how Windows' taskbar was, while it is put away
    const { shell: sh } = underglow;
    sh.on('change', () => this.publish());
    sh.on('status', () => { this.sync(); this.publish(); });
    sh.on('begun', () => { this.hidesTaskbar = false; this.underArea = null; this.place(); });
    sh.on('under', (is) => { this.isUnder = is; });
    this.isUnder = false;
    screen.on('display-metrics-changed', () => this.place());
    const mine = (event) => this.win && event.sender === this.win.webContents;
    underglow.panels.handle('dock-hello', (event) => (mine(event) ? this.model() : null));
    ipcMain.on('dock-shape', (event, shapes) => { if (mine(event)) { this.shapes = shapes; this.watchUnder(); } });
    ipcMain.on('dock-do', (event, action, value) => { if (mine(event)) this.act(action, value); });
    underglow.panels.handle('dock-shot', async (event, id) => {
      if (!mine(event) || !this.items().some((i) => i.windows.some((w) => w.id === id))) return null;
      const a = await sh.helper.ask({ do: 'shot', id, width: 230 }, 4000);
      return a.ok ? { url: `data:image/jpeg;base64,${a.jpeg}`, width: a.width, height: a.height } : null;
    });
    // Left hidden by a crash of the PC or of Windows' shell: given back.
    if (fs.existsSync(this.flag) && !this.settings().isOn) sh.helper.ask({ do: 'taskbar', hide: false, was: this.taskbarWas() }).then(() => { fs.rmSync(this.flag, { force: true }); sh.rest(); });
  }

  settings() { return this.underglow.settings.get().dock; }
  taskbarWas() { try { return JSON.parse(fs.readFileSync(this.flag, 'utf8')).was || 0; } catch { return 0; } }

  /** The apps kept: the user's own, or to begin with those on Windows' taskbar. */
  pins() {
    const { pins } = this.settings();
    if (Array.isArray(pins)) return pins.filter((p) => p && (p.id || p.path)).map((p) => ({ ...(this.underglow.shell.apps.find((a) => keyOf(a) === keyOf(p)) || p), name: p.name }));
    if (!this.taskbarPins?.length) this.taskbarPins = this.readTaskbarPins();
    return this.taskbarPins;
  }

  readTaskbarPins() {
    const { shell: sh } = this.underglow;
    if (!sh.apps.length) return [];
    const folder = path.join(app.getPath('appData'), 'Microsoft', 'Internet Explorer', 'Quick Launch', 'User Pinned', 'TaskBar');
    const found = [sh.apps.find((a) => a.id === 'Microsoft.Windows.Explorer')];
    let files = [];
    try { files = fs.readdirSync(folder); } catch { /* none */ }
    for (const file of files.filter((f) => f.endsWith('.lnk'))) {
      const name = file.slice(0, -4);
      let link = {};
      try { link = shell.readShortcutLink(path.join(folder, file)); } catch { /* by its name then */ }
      found.push(sh.apps.find((a) => a.name === name) || sh.apps.find((a) => link.target && a.target?.toLowerCase() === link.target.toLowerCase()));
    }
    return [...new Set(found.filter(Boolean))];
  }

  sync() {
    const { shell: sh } = this.underglow;
    const wanted = this.settings().isOn;
    sh.use('dock', wanted);
    const on = wanted && !sh.isBlocked && sh.status.network !== undefined;
    if (on && !this.win) this.openWindow(); else if (!on && this.win) this.close();
    this.place();
    this.update();
    this.publish();
  }

  size() { return Math.round(LOWEST + (HIGHEST - LOWEST) * (this.settings().size ?? 0.4)); }
  bounds() {
    const { bounds } = this.underglow.desk.display();
    const width = Math.min(bounds.width, MOST_WIDTH), height = Math.min(HEIGHT, bounds.height);
    return { x: Math.round(bounds.x + (bounds.width - width) / 2) + (this.underglow.care?.offset().x || 0), y: bounds.y + bounds.height - height, width, height };
  }

  openWindow() {
    const win = this.win = this.underglow.panels.make({ page: 'dock/dock.html', bounds: this.bounds(), title: 'Underglow Dock' });
    this.solid = this.menuOpen = false;
    this.out = true;
    this.last = '';
    win.setIgnoreMouseEvents(true);
    win.on('closed', () => { if (this.win === win) this.win = null; clearInterval(this.pointerTimer); });
    win.webContents.on('render-process-gone', () => { this.close(); setTimeout(() => this.sync(), 1000); });
  }

  /** The taskbar away. The dock itself takes no room: it floats over the windows, which reach the screen's edge. */
  async place() {
    const { shell: sh } = this.underglow;
    if (!this.win) return;
    this.fit();
    this.watchUnder();
    const hide = Boolean(this.settings().hideTaskbar);
    if (sh.isTrial || hide === Boolean(this.hidesTaskbar)) return;
    const kept = fs.existsSync(this.flag);
    const answer = await sh.helper.ask({ do: 'taskbar', hide, was: this.taskbarWas() });
    if (!answer.ok) return;
    this.hidesTaskbar = hide;
    if (!hide) fs.rmSync(this.flag, { force: true }); else if (!kept) fs.writeFileSync(this.flag, JSON.stringify({ was: answer.was }));
  }

  /** 'smart': the helper says whether a window lies where the dock stands. */
  watchUnder() {
    const on = Boolean(this.win) && this.settings().behavior === 'smart' && Boolean(this.shapes);
    if (on && this.solid) return;   // grown now: its place at rest is asked about
    let area = null;
    if (on) {
      const b = this.bounds(), [s] = this.shapes;
      const r = screen.dipToScreenRect(null, { x: b.x + s.x, y: b.y + s.y, width: s.width, height: b.height - s.y });
      area = { x: r.x, y: r.y, w: r.width, h: r.height };
    }
    const text = JSON.stringify(area);
    if (text === this.underArea) return;
    this.underArea = text;
    if (!on) this.isUnder = false;
    if (this.underglow.shell.helper.child) this.underglow.shell.helper.ask({ do: 'under', on, ...area });
  }

  /** Whether it goes away when the pointer isn't on it. */
  tucks() { const { behavior } = this.settings(); return behavior === 'hide' || (behavior === 'smart' && this.isUnder); }

  fit() {
    if (!this.win || this.solid) return;
    const next = this.bounds(), now = this.win.getBounds();
    if (['x', 'y', 'width', 'height'].some((k) => next[k] !== now[k])) this.win.setBounds(next);
  }

  close() {
    clearInterval(this.pointerTimer);
    const { helper, isTrial } = this.underglow.shell;
    const win = this.win;
    this.win = null;
    this.shapes = null;
    if (win && !win.isDestroyed()) win.destroy();
    this.watchUnder();
    if (!win || isTrial || !helper.child) return;
    if (this.hidesTaskbar) { this.hidesTaskbar = false; helper.ask({ do: 'taskbar', hide: false, was: this.taskbarWas() }).then((a) => { if (a.ok) fs.rmSync(this.flag, { force: true }); }); }
  }

  send(channel, value) { if (this.win && !this.win.isDestroyed()) this.win.webContents.send(channel, value); }

  update() {
    if (!this.win) return;
    const show = !this.underglow.shell.isCovered();
    if (show === this.win.isVisible()) return;
    clearInterval(this.pointerTimer);
    if (show) { this.win.showInactive(); this.pointerTimer = setInterval(() => this.feelPointer(), POINTER_MS); } else this.win.hide();
  }

  feelPointer() {
    if (!this.win || !this.shapes || this.menuOpen) return;
    const p = screen.getCursorScreenPoint(), b = this.win.getBounds(), [s, ...more] = this.shapes;
    const x = p.x - b.x, y = p.y - b.y;
    const across = x >= s.x && x <= s.x + s.width;
    // Between the dock and the screen's edge counts too: thrown down, the pointer lands there.
    const inside = this.out && ((across && y >= s.y && y <= b.height) || more.some((m) => x >= m.x && x <= m.x + m.width && y >= m.y && y <= m.y + m.height));
    // The page goes by this, not by its own mouse events: one that comes late would raise it again after the pointer left.
    if (inside !== this.solid) { this.solid = inside; this.win.setIgnoreMouseEvents(!inside); this.send('dock-over', inside && { x, y }); if (!inside) this.fit(); }
    const wanted = !this.tucks() || (this.out ? inside : across && y >= b.height - 2 && y <= b.height);
    if (wanted === this.out) { this.since = 0; return; }
    this.since ||= Date.now();
    if (Date.now() - this.since >= (wanted ? REST_MS : LEAVE_MS)) { this.since = 0; this.setOut(wanted); }
  }

  setOut(on) { if (on !== this.out) { this.out = on; this.publish(); } }

  // ---- what it shows ----

  items() {
    const { shell: sh } = this.underglow;
    return dockItems(this.pins(), sh.windows, (w) => sh.appOf(w), sh.front?.id);
  }

  model() {
    const s = this.settings();
    const items = this.items();
    for (const item of items) if (item.windows.length) this.launching.delete(item.key);
    return {
      style: { look: s.look, magnify: s.magnify, previews: s.previews, launchpad: s.launchpad, trash: s.trash, size: this.size() },
      items: items.map((i) => ({ key: i.key, name: i.name, icon: i.app.id ? { id: i.app.id } : { path: i.app.path }, isKept: i.isKept, windows: i.windows, isLaunching: this.launching.has(i.key) })),
      trashFull: Boolean(this.underglow.shell.status.trash), isOut: this.out,
    };
  }

  publish() {
    if (!this.win) return;
    const model = this.model(), text = JSON.stringify(model);
    if (text !== this.last) { this.last = text; this.send('dock-model', model); }
  }

  // ---- what is done with it ----

  keep(pins) {
    this.underglow.settings.set({ dock: { pins: pins.map((p) => (p.id ? { name: p.name, id: p.id } : { name: p.name, path: p.path })) } });
    this.publish();
  }

  open(item) {
    this.launching.set(item.key, true);
    this.underglow.shell.launch(item.app);
    setTimeout(() => { if (this.launching.delete(item.key)) this.publish(); }, LAUNCH_MS);
    this.publish();
  }

  act(action, value) {
    const { shell: sh, launchpad } = this.underglow;
    const items = this.items();
    const item = items.find((i) => i.key === (value?.key ?? value));
    const has = (id) => items.some((i) => i.windows.some((w) => w.id === id));
    switch (action) {
      case 'click': {
        if (!item) break;
        const does = clickOf(item);
        if (does.launch) this.open(item); else sh.helper.ask({ do: does.minimize ? 'minimize' : 'activate', id: does.minimize || does.activate });
        break;
      }
      case 'new': if (item) this.open(item); break;
      case 'activate': case 'close': if (has(value)) sh.helper.ask({ do: action, id: value }); break;
      case 'menu': if (item) this.popup(this.menuOf(item), value); break;
      case 'launchpad': launchpad.toggle(); break;
      case 'trash': this.underglow.panels.open({ url: 'shell:RecycleBinFolder' }); break;
      case 'trash-menu': this.popup([{ label: 'Open', click: () => this.act('trash') }, { label: 'Empty Trash…', enabled: Boolean(sh.status.trash), click: () => sh.helper.ask({ do: 'trash', empty: true }, 120000) }], value); break;
      case 'dock-menu': this.popup([...[['stay', 'Always Show'], ['smart', 'Make Way for Windows'], ['hide', 'Hide When Not Used']].map(([behavior, label]) => ({ label, type: 'radio', checked: this.settings().behavior === behavior, click: () => this.underglow.settings.set({ dock: { behavior } }) })), { type: 'separator' }, { label: 'Dock Settings…', click: () => this.underglow.openSettings?.('dock') }], value); break;
      case 'order': if (Array.isArray(value)) this.keep(value.map((key) => items.find((i) => i.key === key)?.app && { ...items.find((i) => i.key === key).app, name: items.find((i) => i.key === key).name }).filter(Boolean)); break;
      case 'trash-files': for (const file of Array.isArray(value) ? value : []) if (typeof file === 'string' && path.isAbsolute(file)) shell.trashItem(file).catch((error) => console.warn('[dock] not put in the trash:', error.message)); break;
      case 'favorite-files': launchpad.addFiles(Array.isArray(value) ? value : []); break;
      case 'add-files': this.addFiles(Array.isArray(value) ? value : []); break;
      default: break;
    }
  }

  addFiles(files) {
    const pins = [...this.pins()];
    for (const file of files) {
      if (typeof file !== 'string' || !path.isAbsolute(file) || !fs.existsSync(file) || pins.some((p) => keyOf(p) === file.toLowerCase())) continue;
      pins.push({ name: path.basename(file).replace(/\.(lnk|exe)$/i, ''), path: file, target: file });
    }
    this.keep(pins);
  }

  menuOf(item) {
    const { shell: sh, launchpad } = this.underglow;
    const pins = this.pins();
    return [
      ...item.windows.slice(0, 12).map((w) => ({ label: w.title.slice(0, 60).replace(/&/g, '&&'), type: 'checkbox', checked: w.isFront, click: () => sh.helper.ask({ do: 'activate', id: w.id }) })),
      ...(item.windows.length ? [{ type: 'separator' }] : []),
      { label: item.windows.length ? 'New Window' : 'Open', click: () => this.open(item) },
      item.isKept ? { label: 'Remove from Dock', click: () => this.keep(pins.filter((p) => keyOf(p) !== item.key)) } : { label: 'Keep in Dock', click: () => this.keep([...pins, item.app]) },
      ...(launchpad.isFavorite(item.app) ? [] : [{ label: 'Add to Favorites', click: () => launchpad.add([{ ...item.app, name: item.name }]) }]),
      ...(item.windows.length ? [{ type: 'separator' }, { label: 'Hide', click: () => { for (const w of item.windows) sh.helper.ask({ do: 'minimize', id: w.id }); } }, { label: 'Quit', click: () => { for (const w of item.windows) sh.helper.ask({ do: 'close', id: w.id }); } }] : []),
    ];
  }

  async popup(template, at) {
    if (!this.win) return;
    this.menuOpen = true;
    await this.win.popup(template, at);
    this.menuOpen = false;
  }
}

module.exports = { Dock, dockItems, clickOf };
