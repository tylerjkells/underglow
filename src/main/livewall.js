// The live wallpaper (wallpaper/wallpaper.html, iBaila's page): one window per display, put into the desktop itself,
// above the Windows wallpaper and beneath the icons (helpers/desktop-layer.ps1). It shows the Windows wallpaper, the
// user's own video over it (if one is chosen), and over that the playing song's clip; the desktop player's wallpaper
// button switches the clips on and off, and its dots pick among the song's clips.
// The windows live in a process of their own (wallhost.js), as iBaila's do: their video is drawn by its own graphics
// process, which the player's hover and animations can't hold back. This side decides what they show and tells it.
const path = require('path');
const net = require('net');
const { readLines, writeLine } = require('./lines');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { app, ipcMain, powerMonitor, screen } = require('electron');
const clips = require('./clips');
const { hides } = require('./covering');
const frost = require('./frost');

const STOP_DELAY_MS = 1400;
const HOST_STOP_MS = 3000;      // the wallpaper's process is ended this long after it was told to go
const HOST_RESTART_MS = 3000;   // and started again this long after it ended by itself
const HOST_QUICK_MS = 15000;    // ending this soon after starting counts as failing to start
const COVER_SLACK = 9;          // Windows 11 rounds a window's corners by 8 points: they, and a thin seam, still count as hidden
const HOST_TRIES = 5;           // failing to start this many times in a row, it is left off until Underglow restarts

class LiveWall {
  constructor(underglow) {
    this.underglow = underglow;
    this.host = null;           // the wallpaper's process: { child, server, socket, queue, startedAt }
    this.shown = '';            // the last 'show' it was told, not told again unchanged
    this.failures = 0;
    this.evals = new Map();     // test hook: id → resolve
    this.song = { key: '', choices: [], chosen: 0, title: '', artist: '' };
    this.clip = null;           // the song's clip on disk: { name, kind, source }
    this.status = { isOn: false, state: 'off', fraction: 0 };
    this.away = false;
    this.nightAbove = null;     // the desk cleared: display id → the curtain's window there, for the clip to lie over
    this.nightTold = '';
    this.cover = [];
    this.stopTimer = null;
    this.findFor = '';
    this.coverOn = false;
    this.answers();
    for (const [event, away] of [['lock-screen', true], ['suspend', true], ['unlock-screen', false], ['resume', false]]) {
      powerMonitor.on(event, () => { this.away = away; this.push(); });
    }
    const rebuild = () => setTimeout(() => this.push(), 300);
    screen.on('display-added', rebuild);
    screen.on('display-removed', rebuild);
    screen.on('display-metrics-changed', rebuild);
  }

  wall() { return this.underglow.settings.get().wallpaper || {}; }

  // ---- the song's clip ------------------------------------------------------------------------------------------------
  /** A new song: its clips are looked for (if clips are on), and the first is fetched. */
  async heard(song) {
    const playing = song?.title ? clips.songKey(song.title, song.artist || '') : '';
    if (playing !== this.findFor) {
      this.findFor = playing;
      this.clip = null;
      this.song = { key: playing, choices: [], chosen: 0, title: song?.title || '', artist: song?.artist || '' };
      if (playing && this.wall().isOn) this.find();
      else this.setStatus();
    }
    this.push();
  }

  async find(artistOverride = null) {
    const wanted = this.findFor;
    const { title, artist } = this.song;
    this.setStatus({ state: 'finding' });
    try {
      const found = await clips.choicesFor(title, artist, artistOverride);
      if (this.findFor !== wanted) return;
      this.song = { ...this.song, key: found.key, choices: found.choices, chosen: found.chosen };
      if (!found.choices.length) { this.setStatus({ state: 'missing', notFound: artistOverride || artist }); this.push(); return; }
      await this.fetch(found.chosen);
    } catch (error) {
      console.warn('[wallpaper] clips not found:', error.message);
      if (this.findFor === wanted) this.setStatus({ state: 'idle' });
    }
  }

