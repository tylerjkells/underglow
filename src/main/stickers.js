// Stickers: pictures cut out of their background (stickermaker/, U²-Net in the page) and stuck on the desktop player,
// the clock or the playlist. Kept in <userData>/Stickers: one PNG each and stickers.json, the list. A sticker dragged
// out of its window is carried by a little window of its own that follows the pointer, and dropped on whichever
// part it lands on.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, dialog, ipcMain, Menu, screen } = require('electron');

const SPOTS = ['player', 'clock', 'playlist'];
const DROP_ORDER = ['clock', 'playlist', 'player'];   // the small ones first: they sit over the player
const MAKE_TIMEOUT_MS = 60000;
const MAKER_IDLE_MS = 30000;
const LARGEST_PICTURE = 60 * 1024 * 1024;
const FILE = /^[0-9a-f-]{12}\.png$/;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const number = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);

class Stickers {
  constructor(underglow) {
    this.underglow = underglow;
    this.folder = path.join(app.getPath('userData'), 'Stickers');
    this.listFile = path.join(this.folder, 'stickers.json');
    this.parts = new Map();   // spot → () => its window (they come and go with the settings)
    this.items = [];
    this.selected = null;
    this.saveTimer = null;
    this.maker = null;
    this.makerReady = null;
    this.jobs = new Map();    // id → { resolve, timer }
    this.idleTimer = null;
    this.carrier = null;
    this.carryTimer = null;
    this.load();
    this.answers();
  }

  register(spot, windowOf) { this.parts.set(spot, windowOf); }

  windowOf(spot) {
    const win = this.parts.get(spot)?.();
    return win && !win.isDestroyed() ? win : null;
  }

  /** The PNG for a /sticker/<file> request, or null. */
  fileOf(name) { return FILE.test(name) ? path.join(this.folder, name) : null; }

  load() {
    try {
      const saved = JSON.parse(fs.readFileSync(this.listFile, 'utf8'));
      this.items = (saved.items || []).map((item) => this.checked(item)).filter(Boolean);
      this.selected = this.items.some((s) => s.id === saved.selected) ? saved.selected : null;
    } catch { this.items = []; }
  }

  /** An item with every field as it should be, or null for one that can't be shown. */
  checked(item) {
    if (!item || typeof item.id !== 'string' || !FILE.test(item.file || '')) return null;
    return {
      id: item.id,
      file: item.file,
      aspect: clamp(number(item.aspect, 1), 0.05, 20),
      spot: SPOTS.includes(item.spot) ? item.spot : 'player',
      x: clamp(number(item.x, 0.5), 0, 1),
      y: clamp(number(item.y, 0.5), 0, 1),
      size: clamp(number(item.size, 0.2), 0.03, 0.9),
      angle: clamp(number(item.angle, 0), -Math.PI * 4, Math.PI * 4),
    };
  }

