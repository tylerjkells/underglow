// The song's words in a corner of the screen, over the apps (cornerlyrics/), to sing along while working. Clicks pass
// through it, it never takes the keyboard, and it fades from under the pointer; a shortcut moves it to the next corner.
// Shown while a song with words plays and, unless set to always, only when apps hide the desktop player.
const { BrowserWindow, ipcMain, screen } = require('electron');
const { keepPresses } = require('./presses');

const CORNERS = [['bottomRight', 'Bottom right'], ['bottomLeft', 'Bottom left'], ['topLeft', 'Top left'], ['topRight', 'Top right']];
const PLACES = [...CORNERS, ['notch', 'In the notch']];   // or under the notch (main/notch.js), without a card of its own
const WIDTH = 500;
const HEIGHT = 250;
const MARGIN = 14;
const HIDDEN_SHARE = 0.35;    // this much of the player behind apps, and its own words can't be followed
const POINTER_MS = 50;
const LEAVE_MS = 350;         // the page's fade, before its window goes

const cornerOf = (corner) => (CORNERS.some(([id]) => id === corner) ? corner : CORNERS[0][0]);
/** The place after this one; the notch among them while it is on. */
const nextCorner = (corner, hasNotch = false) => {
  const places = hasNotch ? PLACES : CORNERS;
  const at = places.findIndex(([id]) => id === corner);
  return places[(at < 0 ? 1 : at + 1) % places.length][0];
};

/** Where a window of this size stands in a corner of `area`. */
function placeIn(area, corner, { width, height }) {
  const [vertical, horizontal] = /^(bottom|top)(Right|Left)$/.exec(cornerOf(corner)).slice(1);
  return {
    x: Math.round(horizontal === 'Right' ? area.x + area.width - width - MARGIN : area.x + MARGIN),
    y: Math.round(vertical === 'bottom' ? area.y + area.height - height - MARGIN : area.y + MARGIN),
    width, height,
  };
}

/** The share (0 to 1) of `box` that the windows hide: a grid of points looked at, near enough for this. */
function shareHidden(rects, box) {
  const across = 12, down = 8;
  let hidden = 0;
  for (let i = 0; i < across; i++) for (let j = 0; j < down; j++) {
    const px = box.x + ((i + 0.5) / across) * box.width;
    const py = box.y + ((j + 0.5) / down) * box.height;
    if (rects.some(([x, y, w, h]) => px >= x && px < x + w && py >= y && py < y + h)) hidden++;
  }
  return hidden / (across * down);
}

class CornerLyrics {
  constructor(underglow) {
    this.underglow = underglow;
    this.part = 'cornerlyrics';
    this.win = null;
    this.hasWords = false;
    this.shown = false;
    this.card = null;       // the words' own place in the window, from the page
    this.buttons = null;    // and its buttons', which take clicks
    this.under = false;
    this.solid = false;
    const mine = (event) => this.win && event.sender === this.win.webContents;
    ipcMain.handle('corner-hello', (event) => (mine(event) ? { style: this.settings(), now: underglow.desk.now() } : null));
    ipcMain.on('corner-words', (event, has) => { if (mine(event)) { this.hasWords = Boolean(has); this.update(); } });
    ipcMain.on('corner-card', (event, card, buttons) => { if (mine(event)) { this.card = card; this.buttons = buttons; } });
  }

  settings() { return this.underglow.settings.get().cornerLyrics; }

  /** What hides the desktop player is watched for only when it matters. */
  needsCover() { return Boolean(this.settings().isOn && this.settings().when !== 'always'); }

  sync() {
    const { isOn } = this.settings();
    if (isOn && !this.win) this.open();
    else if (!isOn && this.win) this.close();
    if (this.win) { this.fit(); this.send('corner-style', this.settings()); this.update(); }
    this.underglow.livewall?.watchCover();
  }

  bounds() {
    const { size, corner } = this.settings();
    const area = this.underglow.desk.display().workArea;
    const scale = 0.7 + 0.6 * (size ?? 0.5);
    const drift = this.underglow.care?.offset() || { x: 0, y: 0 };
    const at = placeIn(area, corner, { width: Math.min(Math.round(WIDTH * scale), area.width - 2 * MARGIN), height: Math.min(Math.round(HEIGHT * scale), area.height - 2 * MARGIN) });
    return { ...at, x: at.x + drift.x, y: at.y + drift.y };
  }

  fit() {
    const next = this.bounds();
    const now = this.win.getBounds();
    if (['x', 'y', 'width', 'height'].some((k) => next[k] !== now[k])) this.win.setBounds(next);
  }

