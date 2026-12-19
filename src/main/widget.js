// The small windows that sit on the desktop beside the player (the clock, the playlist panel): see-through, frameless,
// never taking the focus, kept just above the desktop under every app. Each keeps its middle in its settings
// (`<part>.place`, fractions of the display's work area) and is moved by dragging it.
const { BrowserWindow, Menu, screen } = require('electron');

const DRAG_MS = 8;
const DRAG_IDLE_TICKS = 250;   // a drag that hears nothing for ~2 s ends by itself
const PRESS_WAIT_MS = 250;

/** Fit for the screen: the pages' designs are made for a 1440×900 work area or larger. */
function fitAt(display) {
  const area = display.workArea;
  return Math.min(Math.max(Math.min(area.width / 1440, area.height / 900), 0.55), 1);
}

/** A window that never takes the focus gets a mouse button's release without its press: the press is made up, so the
 *  page's clicks and drags start on the first try. */
function keepPresses(contents, isMoving) {
  let down = false;
  let heldSince = 0;
  contents.on('input-event', (_event, input) => {
    if (input.type === 'mouseDown') { down = true; heldSince = 0; return; }
    if (input.type === 'mouseUp') {
      if (!down) {
        const at = { x: input.x ?? 0, y: input.y ?? 0, button: 'left', clickCount: 1 };
        contents.sendInputEvent({ type: 'mouseDown', ...at });
        contents.sendInputEvent({ type: 'mouseUp', ...at });
      }
      down = false;
      heldSince = 0;
      return;
    }
    if (input.type === 'mouseMove') {
      const held = (input.modifiers || []).includes('leftbuttondown');
      if (!held || down || isMoving()) { heldSince = 0; return; }
      if (!heldSince) { heldSince = Date.now(); return; }
      if (Date.now() - heldSince > PRESS_WAIT_MS) {
        down = true;
        contents.sendInputEvent({ type: 'mouseDown', x: input.x ?? 0, y: input.y ?? 0, button: 'left', clickCount: 1 });
      }
    }
  });
}

class DeskWidget {
  /** `part`: its settings' key ('clock', 'playlist'); `page`: its page under src; `size`: the first size, before the
   *  page says its own; `defaultPlace`: its middle until dragged. */
  constructor(underglow, { part, page, size, defaultPlace, rect = 'workArea', overhang = 0 }) {
    this.underglow = underglow;
    this.rect = rect;
    this.overhang = overhang;
    this.part = part;
    this.page = page;
    this.size = size;
    this.defaultPlace = defaultPlace;
    this.win = null;
    this.drag = null;
    this.movedAt = 0;
  }

  settings() { return this.underglow.settings.get()[this.part] || {}; }

  display() {
    const { mainDisplay } = this.underglow.settings.get();
    const id = mainDisplay?.id ?? mainDisplay;
    return screen.getAllDisplays().find((d) => d.id === id || (mainDisplay?.label && d.label === mainDisplay.label))
      || screen.getPrimaryDisplay();
  }

  fit() { return fitAt(this.win ? screen.getDisplayMatching(this.win.getBounds()) : this.display()); }

  /** Open while switched on, closed while off; told its style when it changes. */
  sync() {
    const on = this.settings().isOn && this.underglow.settings.get().isEnabled !== false;
    if (on && !this.win) this.open();
    else if (!on && this.win) this.close();
    else if (this.win) { this.placeAt(this.win.getBounds()); this.restyle(); }
  }

  /** What the page is told when the settings change: each widget its own. */
  restyle() {}

  /** The window's bounds for a size: its middle at its place, inside the work area. */
  boundsFor({ width, height }, display = this.display()) {
    const area = display[this.rect];
    const [fx, fy] = Array.isArray(this.settings().place) ? this.settings().place : this.defaultPlace;
    const x = Math.round(area.x + area.width * fx - width / 2);
    const y = Math.round(area.y + area.height * fy - height / 2);
    const o = this.overhang;
    return {
      x: Math.min(Math.max(x, area.x - o), area.x + area.width - width + o),
      y: Math.min(Math.max(y, area.y - o), area.y + area.height - height + o),
      width: Math.round(width),
      height: Math.round(height),
    };
  }

  placeAt(size) {
    if (!this.win || this.drag) return;
    const next = this.boundsFor(size, this.display());
    const now = this.win.getBounds();
    if (Math.abs(next.x - now.x) + Math.abs(next.y - now.y) + Math.abs(next.width - now.width) + Math.abs(next.height - now.height) > 0) {
      this.win.setBounds(next);
    }
  }

