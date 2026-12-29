// Clear the desk (the desktop player's moon button): the wallpaper drawn over every window like a curtain, on every
// display, with Underglow's own windows and the light above it; then the live wallpaper's clip over the curtain, in a
// window of the wallpaper's process (livewall.js night). Pressed again, or another app's window brought to the front, and
// the curtain opens.
const { BrowserWindow, ipcMain, screen } = require('electron');
const frost = require('./frost');

const FRONT_GRACE_MS = 1500;
const OPEN_FALLBACK_MS = 2000;
const NIGHT_OVER_MS = 1200;   // the clip's windows said nothing of being gone: the curtain opens all the same

const handleOf = (win) => { const b = win.getNativeWindowHandle(); return String(b.length >= 8 ? b.readBigUInt64LE(0) : b.readUInt32LE(0)); };

class ClearDesk {
  constructor(underglow) {
    this.underglow = underglow;
    this.active = false;
    this.curtains = new Map();   // webContents id → { win, closed }
    this.begunAt = 0;
    this.opening = null;         // the curtain about to open, once the clip is gone
    this.lifted = [];
    underglow.nowPlaying.on('line', (line) => { if ('front' in line) this.front(line.front); });
    this.answers();
  }

  toggle() { if (this.active) this.end(); else this.begin(); }

  begin() {
    this.active = true;
    this.begunAt = Date.now();
    this.underglow.keepDown();   // the helper stops keeping the desktop windows down: they go over the curtain
    for (const display of screen.getAllDisplays()) this.open(display);
    this.underglow.nowPlaying.command('watch-front on');
    this.underglow.desk?.send('desk-clear', true);
  }

  open(display) {
    const win = new BrowserWindow({
      ...display.bounds, type: 'toolbar', frame: false, transparent: true, resizable: false, movable: false,
      minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, hasShadow: false, show: false,
      focusable: false, alwaysOnTop: true, enableLargerThanScreen: true, backgroundColor: '#00000000', title: 'Underglow',
      webPreferences: { preload: this.underglow.preload, sandbox: true, contextIsolation: true, backgroundThrottling: false },
    });
    win.setAlwaysOnTop(true, 'screen-saver');
    const entry = { win, display: display.id, closed: false };
    this.curtains.set(win.webContents.id, entry);
    win.once('ready-to-show', () => {
      if (win.isDestroyed() || !this.active) return;
      win.showInactive();
      win.setBounds(display.bounds);
      this.lift();
      setTimeout(() => this.lift(), 600);
      win.webContents.send('curtain-close', { picture: frost.wallpaperUrl(this.underglow.pageUrl) });
    });
    win.on('closed', () => {
      for (const [id, e] of this.curtains) if (e === entry) this.curtains.delete(id);
      if (!this.active && this.curtains.size === 0) this.lower();
    });
    win.loadURL(this.underglow.pageUrl('curtain/curtain.html'));
  }

  /** Underglow's windows over the curtain: the player, clock, playlist and the panels it opens, then the light. */
  lift() {
    if (!this.active) return;
    const { underglow } = this;
    this.lifted = [underglow.desk?.win, ...underglow.widgets.map((w) => w.win), underglow.artist?.win, underglow.effects?.win]
      .filter((w) => w && !w.isDestroyed());
    for (const win of this.lifted) { win.setAlwaysOnTop(true, 'screen-saver'); win.moveTop(); }
    for (const light of underglow.lights?.byId?.values() || []) {
      for (const edge of light.edges.values()) if (!edge.isDestroyed()) edge.moveTop();
    }
  }

  /** A window opened while the desk is clear (the artist page, the effects): over the curtain too. */
  adopt(win) {
    if (!this.active || !win || win.isDestroyed()) return;
    win.setAlwaysOnTop(true, 'screen-saver');
    win.moveTop();
    this.lifted.push(win);
  }

  end() {
    if (!this.active) return;
    this.active = false;
    this.underglow.nowPlaying.command('watch-front off');
    this.underglow.desk?.send('desk-clear', false);
    const leaving = [...this.curtains.values()];
    const open = () => {
      if (this.opening !== open) return;
      this.opening = null;
      clearTimeout(timer);
      this.drawBack(leaving);
    };
    const timer = setTimeout(open, NIGHT_OVER_MS);
    this.opening = open;
    const hasClip = this.underglow.livewall?.night(null);
    this.setCurtained(false);
    if (!hasClip) open();
  }

  /** The clip is back to the wallpaper and its windows are gone: now the curtain goes. */
  nightOver() { this.opening?.(); }

  drawBack(curtains) {
    for (const { win } of curtains) {
      if (win.isDestroyed()) continue;
      win.webContents.send('curtain-open');
      setTimeout(() => { if (!win.isDestroyed()) win.destroy(); }, OPEN_FALLBACK_MS);
    }
    if (this.curtains.size === 0) this.lower();
  }

  /** The curtains gone: Underglow's windows back where they live, just above the desktop. */
  lower() {
    const always = new Set([this.underglow.effects?.win].filter(Boolean));
    for (const win of this.lifted) if (!win.isDestroyed() && !always.has(win)) win.setAlwaysOnTop(false);
    this.lifted = [];
    this.underglow.keepDown();
  }

  /** Another app came to the front: the curtain opens for it. */
  front(pid) {
    if (!this.active || Date.now() - this.begunAt < FRONT_GRACE_MS) return;
    if (!pid || pid === process.pid) return;
    this.end();
  }

  setCurtained(on) {
    const wall = this.underglow.livewall;
    if (!wall || wall.curtained === on) return;
    wall.curtained = on;
    wall.push();
  }

  answers() {
    ipcMain.on('curtain-closed', (event) => {
      const entry = this.curtains.get(event.sender.id);
      if (!entry || !this.active) return;
      entry.closed = true;
      if (![...this.curtains.values()].every((e) => e.closed)) return;
      this.setCurtained(true);
      this.underglow.livewall?.night(Object.fromEntries([...this.curtains.values()].map((e) => [e.display, handleOf(e.win)])));
    });
    ipcMain.on('curtain-opened', (event) => {
      const entry = this.curtains.get(event.sender.id);
      if (entry && !entry.win.isDestroyed()) entry.win.destroy();
    });
  }
}

module.exports = { ClearDesk };
