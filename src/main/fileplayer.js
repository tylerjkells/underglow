// The user's own songs (a folder's), played in Underglow itself: one <audio> in a window never shown (player/, iBaila's
// page), whose media session gives Windows' flyout and the keyboard's media keys their say. The list, its order,
// shuffle and repeat live here. While a song is loaded Underglow "holds" what plays: the desktop shows this song, its
// buttons steer it, until another app starts playing or a song is picked to play in the music app.
const { BrowserWindow, ipcMain } = require('electron');

const OWN = /com\.underglow|^underglow$|electron/i;
const BACK_TO_START_S = 3;
const REPEAT_OUT = { off: 'None', one: 'Track', all: 'List' };
const REPEAT_IN = { None: 'off', Track: 'one', List: 'all' };

class FilePlayer {
  constructor(underglow) {
    this.underglow = underglow;
    this.win = null;
    this.ready = null;
    this.folderId = null;
    this.list = [];          // the folder's songs, in its order
    this.order = [];         // indexes into list, in the order they play
    this.at = -1;            // where in `order`
    this.loadId = 0;
    this.current = null;     // { id, index, song, thumb, thumbType }
    this.state = { playing: false, position: 0, duration: 0 };
    this.holding = false;
    this.shuffle = false;
    this.repeat = 'off';
    this.broken = new Set();
    this.sessions = [];
    underglow.nowPlaying.owner = this;
    underglow.nowPlaying.on('line', (line) => { if (Array.isArray(line.sessions)) this.sessions = line.sessions; });
    this.answers();
  }

  isOwn(app) { return OWN.test(app || ''); }

  /** The list's index of the song loaded, or null. */
  get index() { return this.holding && this.current ? this.current.index : null; }

  window() {
    if (this.win && !this.win.isDestroyed()) return this.ready;
    const win = this.win = new BrowserWindow({
      show: false, width: 200, height: 100, skipTaskbar: true, title: 'Underglow', frame: false,
      webPreferences: {
        preload: this.underglow.preload, sandbox: true, contextIsolation: true, backgroundThrottling: false,
        autoplayPolicy: 'no-user-gesture-required',
      },
    });
    this.ready = new Promise((resolve) => win.webContents.once('did-finish-load', resolve));
    win.on('closed', () => { if (this.win === win) { this.win = null; this.ready = null; this.holding = false; } });
    win.webContents.on('render-process-gone', (_event, details) => console.warn(`[files] player page gone: ${details.reason}`));
    win.loadURL(this.underglow.pageUrl('player/player.html'));
    return this.ready;
  }

  send(channel, payload) {
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send(channel, payload);
  }

  // ---- the list ---------------------------------------------------------------------------------------------------

  /** Plays a folder from one of its songs (its index in the folder). */
  async playFolder(folderId, index = 0) {
    const songs = await this.underglow.folders.songs(folderId);
    if (!songs.length) return false;
    if (folderId !== this.folderId || songs !== this.list) this.broken.clear();
    this.folderId = folderId;
    this.list = songs;
    const start = Math.min(Math.max(Number(index) || 0, 0), songs.length - 1);
    this.order = this.ordered(start);
    this.at = this.order.indexOf(start);
    await this.load(true);
    return true;
  }

