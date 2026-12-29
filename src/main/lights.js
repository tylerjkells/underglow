// The light's windows: for each display, a hidden page (light/light.html) that runs the light, and four see-through,
// click-through windows along the screen's edges that it draws into. The page opens the edge windows itself
// (window.open, by name: light-top, light-bottom, light-left, light-right) and draws in each; this process places them,
// from the layout it sends the page first.
const { BrowserWindow, screen } = require('electron');
const { holdPlace } = require('./holdplace');

const EDGE_WINDOW = {
  show: false,
  frame: false,
  transparent: true,
  backgroundColor: '#00000000',
  hasShadow: false,
  resizable: false,
  movable: false,
  minimizable: false,
  maximizable: false,
  fullscreenable: false,
  focusable: false,
  skipTaskbar: true,
  alwaysOnTop: true,
  type: 'toolbar',
  webPreferences: { backgroundThrottling: false },
};

/** The edge windows for a display, deep enough for the light's softest glow (`reach` in points). Worked out in whole
 *  DIPs, so each window sits exactly where the page is told it is; the page gets them in the screen's own pixels.
 *  The sides run the whole height, overlapping the top and bottom, so no corner is left out. */
function layoutOf(display, reach) {
  const { x, y, width, height } = display.bounds;
  const dpr = display.scaleFactor;
  const depth = Math.min(Math.ceil((Math.ceil(reach * dpr) + 2) / dpr), Math.floor(Math.min(width, height) / 2));
  const rects = {
    top: { x: 0, y: 0, width, height: depth },
    bottom: { x: 0, y: height - depth, width, height: depth },
    left: { x: 0, y: 0, width: depth, height },
    right: { x: width - depth, y: 0, width: depth, height },
  };
  const bounds = {};
  for (const [edge, r] of Object.entries(rects)) bounds[edge] = { x: x + r.x, y: y + r.y, width: r.width, height: r.height };
  return {
    page: {
      width,
      height,
      dpr,
      windows: Object.entries(rects).map(([edge, r]) => ({ edge, x: r.x * dpr, y: r.y * dpr, width: r.width * dpr, height: r.height * dpr })),
    },
    bounds,
  };
}

class DisplayLight {
  constructor(display, context) {
    this.display = display;
    this.context = context;
    this.edges = new Map();
    this.layout = null;
    this.ready = false;
    this.steppedAside = false;

    this.host = new BrowserWindow({
      show: false,
      skipTaskbar: true,
      webPreferences: { preload: context.preload, sandbox: true, contextIsolation: true, backgroundThrottling: false },
    });
    const contents = this.host.webContents;
    contents.setWindowOpenHandler(({ frameName }) => (
      frameName.startsWith('light-') ? { action: 'allow', overrideBrowserWindowOptions: EDGE_WINDOW } : { action: 'deny' }
    ));
    contents.on('did-create-window', (win, { frameName }) => this.adopt(win, frameName.slice('light-'.length)));
    contents.on('did-finish-load', () => {
      this.ready = true;
      this.layout = null;   // a fresh page knows nothing yet
      this.sync();
      for (const [channel, value] of context.initial()) this.send(channel, value);
    });
    contents.on('render-process-gone', (_event, details) => {
      console.warn(`[lights] display ${display.id}: page gone (${details.reason})`);
      context.onLost?.(this);
    });
    contents.on('console-message', (event) => {
      if (event.level === 'error' || event.level === 'warning') console.warn(`[light ${display.id}] ${event.message}`);
    });
    this.host.loadURL(context.url);
  }

  owns(sender) { return !this.host.isDestroyed() && this.host.webContents === sender; }

  /** An edge window the page just opened: placed, made click-through, kept above everything, shown without focus. */
  adopt(win, edge) {
    this.edges.set(edge, win);
    win.setIgnoreMouseEvents(true);
    win.setAlwaysOnTop(true, 'screen-saver');
    win.on('closed', () => { if (this.edges.get(edge) === win) this.edges.delete(edge); });
    this.place(edge, win);
    holdPlace(win, () => this.layout?.bounds[edge]);
    win.showInactive();
  }

  place(edge, win) {
    const bounds = this.layout?.bounds[edge];
    if (bounds && !win.isDestroyed()) win.setBounds(bounds);
  }

  /** The layout for the current style and display, sent (and the windows moved) only when it changed; then the style.
   *  An app filling this display (with "hide in full screen" on) fades the light out here alone. */
  sync() {
    if (!this.ready) return;
    const style = this.steppedAside ? { ...this.context.style(), isOn: false } : this.context.style();
    const next = layoutOf(this.display, this.context.reachOf(style));
    if (JSON.stringify(next) !== JSON.stringify(this.layout)) {
      this.layout = next;
      this.send('light-layout', next.page);
      for (const [edge, win] of this.edges) this.place(edge, win);
    }
    this.send('style', style);
  }

  send(channel, value) {
    if (!this.host.isDestroyed()) this.host.webContents.send(channel, value);
  }

  destroy() {
    for (const win of this.edges.values()) if (!win.isDestroyed()) win.destroy();
    this.edges.clear();
    if (!this.host.isDestroyed()) this.host.destroy();
  }
}

class Lights {
  constructor(context) {
    this.context = { ...context, onLost: (light) => this.lost(light.host.webContents) };
    this.byId = new Map();
    this.timer = null;
  }

  start() {
    this.rebuild();
    for (const name of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(name, () => this.later());
  }

  later() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.rebuild(), 500);
  }

  /** One light per display that isn't hidden; a kept display's light follows its new size and scale. */
  rebuild() {
    const hidden = new Set((this.context.style().hiddenDisplays || []).map(String));
    const wanted = screen.getAllDisplays().filter((d) => !hidden.has(String(d.id)));
    for (const [id, light] of this.byId) {
      if (!wanted.some((d) => d.id === id)) { light.destroy(); this.byId.delete(id); }
    }
    for (const display of wanted) {
      const kept = this.byId.get(display.id);
      if (kept) { kept.display = display; kept.sync(); } else this.byId.set(display.id, new DisplayLight(display, this.context));
    }
  }

  sync() { this.rebuild(); }

  /** The displays an app fills now (the helper's rects, in its own pixels: DIPs, or the screen's pixels): their lights
   *  step aside while `hide` is on. */
  stepAside(rects, hide) {
    const covered = new Set();
    for (const r of hide ? rects : []) {
      const middle = { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
      const inside = (d, p) => p.x >= d.bounds.x && p.x < d.bounds.x + d.bounds.width && p.y >= d.bounds.y && p.y < d.bounds.y + d.bounds.height;
      const displays = screen.getAllDisplays();
      const found = displays.find((d) => inside(d, middle)) || displays.find((d) => inside(d, screen.screenToDipPoint(middle)));
      if (found) covered.add(found.id);
    }
    for (const [id, light] of this.byId) {
      const aside = covered.has(id);
      if (aside !== light.steppedAside) { light.steppedAside = aside; light.sync(); }
    }
  }

  send(channel, value) {
    for (const light of this.byId.values()) light.send(channel, value);
  }

  /** A display's light lost its graphics (driver reset, sleep) or its page: made afresh. */
  lost(sender) {
    for (const [id, light] of this.byId) {
      if (light.owns(sender)) { light.destroy(); this.byId.delete(id); }
    }
    this.later();
  }

  destroy() {
    clearTimeout(this.timer);
    for (const light of this.byId.values()) light.destroy();
    this.byId.clear();
  }
}

module.exports = { Lights };