  save() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      try {
        fs.mkdirSync(this.folder, { recursive: true });
        fs.writeFileSync(this.listFile, JSON.stringify({ items: this.items, selected: this.selected }, null, 1));
      } catch (error) { console.warn('[stickers] could not save:', error.message); }
    }, 400);
  }

  state() { return { items: this.items, selected: this.selected }; }

  broadcast() {
    const state = this.state();
    for (const spot of SPOTS) this.windowOf(spot)?.webContents.send('stickers', state);
  }

  changed() { this.save(); this.broadcast(); }

  // ---- making one ------------------------------------------------------------------------------------------

  async add(parent) {
    const options = {
      title: 'Choose a picture to make a sticker of',
      properties: ['openFile'],
      filters: [{ name: 'Pictures', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'heic', 'avif'] }],
    };
    const settings = this.underglow.settingsWin;
    const fromSettings = Boolean(parent && settings?.win === parent);
    if (fromSettings) settings.busy += 1;
    let answer;
    try {
      answer = parent && !parent.isDestroyed() ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
    } finally { if (fromSettings) settings.busy -= 1; }
    const { canceled, filePaths } = answer;
    if (!canceled && filePaths[0]) await this.addFile(filePaths[0]);
  }

  /** A sticker made of the picture at `picture`, put on the player (or the first part that's showing). */
  async addFile(picture) {
    let bytes;
    try {
      if (fs.statSync(picture).size > LARGEST_PICTURE) { console.warn('[stickers] that picture is too big'); return; }
      bytes = fs.readFileSync(picture);
    } catch (error) { console.warn('[stickers] could not read the picture:', error.message); return; }
    const id = crypto.randomUUID();
    const made = await this.make(id, bytes);
    if (made.error) { console.warn(`[stickers] could not make it: ${made.error}`); return; }
    const file = `${id.slice(0, 12)}.png`;
    try {
      fs.mkdirSync(this.folder, { recursive: true });
      fs.writeFileSync(path.join(this.folder, file), Buffer.from(made.png instanceof ArrayBuffer ? new Uint8Array(made.png) : made.png));
    } catch (error) { console.warn('[stickers] could not save it:', error.message); return; }
    const spot = this.windowOf('player') ? 'player' : (SPOTS.find((s) => this.windowOf(s)) || 'player');
    const onPlayer = spot === 'player';
    this.items.push(this.checked({
      id, file, aspect: made.width / Math.max(made.height, 1), spot,
      x: onPlayer ? 0.83 : 0.5, y: onPlayer ? 0.78 : 0.5, size: onPlayer ? 0.11 : 0.3, angle: (Math.random() - 0.5) * 0.24,
    }));
    this.selected = id;
    this.changed();
    console.log(`[stickers] made one${made.cutOut ? ', cut out' : ' (no subject found: the whole picture)'}`);
  }

  /** The hidden page that cuts the picture out, made on the first job and let go when idle. */
  makerWindow() {
    if (this.maker && !this.maker.isDestroyed()) return this.makerReady;
    const win = this.maker = new BrowserWindow({
      show: false, width: 200, height: 200,
      webPreferences: { preload: this.underglow.preload, sandbox: true, contextIsolation: true, backgroundThrottling: false },
    });
    this.makerReady = new Promise((resolve) => {
      const ready = (event) => { if (event.sender === win.webContents) { ipcMain.removeListener('sticker-maker-ready', ready); resolve(); } };
      ipcMain.on('sticker-maker-ready', ready);
    });
    win.webContents.on('console-message', (event) => {
      if (event.level === 'error' || event.level === 'warning') console.warn(`[sticker maker] ${event.message}`);
    });
    win.on('closed', () => { if (this.maker === win) this.maker = null; });
    win.loadURL(this.underglow.pageUrl('stickermaker/maker.html'));
    return this.makerReady;
  }

  async make(id, bytes) {
    clearTimeout(this.idleTimer);
    await this.makerWindow();
    return new Promise((resolve) => {
      const timer = setTimeout(() => { this.jobs.delete(id); resolve({ error: 'took too long' }); this.idle(); }, MAKE_TIMEOUT_MS);
      this.jobs.set(id, { resolve, timer });
      this.maker.webContents.send('sticker-make', { id, bytes });
    });
  }

  idle() {
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      if (this.jobs.size === 0 && this.maker && !this.maker.isDestroyed()) this.maker.destroy();
    }, MAKER_IDLE_MS);
  }

  // ---- carrying one between windows ------------------------------------------------------------------------

  carry({ id, x, y, width, height, angle }) {
    const item = this.items.find((s) => s.id === id);
    if (!item) return;
    const side = Math.ceil(Math.hypot(number(width, 80), number(height, 80))) + 8;
    const pointer = screen.getCursorScreenPoint();
    const offset = { x: number(x, pointer.x) - pointer.x, y: number(y, pointer.y) - pointer.y };
    const place = () => {
      const p = screen.getCursorScreenPoint();
      return { x: Math.round(p.x + offset.x - side / 2), y: Math.round(p.y + offset.y - side / 2), width: side, height: side };
    };
    this.endCarry();
    const win = this.carrier = new BrowserWindow({
      ...place(), frame: false, transparent: true, focusable: false, resizable: false, skipTaskbar: true,
      hasShadow: false, alwaysOnTop: true, show: false, backgroundColor: '#00000000',
      webPreferences: { sandbox: true, contextIsolation: true },
    });
    win.setIgnoreMouseEvents(true);
    win.setAlwaysOnTop(true, 'screen-saver');
    const query = new URLSearchParams({
      file: item.file, angle: String(number(angle, 0)), w: String(Math.round(number(width, 80))), h: String(Math.round(number(height, 80))),
    });
    win.loadURL(this.underglow.pageUrl(`stickers/carrier.html?${query}`));
    win.once('ready-to-show', () => { if (!win.isDestroyed()) win.showInactive(); });
    this.carryTimer = setInterval(() => { if (!win.isDestroyed()) win.setBounds(place()); }, 16);
  }

  endCarry() {
    clearInterval(this.carryTimer);
    this.carryTimer = null;
    const win = this.carrier;
    this.carrier = null;
    if (win && !win.isDestroyed()) win.destroy();
  }

  /** Dropped at (x, y) on the screen: onto the part that's there, if any. */
  drop({ id, x, y, width }) {
    this.endCarry();
    const index = this.items.findIndex((s) => s.id === id);
    if (index < 0) return false;
    const point = { x: number(x, -1e6), y: number(y, -1e6) };
    for (const spot of DROP_ORDER) {
      const win = this.windowOf(spot);
      if (!win || !win.isVisible()) continue;
      const b = win.getBounds();
      if (point.x < b.x || point.y < b.y || point.x > b.x + b.width || point.y > b.y + b.height) continue;
      const [item] = this.items.splice(index, 1);
      this.items.push({
        ...item, spot, x: clamp((point.x - b.x) / b.width, 0, 1), y: clamp((point.y - b.y) / b.height, 0, 1),
        size: clamp(number(width, 80) / b.width, 0.03, 0.9),
      });
      this.selected = id;
      this.changed();
      return true;
    }
    return false;
  }

  // ---- the rest --------------------------------------------------------------------------------------------

  remove(id) {
    const item = this.items.find((s) => s.id === id);
    if (!item) return;
    this.items = this.items.filter((s) => s.id !== id);
    if (this.selected === id) this.selected = null;
    fs.rm(path.join(this.folder, item.file), { force: true }, () => {});
    this.changed();
  }

  removeAll() {
    for (const item of this.items) fs.rm(path.join(this.folder, item.file), { force: true }, () => {});
    this.items = [];
    this.selected = null;
    this.changed();
  }

  menu(event, id) {
    if (!this.items.some((s) => s.id === id)) return;
    const win = BrowserWindow.fromWebContents(event.sender);
    Menu.buildFromTemplate([
      { label: 'Bring to Front', click: () => {
        const index = this.items.findIndex((s) => s.id === id);
        if (index >= 0) { this.items.push(...this.items.splice(index, 1)); this.changed(); }
      } },
      { label: 'Delete Sticker', click: () => this.remove(id) },
      { type: 'separator' },
      { label: 'Add Sticker…', click: () => this.add(null) },
    ]).popup(win ? { window: win } : {});
  }

  answers() {
    ipcMain.handle('stickers-get', () => this.state());
    ipcMain.on('stickers-select', (_event, id) => {
      const next = this.items.some((s) => s.id === id) ? id : null;
      if (next === this.selected) return;
      this.selected = next;
      this.changed();
    });
    ipcMain.on('stickers-update', (_event, item) => {
      const index = this.items.findIndex((s) => s.id === item?.id);
      if (index < 0) return;
      const now = this.items[index];
      this.items[index] = this.checked({ ...now, ...item, id: now.id, file: now.file, spot: now.spot });
      this.changed();
    });
    ipcMain.on('stickers-carry', (_event, carried) => this.carry(carried || {}));
    ipcMain.handle('stickers-drop', (_event, dropped) => this.drop(dropped || {}));
    ipcMain.on('stickers-drop', () => this.endCarry());   // back inside its window mid-carry (iBaila missed this)
    ipcMain.on('stickers-menu', (event, id) => this.menu(event, id));
    ipcMain.on('stickers-add', (event) => this.add(BrowserWindow.fromWebContents(event.sender)));
    ipcMain.on('stickers-remove-all', () => this.removeAll());
    ipcMain.on('sticker-made', (event, made) => {
      if (!this.maker || event.sender !== this.maker.webContents) return;
      const job = this.jobs.get(made?.id);
      if (!job) return;
      this.jobs.delete(made.id);
      clearTimeout(job.timer);
      job.resolve(made);
      this.idle();
    });
  }
}

module.exports = { Stickers };