  /** The order songs play in: the folder's, or shuffled with `first` leading. */
  ordered(first) {
    const all = this.list.map((_s, i) => i);
    if (!this.shuffle) return all;
    const rest = all.filter((i) => i !== first);
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [rest[i], rest[j]] = [rest[j], rest[i]];
    }
    return first == null ? rest : [first, ...rest];
  }

  async load(play, position = 0) {
    const index = this.order[this.at];
    const song = this.list[index];
    if (!song) return;
    const id = String(++this.loadId);
    const art = this.underglow.folders.artworkOf(song.path);
    const [, thumbType, thumb] = /^data:([^;]+);base64,(.*)$/.exec(art || '') || [];
    this.current = { id, index, song, thumb: thumb || null, thumbType: thumbType || null };
    this.state = { playing: false, position, duration: 0 };
    this.holding = true;
    if (play) this.pauseOthers();
    this.say({ changed: true, playing: play });
    await this.window();
    if (this.current?.id !== id) return;
    const enc = encodeURIComponent(song.path);
    this.send('player-load', {
      id, url: this.underglow.pageUrl(`song/${enc}`), play, position,
      song: { title: song.title, artist: song.artist, album: song.album, art: art ? this.underglow.pageUrl(`song-art/${enc}`) : null },
    });
  }

  /** Other apps playing pause: one place plays. */
  pauseOthers() {
    for (const session of this.sessions) {
      if (session.playing && !this.isOwn(session.app)) this.underglow.nowPlaying.command(`pause-app ${session.app}`);
    }
  }

  /** On to the next song (or back). Past the last one the list starts over, waiting, unless it repeats; songs that
   *  can't be played are passed over. `byUser` from the buttons, else the song ended. */
  async step(by, byUser) {
    if (!this.order.length) return;
    if (!byUser && this.repeat === 'one') {
      this.send('player-command', { action: 'seek', value: 0 });
      this.send('player-command', { action: 'play' });
      return;
    }
    let play = true;
    for (let tries = 0; tries < this.order.length; tries++) {
      let next = this.at + by;
      if (next >= this.order.length) { next = 0; if (this.repeat !== 'all') play = false; }
      if (next < 0) next = this.repeat === 'all' ? this.order.length - 1 : 0;
      this.at = next;
      if (!this.broken.has(this.order[next])) { await this.load(play); return; }
      by = Math.sign(by) || 1;
      if (next === 0 && by < 0) by = 1;
    }
    this.stop();
  }

  // ---- steering ---------------------------------------------------------------------------------------------------

  /** The helper's commands, while Underglow holds what plays: true when taken. */
  command(text) {
    const [what, value] = text.trim().split(/\s+/);
    switch (what) {
      case 'toggle': this.send('player-command', { action: this.state.playing ? 'pause' : 'play' }); if (!this.state.playing) this.pauseOthers(); return true;
      case 'play': this.send('player-command', { action: 'play' }); this.pauseOthers(); return true;
      case 'pause': this.send('player-command', { action: 'pause' }); return true;
      case 'next': this.step(1, true); return true;
      case 'previous':
        if (this.livePosition() > BACK_TO_START_S) this.send('player-command', { action: 'seek', value: 0 });
        else this.step(-1, true);
        return true;
      case 'seek': this.send('player-command', { action: 'seek', value: Number(value) || 0 }); return true;
      case 'shuffle': this.setShuffle(value === 'on'); return true;
      case 'repeat': this.repeat = REPEAT_IN[value] || 'off'; this.say(); return true;
      default: return false;
    }
  }

  setShuffle(on) {
    this.shuffle = on;
    const playing = this.order[this.at];
    this.order = this.ordered(playing);
    this.at = Math.max(this.order.indexOf(playing), 0);
    this.say();
  }

  livePosition() {
    const { position, playing, at } = this.state;
    return position + (playing && at ? (Date.now() - at) / 1000 : 0);
  }

  /** Another app began to play: Underglow's songs pause and let go. */
  outsideStarted() {
    this.send('player-command', { action: 'pause' });
    this.holding = false;
    this.state.playing = false;
    this.underglow.playlist?.publish();
  }

  /** A song is to play in the music app: Underglow's songs pause and let go, and Windows' word is heard again. */
  release() {
    if (!this.holding) return;
    this.outsideStarted();
    this.underglow.nowPlaying.resync();
  }

  stop() {
    this.send('player-command', { action: 'stop' });
    const held = this.holding;
    this.holding = false;
    this.current = null;
    this.state = { playing: false, position: 0, duration: 0 };
    if (held) { this.underglow.nowPlaying.fromOwner({ none: true }); this.underglow.nowPlaying.resync(); }
    this.underglow.playlist?.publish();
  }

  /** What plays, told to the rest of Underglow in the media helper's words. */
  say(extra = {}) {
    if (!this.holding || !this.current) return;
    const { song, thumb, thumbType } = this.current;
    const line = {
      title: song.title, artist: song.artist, album: song.album, albumArtist: '',
      playing: this.state.playing, position: Math.round(this.state.position * 100) / 100,
      duration: Math.round(this.state.duration * 100) / 100, app: 'Underglow', shuffle: this.shuffle, repeat: REPEAT_OUT[this.repeat],
      can: { next: true, previous: true, seek: true, shuffle: true, repeat: true },
      ...extra,
    };
    if (line.changed && thumb) { line.thumb = thumb; line.thumbType = thumbType; }
    this.underglow.nowPlaying.fromOwner(line);
    this.underglow.playlist?.publish();
  }

  answers() {
    const mine = (event) => this.win && event.sender === this.win.webContents;
    ipcMain.on('player-state', (event, state) => {
      if (!mine(event) || !state || state.id !== this.current?.id) return;
      this.state = { playing: Boolean(state.playing), position: Number(state.position) || 0, duration: Number(state.duration) || 0, at: Date.now() };
      if (state.failed) {
        console.warn(`[files] can't play ${this.current.song.path}`);
        this.broken.add(this.current.index);
        if (this.broken.size >= this.list.length) { this.stop(); return; }
        this.step(1, false);
        return;
      }
      if (state.ended) { this.step(1, false); return; }
      this.say();
    });
    ipcMain.on('player-action', (event, action, seekTime) => {
      if (!mine(event)) return;
      // The flyout's Play after another app took over: Underglow holds again.
      if (!this.holding && action === 'play' && this.current) { this.holding = true; this.say({ changed: true }); }
      const commands = { play: 'play', pause: 'pause', nexttrack: 'next', previoustrack: 'previous' };
      if (commands[action]) this.command(commands[action]);
      else if (action === 'seekto') this.command(`seek ${Number(seekTime) || 0}`);
    });
  }
}

module.exports = { FilePlayer };