  async fetch(chosen) {
    const wanted = this.findFor;
    const clip = this.song.choices[chosen];
    if (!clip) return;
    this.song.chosen = chosen;
    this.setStatus({ state: 'fetching', fraction: 0, coming: chosen });
    try {
      const name = await clips.fileFor(clip, (fraction) => {
        if (this.findFor === wanted) this.setStatus({ state: 'fetching', fraction, coming: chosen });
      });
      if (this.findFor !== wanted || this.song.chosen !== chosen) return;
      this.clip = { name, kind: clip.kind, source: clip.source };
      console.log(`[wallpaper] ${clip.kind === 'musicVideo' ? 'the song\'s video' : `another video (${clip.title})`} for ${this.song.title}`);
      this.setStatus({ state: 'ready' });
      this.push();
    } catch (error) {
      console.warn('[wallpaper] clip not fetched:', error.message);
      if (this.findFor === wanted) this.setStatus({ state: 'idle' });
    }
  }

  /** The desktop's clip dots and the wallpaper button (desktop.js WallStatus). */
  setStatus(next = {}) {
    const isOn = Boolean(this.wall().isOn);
    this.status = {
      isOn,
      state: isOn ? (next.state || (this.clip ? 'ready' : this.song.key ? 'idle' : 'off')) : 'off',
      fraction: next.fraction ?? 0,
      choices: this.song.choices.length,
      chosen: this.clip ? this.song.chosen : -1,
      coming: next.coming ?? -1,
      notFound: next.notFound ?? null,
    };
    this.underglow.desk?.send('wall-status', this.status);
  }

  /** The clips were switched on or off, or the user's own video changed. */
  sync() {
    const on = Boolean(this.wall().isOn);
    if (on && this.song.key && !this.clip && this.status.state === 'off') this.find();
    this.setStatus(on && this.status.state !== 'off' ? { state: this.status.state, fraction: this.status.fraction } : {});
    this.push();
  }

  // ---- what each display shows ------------------------------------------------------------------------------------------
  /** The user's own video (base plane), if chosen and still there. */
  base() {
    const w = this.wall();
    const name = w.videoIsOn && w.video;
    if (!name || !this.underglow.videos?.has(name)) return null;
    return { id: name, name, url: this.underglow.pageUrl(`desktop-video/${name.split('/').map(encodeURIComponent).join('/')}`), kind: 'own' };
  }

  top() {
    if (!this.wall().isOn || !this.clip) return null;
    const { name, kind, source } = this.clip;
    return { id: name, name, url: this.underglow.pageUrl(`clip/${name}`), kind, source };
  }

  stateFor(display, displays) {
    const playing = Boolean(this.underglow.nowPlaying.song?.playing);
    const top = this.top();
    const covered = Boolean(this.curtained) || this.covers(display);
    return {
      beneath: frost.wallpaperUrl(this.underglow.pageUrl),
      top,
      topVisible: playing && Boolean(top),
      base: this.base(),
      darkness: this.wall().darkness ?? 0.5,
      running: { top: !this.away && playing, base: !this.away && !(playing && top) },
      covered,
      elsewhere: displays.some((d) => d.id !== display.id && !this.covers(d)),
    };
  }

  /** Whether the windows on the screen hide a whole display (all of its work area), one alone or several together. */
  covers(display) {
    return hides(this.cover, screen.dipToScreenRect(null, display.workArea), Math.ceil(COVER_SLACK * display.scaleFactor));
  }

  /** Something to show: the user's own video, or (clips on) a song, whose clip may still be on its way: the windows
   *  stay, showing the Windows wallpaper, rather than going and coming between songs. */
  wanted() {
    return Boolean(this.base() || (this.wall().isOn && (this.song.key || this.clip)));
  }

  displays() {
    const hidden = new Set(this.underglow.settings.get().hiddenDisplays || []);
    return screen.getAllDisplays().filter((d) => !hidden.has(d.label));
  }

  /** Every display told what to show, by the wallpaper's process (started if need be). */
  push() {
    if (!this.wanted()) {
      if (this.nightTold) this.tellNight();
      if (this.host && !this.stopTimer) {
        const displays = this.displays();
        this.tell({ type: 'show', displays: displays.map(shape), states: Object.fromEntries(displays.map((d) => [d.id, { ...this.stateFor(d, [d]), top: null, topVisible: false, base: null }])) });
        this.stopTimer = setTimeout(() => this.stop(), STOP_DELAY_MS);
      }
      return;
    }
    clearTimeout(this.stopTimer);
    this.stopTimer = null;
    this.watchCover();
    if (!this.startHost()) return;
    const displays = this.displays();
    this.tell({ type: 'show', displays: displays.map(shape), states: Object.fromEntries(displays.map((d) => [d.id, this.stateFor(d, displays)])) });
    this.tellNight();
  }