  open() {
    this.hasWords = false;
    this.shown = false;
    const win = this.win = new BrowserWindow({
      ...this.bounds(), show: false, frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false,
      resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false, focusable: false,
      skipTaskbar: true, alwaysOnTop: true, type: 'toolbar', title: 'Underglow Lyrics',
      webPreferences: { preload: this.underglow.preload, sandbox: true, contextIsolation: true, backgroundThrottling: false },
    });
    win.setIgnoreMouseEvents(true);
    win.setAlwaysOnTop(true, 'floating');
    keepPresses(win.webContents, () => false);
    win.on('closed', () => { if (this.win === win) { this.win = null; this.shown = false; this.solid = false; clearInterval(this.pointerTimer); } });
    win.webContents.on('console-message', (event) => { if (event.level === 'error' || event.level === 'warning') console.warn(`[corner lyrics] ${event.message}`); });
    win.webContents.on('render-process-gone', () => { this.close(); setTimeout(() => this.sync(), 1000); });
    win.loadURL(this.underglow.pageUrl('cornerlyrics/corner.html'));
  }

  close() {
    clearInterval(this.pointerTimer);
    clearTimeout(this.leaveTimer);
    const win = this.win;
    this.win = null;
    this.shown = false;
    if (win && !win.isDestroyed()) win.destroy();
  }

  send(channel, value) { if (this.win && !this.win.isDestroyed()) this.win.webContents.send(channel, value); }

  /** The player is off, or enough of it is behind apps. */
  playerHidden() {
    const desk = this.underglow.desk?.win;
    if (!desk || desk.isDestroyed() || !desk.isVisible()) return true;
    return shareHidden(this.underglow.livewall?.cover || [], screen.dipToScreenRect(null, desk.getBounds())) >= HIDDEN_SHARE;
  }

  /** An app fills the display and the user has Underglow step aside then. */
  steppedAside() {
    if (!this.underglow.settings.get().energy.hideInFullScreen) return false;
    const d = screen.dipToScreenRect(null, this.underglow.desk.display().bounds);
    return this.underglow.fullscreen.some((r) => {
      const [x, y, w, h] = Array.isArray(r) ? r : [r.x, r.y, r.width, r.height];
      return x < d.x + d.width && y < d.y + d.height && x + w > d.x && y + h > d.y;
    });
  }

  /** Shown or hidden, as things are now. */
  update() {
    if (!this.win) return;
    const wanted = Boolean(this.hasWords && this.underglow.nowPlaying.song?.playing && !this.underglow.away
      && !this.steppedAside() && (this.settings().when === 'always' || this.playerHidden()));
    const inNotch = this.inNotch();
    this.underglow.notch?.showLyrics(wanted && inNotch);
    const show = wanted && !inNotch;
    if (show === this.shown) return;
    this.shown = show;
    this.send('corner-show', show);
    clearTimeout(this.leaveTimer);
    clearInterval(this.pointerTimer);
    if (show) {
      this.win.showInactive();
      this.pointerTimer = setInterval(() => this.feelPointer(), POINTER_MS);
    } else {
      if (this.solid) { this.solid = false; this.win.setIgnoreMouseEvents(true); }
      this.leaveTimer = setTimeout(() => { if (this.win && !this.shown) this.win.hide(); }, LEAVE_MS);
    }
  }

  feelPointer() {
    if (!this.win || !this.card) return;
    const p = screen.getCursorScreenPoint();
    const b = this.win.getBounds();
    const over = (box, room) => Boolean(box) && p.x - b.x >= box.x - room && p.y - b.y >= box.y - room && p.x - b.x <= box.x + box.width + room && p.y - b.y <= box.y + box.height + room;
    const solid = over(this.buttons, 1);
    if (solid !== this.solid) { this.solid = solid; this.win.setIgnoreMouseEvents(!solid); }
    const under = !solid && over(this.card, 6);
    if (under !== this.under) { this.under = under; this.send('corner-under', under); }
  }

  /** Shown under the notch rather than in a corner. */
  inNotch() { return this.settings().corner === 'notch' && Boolean(this.underglow.settings.get().notch?.isOn); }

  move(corner = nextCorner(this.settings().corner, Boolean(this.underglow.settings.get().notch?.isOn))) {
    // Asked to move while off: turned on where it is.
    this.underglow.settings.set({ cornerLyrics: this.settings().isOn ? { corner } : { isOn: true } });
  }

  toggle() { this.underglow.settings.set({ cornerLyrics: { isOn: !this.settings().isOn } }); }

  /** The words were picked by hand ("Which song is this?"): asked for again. */
  again() { this.send('corner-again', true); }
}

module.exports = { CornerLyrics, CORNERS, PLACES, nextCorner, placeIn, shareHidden };
