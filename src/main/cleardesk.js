// Clear the desk (the desktop player's moon button): the wallpaper drawn over every window like a curtain, on every
// display, with Underglow's own windows and the light above it; then the live wallpaper's clip over the curtain. Pressed
// again, or another app's window brought to the front, and the curtain opens.
const { BrowserWindow, ipcMain, screen } = require('electron');
const frost = require('./frost');

const FRONT_GRACE_MS = 1500;
const OPEN_FALLBACK_MS = 2000;

class ClearDesk {
  constructor(underglow) {
    this.underglow = underglow;
    this.active = false;
    this.curtains = new Map();   // webContents id → { win, closed }
    this.begunAt = 0;
    this.lifted = [];
    underglow.nowPlaying.on('line', (line) => { if ('front' in line) this.front(line.front); });
    this.answers();
  }

  toggle() { if (this.active) this.end(); else this.begin(); }

  /** What the curtain shows: the Windows wallpaper, and over it the clip playing on the desktop or the user's video. */
  media() {
    const wall = this.underglow.livewall;
    const playing = Boolean(this.underglow.nowPlaying.song?.playing);
    const top = wall?.top();
    return {
      picture: frost.wallpaperUrl(this.underglow.pageUrl),
      clip: (playing && top?.url) || wall?.base()?.url || null,
    };
  }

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
    const entry = { win, closed: false };
    this.curtains.set(win.webContents.id, entry);
    win.once('ready-to-show', () => {
      if (win.isDestroyed() || !this.active) return;
      win.showInactive();
      win.setBounds(display.bounds);
      this.lift();
      setTimeout(() => this.lift(), 600);
      win.webContents.send('curtain-close', this.media());
    });
    win.on('closed', () => {
      for (const [id, e] of this.curtains) if (e === entry) this.curtains.delete(id);
      if (!this.active && this.curtains.size === 0) this.lower();
    });
    win.loadURL(this.underglow.pageUrl('curtain/curtain.html'));
  }

  /** Underglow's windows over the curtain: the player, clock, playlist and the panels it opens, then the light. */
  lift() {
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
    this.setCurtained(false);
    for (const { win } of this.curtains.values()) {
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
      if ([...this.curtains.values()].every((e) => e.closed)) this.setCurtained(true);
    });
    ipcMain.on('curtain-opened', (event) => {
      const entry = this.curtains.get(event.sender.id);
      if (entry && !entry.win.isDestroyed()) entry.win.destroy();
    });
  }
}

module.exports = { ClearDesk };