  /** The page measured itself: the window takes that size, unless dragging or within 3 px. */
  resize({ width, height }) {
    if (!this.win || this.drag || !(width > 0) || !(height > 0)) return;
    const now = this.win.getBounds();
    if (Math.abs(now.width - width) <= 3 && Math.abs(now.height - height) <= 3) return;
    this.size = { width, height };
    this.placeAt(this.size);
  }

  open() {
    const win = this.win = new BrowserWindow({
      ...this.boundsFor(this.size),
      type: 'toolbar',
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      hasShadow: false,
      show: false,
      focusable: false,
      alwaysOnTop: false,
      backgroundColor: '#00000000',
      title: 'Underglow',
      webPreferences: { preload: this.underglow.preload, sandbox: true, contextIsolation: true, backgroundThrottling: false },
    });
    keepPresses(win.webContents, () => Boolean(this.drag) || Date.now() - this.movedAt < 1500);
    win.once('ready-to-show', () => { win.showInactive(); this.underglow.keepDown?.(); });
    win.on('closed', () => { if (this.win === win) { this.win = null; this.underglow.keepDown?.(); } });
    win.webContents.on('console-message', (event) => {
      if (event.level === 'error' || event.level === 'warning') console.warn(`[${this.part}] ${event.message}`);
    });
    win.webContents.on('render-process-gone', (_event, details) => {
      console.warn(`[${this.part}] page gone (${details.reason}): opening it again`);
      this.close();
      setTimeout(() => this.sync(), 1000);
    });
    win.loadURL(this.underglow.pageUrl(this.page));
  }

  close() {
    this.stopDrag();
    const win = this.win;
    this.win = null;
    if (win && !win.isDestroyed()) win.destroy();
    this.underglow.keepDown?.();
  }

  send(channel, value) {
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send(channel, value);
  }

  /** Whether a message came from this widget's own page. */
  owns(event) { return Boolean(this.win) && event.sender === this.win.webContents; }

  handle() {
    if (!this.win || this.win.isDestroyed() || !this.win.isVisible()) return null;
    const buffer = this.win.getNativeWindowHandle();
    return buffer.length >= 8 ? buffer.readBigUInt64LE(0).toString() : String(buffer.readUInt32LE(0));
  }

  /** Dragging: the window follows the pointer from where it was taken; its middle is kept when let go. */
  dragging(phase) {
    if (phase === 'start') {
      if (!this.win || this.settings().locked || this.drag) return;
      const cursor = screen.getCursorScreenPoint();
      const b = this.win.getBounds();
      this.drag = { dx: cursor.x - b.x, dy: cursor.y - b.y, last: cursor, idle: 0 };
      this.drag.timer = setInterval(() => {
        if (!this.win) { this.stopDrag(); return; }
        const c = screen.getCursorScreenPoint();
        if (c.x === this.drag.last.x && c.y === this.drag.last.y) {
          if (++this.drag.idle > DRAG_IDLE_TICKS) this.dragging('end');
          return;
        }
        this.drag.last = c;
        this.drag.idle = 0;
        const now = this.win.getBounds();
        this.win.setBounds({ x: c.x - this.drag.dx, y: c.y - this.drag.dy, width: now.width, height: now.height });
      }, DRAG_MS);
      return;
    }
    if (!this.drag) return;
    this.stopDrag();
    const b = this.win.getBounds();
    const area = screen.getDisplayMatching(b)[this.rect];
    const clamp01 = (v) => Math.min(Math.max(v, 0), 1);
    const place = [clamp01((b.x + b.width / 2 - area.x) / area.width), clamp01((b.y + b.height / 2 - area.y) / area.height)];
    this.underglow.settings.set({ [this.part]: { place: place.map((v) => Math.round(v * 10000) / 10000) } });
  }

  stopDrag() {
    if (this.drag) clearInterval(this.drag.timer);
    if (this.drag) this.movedAt = Date.now();
    this.drag = null;
  }

  /** A menu over a window that never takes the focus: it takes it while the menu is open. */
  popup(template) {
    const win = this.win;
    if (!win) return;
    win.setFocusable(true);
    win.focus();
    Menu.buildFromTemplate(template).popup({ window: win, callback: () => { if (!win.isDestroyed()) { win.setFocusable(false); win.blur(); } } });
  }
}

module.exports = { DeskWidget, fitAt, keepPresses };