  /** The desk cleared: the clip over the curtain too, drawn by the wallpaper's process as on the desktop (drawn with the
   *  player and the light, it was held back by them); null once it is over. Whether there is any to wait for. */
  night(above) {
    const was = Boolean(this.nightAbove && this.nightTold);
    this.nightAbove = above;
    if (above) { this.push(); return Boolean(this.nightTold); }
    this.nightTold = '';
    if (was && this.host) this.tell({ type: 'night', displays: null });
    return was && Boolean(this.host);
  }

  tellNight() {
    if (!this.nightAbove) return;
    const displays = screen.getAllDisplays().filter((d) => this.nightAbove[d.id]);
    const states = Object.fromEntries(displays.map((d) => [d.id, { ...this.stateFor(d, [d]), covered: false, darkness: 0 }]));
    const message = { type: 'night', displays: displays.map(shape), states, above: this.nightAbove };
    const text = JSON.stringify(message);
    if (text === this.nightTold) return;
    this.nightTold = text;
    this.tell(message);
  }

  // ---- the wallpaper's process ----------------------------------------------------------------------------------------
  /** Started once, on a pipe of its own; it must say the secret it was given before it is told anything. */
  startHost() {
    if (this.host) return true;
    if (this.failures >= HOST_TRIES) return false;
    const pipe = `\\\\.\\pipe\\underglow-wallpaper-${process.pid}-${Date.now()}`;
    const token = crypto.randomBytes(24).toString('hex');
    const host = this.host = { child: null, server: null, socket: null, queue: [], startedAt: Date.now() };
    host.server = net.createServer((socket) => {
      if (host.socket || this.host !== host) { socket.destroy(); return; }
      let trusted = false;
      readLines(socket, (line) => {
        let message;
        try { message = JSON.parse(line); } catch { return; }
        if (!trusted) {
          if (message.type !== 'hello' || typeof message.token !== 'string' || message.token.length !== token.length
            || !crypto.timingSafeEqual(Buffer.from(message.token), Buffer.from(token))) { socket.destroy(); return; }
          trusted = true;
          host.socket = socket;
          host.server.close();   // no one else may connect
          for (const queued of host.queue) writeLine(socket, queued);
          host.queue = [];
          return;
        }
        this.heardFromHost(message);
      });
    });
    host.server.on('error', (error) => console.warn('[wallpaper] pipe:', error.message));
    host.server.listen(pipe, () => {
      if (this.host !== host) { host.server.close(); return; }
      const args = [...(app.isPackaged ? [] : [app.getAppPath()]), '--underglow-wallpaper', `--underglow-pipe=${pipe}`];
      const child = host.child = spawn(process.execPath, args, { stdio: 'ignore', windowsHide: true, env: { ...process.env, UNDERGLOW_WALL_TOKEN: token } });
      child.on('error', (error) => console.warn('[wallpaper] its process did not start:', error.message));
      child.on('exit', (code) => {
        try { host.server.close(); } catch { /* closed */ }
        if (this.host !== host) return;
        this.host = null;
        this.shown = '';
        this.nightTold = '';
        this.failures = Date.now() - host.startedAt < HOST_QUICK_MS ? this.failures + 1 : 0;
        console.warn(`[wallpaper] its process ended (${code})${this.failures >= HOST_TRIES ? ': left off' : ''}`);
        setTimeout(() => this.push(), HOST_RESTART_MS);
      });
    });
    this.tell({
      type: 'config',
      clips: clips.folder(),
      videos: this.underglow.videos?.folder() || path.join(app.getPath('userData'), 'Desktop Video'),
      beneath: frost.WALLPAPER,   // Windows' copy of its wallpaper (it may come later: asked for each time)
      preload: this.underglow.preload,
      layer: path.join(this.underglow.src, 'helpers', 'desktop-layer.ps1'),
      src: this.underglow.src,
    });
    return true;
  }

