// Sound Effects: the music app's own sound played again through effects (nightcore, 8D, reverb, an equalizer…) by
// iBaila's helper (helpers/effects.ps1). The helper hears the app alone, turns the app itself down to −80 dB in the
// Volume Mixer and plays the effected sound on the default output. So the app must always be turned back up:
//   - on quit, `off` is sent and the quit waits (at most 3 s) for the helper to say it's done;
//   - on Windows' log off or shut down, `off` too;
//   - if Underglow or the helper was killed while the app was down, effects-down.txt in Underglow's folder still says "down", and
//     the next start sends `restore`, which finds the app's sessions at −80 dB and puts them back at 100%.
// If Underglow never runs again after such a crash, Settings › Sound › Volume mixer › Reset brings the app back.
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const { app, BrowserWindow, ipcMain, screen, systemPreferences } = require('electron');
const { Helper } = require('./helper');

const STYLE = {
  nightcore: false, slowed: false, eightD: false, bassBoost: false, nextRoom: false, echo: false, wide: false,
  reverb: false, room: 'hall', reverbAmount: 0.4, pitch: 0, equalizer: false, gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  preset: 'Flat',
};
const TILES = ['nightcore', 'slowed', 'eightD', 'bassBoost', 'nextRoom', 'echo', 'wide'];
const ROOMS = ['room', 'hall', 'cathedral'];
const WIDTH = 360;
const QUIT_WAIT_MS = 3000;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const number = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);

/** The saved effects in STYLE's key order (the page compares them with the defaults as JSON), every value checked. */
function styleOf(saved = {}) {
  const s = {};
  for (const key of Object.keys(STYLE)) s[key] = key in saved ? saved[key] : STYLE[key];
  for (const key of [...TILES, 'reverb', 'equalizer']) s[key] = Boolean(s[key]);
  s.room = ROOMS.includes(s.room) ? s.room : 'hall';
  s.reverbAmount = clamp(number(s.reverbAmount, 0.4), 0.05, 1);
  s.pitch = clamp(Math.round(number(s.pitch, 0)), -6, 6);
  const gains = Array.isArray(s.gains) && s.gains.length === 10 ? s.gains : STYLE.gains;
  s.gains = gains.map((g) => clamp(Math.round(number(g, 0)), -12, 12));
  s.preset = typeof s.preset === 'string' ? s.preset : 'Custom';
  return s;
}

const isOn = (s) => TILES.some((key) => s[key]) || s.reverb || s.pitch !== 0 || (s.equalizer && s.gains.some((g) => g !== 0));

/** The helper's settings line (preset is the panel's alone). */
function lineOf(s) {
  const bit = (v) => (v ? 1 : 0);
  return [...TILES.map((key) => `${key}=${bit(s[key])}`), `reverb=${bit(s.reverb)}`, `room=${s.room}`,
    `reverbAmount=${s.reverbAmount}`, `pitch=${s.pitch}`, `equalizer=${bit(s.equalizer)}`, `gains=${s.gains.join(',')}`].join(';');
}

/** The program a song plays from, as the helpers name it (no ".exe"), from Windows' name for the player. A browser
 *  is the whole browser: every tab's sound goes through the effects. null for players the helpers can't find. */
function exeOf(appId = '') {
  const a = String(appId).toLowerCase();
  if (!a) return null;
  if (a.includes('spotify')) return 'Spotify';
  if (a.includes('itunes')) return 'iTunes';
  if (a.includes('applemusic')) return 'AppleMusic';
  if (/msedge|edge/.test(a)) return 'msedge';
  if (a.includes('chrome')) return 'chrome';
  if (/firefox|308046b0af4a39cb/.test(a)) return 'firefox';
  if (a.includes('brave')) return 'brave';
  if (a.includes('opera')) return 'opera';
  if (a.includes('vivaldi')) return 'vivaldi';
  if (/(^|[^a-z])arc([^a-z]|$)/.test(a)) return 'Arc';
  if (a.endsWith('.exe')) return path.basename(appId).replace(/\.exe$/i, '');
  return null;
}

