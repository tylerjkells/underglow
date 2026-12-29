// The windows of the bar, the dock, the notch and the launchpad, in a process of their own (panelhost.js). A Panel stands
// here for each and is used as a BrowserWindow is, as far as those four need one; their pages' messages arrive on
// ipcMain as any page's do, from the panel's webContents, and their questions are answered by handle().
const crypto = require('crypto');
const net = require('net');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const { app, ipcMain, shell } = require('electron');
const { readLines, writeLine } = require('./lines');

const QUICK_MS = 10000;
const RESTART_MS = 1000;
const REST_MS = 30000;       // after it ended three times in a row right away
const PASSED_ON = ['setShape', 'moveTop', 'focus', 'setFocusable', 'setIgnoreMouseEvents', 'setAlwaysOnTop'];

class Panel extends EventEmitter {
  constructor(panels, id, options) {
    super();
    const { x, y, width, height } = options;
    Object.assign(this, { panels, id, bounds: { x, y, width, height }, visible: false, gone: false, loading: true });
    const tell = (message) => { if (!this.gone) panels.tell({ id, ...message }); };
    this.tell = tell;
    this.webContents = Object.assign(new EventEmitter(), {
      isDestroyed: () => this.gone,
      isLoading: () => this.loading,
      send: (channel, ...args) => tell({ type: 'send', channel, args }),
      startDrag: ({ file, icon }) => tell({ type: 'drag', file, icon: icon.toDataURL() }),
      executeJavaScript: (code) => panels.ask({ type: 'eval', id, code }),
      capturePage: async () => { const png = await panels.ask({ type: 'picture', id }); return { toPNG: () => Buffer.from(png, 'base64') }; },
    });
    for (const method of PASSED_ON) this[method] = (...args) => tell({ type: 'call', method, args });
  }

  isDestroyed() { return this.gone; }
  isVisible() { return this.visible && !this.gone; }
  /** Where it was put: its process keeps it there. */
  getBounds() { return { ...this.bounds }; }
  setBounds(bounds) { this.bounds = { ...bounds }; this.tell({ type: 'call', method: 'setBounds', args: [bounds] }); }
  show() { this.visible = true; this.tell({ type: 'call', method: 'show', args: [] }); }
  showInactive() { this.visible = true; this.tell({ type: 'call', method: 'showInactive', args: [] }); }
  hide() { this.visible = false; this.tell({ type: 'call', method: 'hide', args: [] }); }
  destroy() { this.tell({ type: 'call', method: 'destroy', args: [] }); this.end(); }
  end() { if (this.gone) return; this.gone = true; this.visible = false; this.panels.all.delete(this.id); this.emit('closed'); }

  /** A menu on it, `template` as Menu.buildFromTemplate takes it; resolves once it closed. */
  async popup(template, { x = 0, y = 0 } = {}) {
    const items = template.map(({ click, ...item }) => item);
    const picked = await this.panels.ask({ type: 'menu', id: this.id, items, x: Math.round(x), y: Math.round(y) });
    if (picked) template[picked.n]?.click?.({ checked: picked.checked });
  }
}

class Panels {
  /** `i18n()`: the words for the pages; `onLost()`: its process ended by itself, and the windows are to be made again. */
  constructor({ src, preload, i18n, onLost }) {
    Object.assign(this, { src, preload, i18n, onLost, all: new Map(), answers: new Map(), waiting: new Map(), host: null, ids: 0, seq: 0, failures: 0, isOver: false });
  }

  make({ page, bounds, focusable = false, title }) {
    this.start();
    const options = {
      ...bounds, frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false, thickFrame: false, resizable: false, movable: false,
      minimizable: false, maximizable: false, fullscreenable: false, focusable, skipTaskbar: true, alwaysOnTop: true, type: 'toolbar', title,
    };
    const panel = new Panel(this, ++this.ids, options);
    this.all.set(panel.id, panel);
    this.tell({ type: 'make', id: panel.id, page, options });
    return panel;
  }

  /** Answers a panel page's `invoke`, as ipcMain.handle does. */
  handle(channel, answer) { this.answers.set(channel, answer); }

  dialog(kind, options) { return this.ask({ type: 'dialog', kind, options }); }