  /** A line to the wallpaper's process: written now, or kept for when it has said hello. A 'show' replaces any
   *  'show' still waiting, and one the same as the last is not sent at all. */
  tell(message) {
    const host = this.host;
    if (!host) return;
    if (message.type === 'show') {
      const text = JSON.stringify(message);
      if (text === this.shown) return;
      this.shown = text;
    }
    if (message.type === 'config') this.shown = '';
    const line = JSON.stringify(message);
    if (host.socket) { writeLine(host.socket, line); return; }   // ended: its exit restarts it
    if (message.type === 'config') host.queue.unshift(line);
    else if (message.type === 'show') host.queue = [...host.queue.filter((q) => !q.startsWith('{"type":"show"')), line];
    else host.queue.push(line);
  }

  heardFromHost(message) {
    if (message.type === 'log') console.log(String(message.text).slice(0, 2000));
    else if (message.type === 'night-shown') this.underglow.clearDesk?.lift();
    else if (message.type === 'night-over') this.underglow.clearDesk?.nightOver();
    else if (message.type === 'still') {
      // The still of the main display's wallpaper is what the glass of the panel blurs.
      if (message.display !== (this.underglow.playlist?.display().id ?? screen.getPrimaryDisplay().id)) return;
      frost.setStill(typeof message.data === 'string' && message.data.startsWith('data:image/') ? message.data : null);
      this.underglow.playlist?.publish();
    } else if (message.type === 'evaled') {
      this.evals.get(message.id)?.(message.answer);
      this.evals.delete(message.id);
    }
  }

  stopHost() {
    const host = this.host;
    this.host = null;
    this.shown = '';
    if (!host) return;
    try { host.socket?.end(); } catch { /* gone */ }
    try { host.server?.close(); } catch { /* closed */ }
    setTimeout(() => { try { host.child?.kill(); } catch { /* gone */ } }, HOST_STOP_MS).unref?.();
  }

  /** Test hook: code run in the first wallpaper page (`night`: the one over the curtain), its answer. */
  evalWall(code, timeoutMs = 120000, night = false) {
    if (!this.host?.socket) return Promise.resolve({ error: 'no wallpaper process' });
    const id = crypto.randomUUID();
    return new Promise((resolve) => {
      this.evals.set(id, resolve);
      setTimeout(() => { if (this.evals.delete(id)) resolve({ error: 'no answer' }); }, timeoutMs);
      this.tell({ type: 'eval', id, code, night });
    });
  }

  stop() {
    this.stopTimer = null;
    if (this.wanted()) return;
    this.stopHost();
    this.watchCover();
    frost.setStill(null);
    this.underglow.playlist?.publish();
  }

  answers() {
    ipcMain.handle('wall-status', () => this.status);
    ipcMain.on('wall-choose', (_event, index) => {
      const chosen = Number(index);
      if (!(chosen >= 0 && chosen < this.song.choices.length)) return;
      clips.choose(this.song.key, chosen);
      this.fetch(chosen);
    });
    ipcMain.on('wall-artist', (_event, name) => {
      if (typeof name === 'string' && name.trim() && this.song.title) this.find(name.trim().slice(0, 100));
    });
    ipcMain.handle('wall-storage', () => ({ bytes: clips.storage() }));
    ipcMain.handle('wall-clear', () => ({ bytes: clips.clear(this.clip?.name) }));
  }

  /** The helper watches what hides the desk while the wallpaper or the corner's lyrics (cornerlyrics.js) need it. */
  watchCover() {
    const on = this.wanted() || Boolean(this.underglow.cornerLyrics?.needsCover());
    if (on === this.coverOn) return;
    this.coverOn = on;
    if (!on) this.cover = [];
    this.underglow.nowPlaying.command(on ? `cover on ${process.pid}` : 'cover off');
  }

  /** What hides the desk, from the helper: whole windows, to pause the video behind them. */
  covered(rects) {
    this.cover = Array.isArray(rects) ? rects : [];
    this.push();
  }

  destroy() {
    const host = this.host;
    this.stopHost();
    try { host?.child?.kill(); } catch { /* gone */ }
  }
}

/** A display as the wallpaper's process needs it: where it is, in points and in the screen's own pixels. */
function shape(display) {
  return { id: display.id, bounds: display.bounds, pixels: screen.dipToScreenRect(null, display.bounds) };
}

module.exports = { LiveWall };