class Effects extends EventEmitter {
  constructor(underglow) {
    super();
    this.underglow = underglow;
    this.helper = new Helper('effects', path.join(underglow.src, 'helpers', 'run.ps1'), ['-Helper', 'effects']);
    this.exe = null;          // the app the effects run on now, or null
    this.line = '';
    this.startedAt = 0;
    this.lastApp = '';        // the player of the last song heard: kept through the gaps between songs
    this.holding = false;     // quitting, once the app is back up
    this.quitReady = false;
    this.win = null;
    this.opening = false;
    this.closedAt = 0;
    this.bottom = 0;
    this.area = null;
    this.marker = path.join(app.getPath('userData'), 'effects-down.txt');

    this.helper.on('line', (line) => this.heard(line));
    this.helper.on('ended', () => {
      const ranLong = this.exe && Date.now() - this.startedAt > 10000;
      this.exe = null;
      this.line = '';
      this.emit('running', false);
      if (this.holding) { this.release(); return; }
      if (ranLong) setTimeout(() => this.apply(), 1000);
    });
    this.recover();
    this.answers();
    this.watchSessionEnd();
  }

  style() { return styleOf(this.underglow.settings.get().soundEffects); }

  running() { return Boolean(this.exe); }

  /** Underglow or the helper went away while the app was turned down: it's found and turned back up. */
  recover() {
    let marker = '';
    try { marker = fs.readFileSync(this.marker, 'utf8').trim(); } catch { /* none: nothing was down */ }
    if (marker !== 'down') return;
    console.log('[effects] the music app was left turned down: turning it back up');
    this.helper.write('restore');
  }

  heard(line) {
    if (line.started) console.log(`[effects] on ${line.started}`);
    else if (line.error) console.warn(`[effects] ${line.error}`);
    else if ('restored' in line) console.log(`[effects] turned ${line.restored} back up`);
    else if (line.off && this.holding) this.release();
  }

  /** The helper told what to do now: the effects on the song's app, new settings, or off. */
  apply() {
    if (this.holding) return;
    const songApp = this.underglow.nowPlaying.song?.app;
    if (songApp) this.lastApp = songApp;
    const style = this.style();
    const exe = isOn(style) ? exeOf(this.lastApp) : null;
    const line = lineOf(style);
    if (!exe) {
      if (this.exe) { this.helper.write('off'); this.exe = null; this.line = ''; this.emit('running', false); }
      return;
    }
    if (exe !== this.exe) {
      this.helper.write(`on ${exe}|${line}`);
      this.exe = exe;
      this.line = line;
      this.startedAt = Date.now();
      this.emit('running', true);
      return;
    }
    if (line !== this.line) { this.helper.write(`set ${line}`); this.line = line; }
  }

  /** From main's before-quit: while effects run, the quit waits until the app is turned back up. True if held. */
  holdQuit(event) {
    if (this.quitReady || !this.exe) return false;
    event.preventDefault();
    if (this.holding) return true;
    this.holding = true;
    this.close();
    this.helper.write('off');
    this.quitTimer = setTimeout(() => this.release(), QUIT_WAIT_MS);
    return true;
  }

  release() {
    if (this.quitReady) return;
    clearTimeout(this.quitTimer);
    this.quitReady = true;
    this.exe = null;
    app.quit();
  }

  /** Windows logging off or shutting down: the app turned back up now, there may be no quit. */
  watchSessionEnd() {
    const watch = (win) => win.on('session-end', () => { if (this.exe) { this.helper.write('off'); this.exe = null; } });
    for (const win of BrowserWindow.getAllWindows()) watch(win);
    app.on('browser-window-created', (_event, win) => watch(win));
  }

  model() {
    const style = this.style();
    const point = this.win && !this.win.isDestroyed() ? this.win.getBounds() : null;
    const display = point ? screen.getDisplayMatching(point) : this.underglow.desk.display();
    let accent = '#0a84ff';
    try { accent = `#${systemPreferences.getAccentColor().slice(0, 6)}`; } catch { /* not on this system */ }
    return {
      style,
      defaults: styleOf(STYLE),
      on: isOn(style),
      accent,
      frost: this.underglow.frostUrl(),
      display: display.bounds,
      frostAmount: this.underglow.settings.get().desktop.frost,
    };
  }