  /** Opens { app } (an app's id), { path } or { url }. */
  open(what) {
    if (this.host?.socket) this.tell({ type: 'open', ...what });
    else if (what.app) spawn('explorer.exe', [`shell:AppsFolder\\${what.app}`], { detached: true, stdio: 'ignore' }).unref();
    else if (what.path) shell.openPath(what.path);
    else if (what.url) shell.openExternal(what.url).catch(() => {});
  }

  ask(message) {
    return new Promise((resolve) => {
      if (!this.host || this.isOver) { resolve(null); return; }
      const seq = ++this.seq;
      this.waiting.set(seq, resolve);
      this.tell({ ...message, seq });
    });
  }

  tell(message) {
    const { host } = this;
    if (!host || this.isOver) return;
    const line = JSON.stringify(message);
    if (host.socket) writeLine(host.socket, line); else host.queue.push(line);
  }

  start() {
    if (this.host || this.isOver) return;
    const pipe = `\\\\.\\pipe\\underglow-panels-${process.pid}-${Date.now()}`;
    const token = crypto.randomBytes(24).toString('hex');
    const host = this.host = { child: null, server: null, socket: null, queue: [], startedAt: Date.now() };
    this.tell({ type: 'config', src: this.src, preload: this.preload, i18n: this.i18n() });
    host.server = net.createServer((socket) => {
      if (host.socket || this.host !== host) { socket.destroy(); return; }
      let trusted = false;
      readLines(socket, (line) => {
        let message;
        try { message = JSON.parse(line); } catch { return; }
        if (trusted) { this.heard(message); return; }
        if (message.type !== 'hello' || typeof message.token !== 'string' || message.token.length !== token.length
          || !crypto.timingSafeEqual(Buffer.from(message.token), Buffer.from(token))) { socket.destroy(); return; }
        trusted = true;
        host.socket = socket;
        host.server.close();   // no one else may connect
        for (const queued of host.queue) writeLine(socket, queued);
        host.queue = [];
      });
    });
    host.server.on('error', (error) => console.warn('[panels] pipe:', error.message));
    host.server.listen(pipe, () => {
      if (this.host !== host) { host.server.close(); return; }
      const args = [...(app.isPackaged ? [] : [app.getAppPath()]), '--underglow-panels', `--underglow-pipe=${pipe}`];
      const child = host.child = spawn(process.execPath, args, { stdio: 'ignore', windowsHide: true, env: { ...process.env, UNDERGLOW_PANELS_TOKEN: token } });
      child.on('error', (error) => console.warn('[panels] their process did not start:', error.message));
      child.on('exit', (code) => this.ended(host, code));
    });
  }

  ended(host, code) {
    try { host.server.close(); } catch { /* closed */ }
    if (this.host !== host) return;
    this.host = null;
    for (const resolve of this.waiting.values()) resolve(null);
    this.waiting.clear();
    for (const panel of [...this.all.values()]) panel.end();
    if (this.isOver) return;
    this.failures = Date.now() - host.startedAt < QUICK_MS ? this.failures + 1 : 0;
    console.warn(`[panels] their process ended (${code})`);
    setTimeout(() => { if (!this.isOver) this.onLost(); }, this.failures >= 3 ? REST_MS : RESTART_MS);
  }

  heard(m) {
    if (m.type === 'log') { console.warn(m.text); return; }
    if (m.type === 'answer') { this.waiting.get(m.seq)?.(m.value); this.waiting.delete(m.seq); return; }
    const panel = this.all.get(m.id);
    if (m.type === 'ask') {
      const event = { sender: panel?.webContents };
      Promise.resolve(panel ? this.answers.get(m.channel)?.(event, ...m.args) : null).catch(() => null).then((value) => this.tell({ type: 'reply', seq: m.seq, value: value ?? null }));
      return;
    }
    if (!panel) return;
    if (m.type === 'ipc') ipcMain.emit(m.channel, { sender: panel.webContents }, ...m.args);
    else if (m.type === 'event') {
      if (m.name === 'did-finish-load') panel.loading = false;
      if (m.name === 'closed') panel.end(); else if (m.name === 'render-process-gone') panel.webContents.emit(m.name); else panel.emit(m.name);
    }
  }

  stop() {
    this.isOver = true;
    const { host } = this;
    for (const resolve of this.waiting.values()) resolve(null);
    this.waiting.clear();
    if (!host) return;
    if (host.socket) host.socket.end(); else host.child?.kill();
  }
}

module.exports = { Panels, Panel };