  /** Every page that shows the effects told: the panel its model, the desktop player whether its button is lit. */
  publish() {
    const model = this.model();
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send('effects-model', model);
    this.underglow.desk?.send('effects-on', model.on);
  }

  change(patch) {
    this.underglow.settings.set({ soundEffects: styleOf({ ...this.style(), ...patch }) });
    this.apply();
    this.publish();
  }

  /** The panel, its bottom 30 px over the desktop player's button (`point`, the button's top middle on the screen). */
  toggle(point) {
    if (this.win) { this.close(); return; }
    if (this.opening || Date.now() - this.closedAt < 400) return;
    const x0 = number(point?.x, 0);
    const y0 = number(point?.y, 0);
    const area = this.area = screen.getDisplayNearestPoint({ x: Math.round(x0), y: Math.round(y0) }).workArea;
    const height = Math.min(720, area.height - 16);
    const x = Math.round(clamp(x0 - WIDTH / 2, area.x + 8, area.x + area.width - WIDTH - 8));
    this.bottom = Math.round(Math.min(y0 - 30, area.y + area.height - 8));
    const y = Math.max(area.y + 8, this.bottom - height);
    const win = this.win = new BrowserWindow({
      x, y, width: WIDTH, height, type: 'toolbar', frame: false, transparent: true, resizable: false,
      minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, hasShadow: false, show: false,
      alwaysOnTop: true, backgroundColor: '#00000000', title: 'Sound Effects',
      webPreferences: { preload: this.underglow.preload, sandbox: true, contextIsolation: true },
    });
    this.opening = true;
    // effects-fit shows it at its own height; this, if the page never says.
    win.webContents.once('did-finish-load', () => setTimeout(() => {
      if (!win.isDestroyed() && !win.isVisible()) { win.show(); win.focus(); }
      if (this.win === win) this.opening = false;
    }, 700));
    win.webContents.on('console-message', (event) => {
      if (event.level === 'error' || event.level === 'warning') console.warn(`[effects panel] ${event.message}`);
    });
    win.on('blur', () => { this.closedAt = Date.now(); this.close(); });
    win.on('closed', () => { if (this.win === win) { this.win = null; this.opening = false; } });
    win.loadURL(this.underglow.pageUrl('effects/effects.html'));
  }

  fit(sender, pixels) {
    const win = this.win;
    if (!win || win.isDestroyed() || sender !== win.webContents || !this.area) return;
    const height = Math.round(clamp(number(pixels, 400), 200, this.area.height - 16));
    const bounds = win.getBounds();
    const y = win.isVisible() ? bounds.y : Math.max(this.area.y + 8, this.bottom - height);
    win.setBounds({ x: bounds.x, y, width: bounds.width, height });
    win.show();
    win.focus();
    this.opening = false;
  }

  /** It fades (the page's own 150 ms), then goes. */
  close() {
    const win = this.win;
    if (!win) return;
    this.win = null;
    this.opening = false;
    if (win.isDestroyed()) return;
    win.webContents.send('effects-close');
    setTimeout(() => { if (!win.isDestroyed()) win.destroy(); }, 160);
  }

  answers() {
    ipcMain.handle('effects-model', () => this.model());
    ipcMain.on('effects-change', (event, patch) => {
      if (!this.win || event.sender !== this.win.webContents || !patch || typeof patch !== 'object') return;
      this.change(patch);
    });
    ipcMain.on('effects-reset', (event) => {
      if (!this.win || event.sender !== this.win.webContents) return;
      this.change({ ...STYLE });
    });
    ipcMain.on('effects-fit', (event, pixels) => this.fit(event.sender, pixels));
    ipcMain.on('effects-close', (event) => {
      if (this.win && event.sender === this.win.webContents) { this.closedAt = Date.now(); this.close(); }
    });
    ipcMain.on('effects-toggle', (_event, point) => this.toggle(point));
  }
}

module.exports = { Effects, exeOf, isOn, styleOf, lineOf };
