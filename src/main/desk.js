// The desktop player: iBaila's Albums page (desktop/desktop.html) in a see-through window that sits on the desktop. It
// shows the song playing, the artist's albums as a cover flow, and the song's lyrics. This side keeps it fed: the song
// and where it is in it (`now`), the albums (`shelf`), the lyrics, and the window's size, place and click-through.
const crypto = require('crypto');
const { BrowserWindow, Menu, clipboard, ipcMain, screen, shell } = require('electron');
const catalog = require('./catalog');
const { lyricsFor } = require('./lyrics');
const { keepPresses } = require('./presses');

// The Albums design's measurements, in its points (desktop.js metricsFor, players/registry.js): change them together.
const DESIGN_WIDTH = 900;
const DESIGN_HEIGHT = 537;    // its bar ends at 497; the edge below it as above it (40)
// Where the pointer is, looked for as iBaila does: often near the player, seldom away from it.
const NEAR_PX = 160;          // this close to the player, the pointer counts as near
const POINTER_NEAR_MS = 40;   // how often the pointer is looked for near the player
const POINTER_FAR_MS = 100;   // and away from it
const DRIFT = 0.6;            // seconds the song's place may stray before the page is told again

const REPEAT = { None: 'off', List: 'all', Track: 'one' };
const NEXT_REPEAT = { off: 'List', all: 'Track', one: 'None' };

// Where the user listens (the source button's menu); null is Automatic: whatever Windows says plays.
const BROWSERS = 'chrome|msedge|firefox|308046B0AF4A39CB|brave|opera|vivaldi';
const CHOICES = {
  spotify: 'Spotify', appleMusic: 'AppleMusic|iTunes', spotifyWeb: BROWSERS, appleMusicWeb: BROWSERS,
  youTubeMusic: BROWSERS, soundCloud: BROWSERS, amazonMusic: BROWSERS,
};
/** The media helper's `prefer` pattern for a choice: the session it follows ('' for Windows' own). */
const preferOf = (choice) => CHOICES[choice] || '';

/** Where a song plays, from its app's ID in Windows' media session: the logo on the player's source button. */
function markOf(app = '') {
  if (app === 'Underglow') return { kind: 'files', name: 'Your Music' };
  if (/spotify/i.test(app)) return { kind: 'spotify', name: 'Spotify' };
  if (/applemusic|itunes/i.test(app)) return { kind: 'appleMusic', name: 'Apple Music' };
  if (/chrome|msedge|edge|firefox|brave|opera|vivaldi|arc/i.test(app)) return { kind: 'browser', name: 'Browser' };
  return app ? { kind: 'files', name: app.replace(/\.exe$/i, '').split('!').pop() } : null;
}

const songIdOf = (song) => crypto.createHash('sha1').update(`${song.title}|${song.artist}|${song.album}`).digest('hex').slice(0, 16);

class Desk {
  constructor(underglow) {
    this.underglow = underglow;
    this.win = null;
    this.ready = false;
    this.clock = null;          // { seconds, at (epoch s), running }
    this.trackId = null;
    this.shelf = { artist: '', albums: [], playingIndex: null };
    this.shelfFor = '';         // the artist the shelf is being made for
    this.solid = false;
    this.lastPointer = null;
    this.pointerTimer = null;
    this.drag = null;
    this.lastNow = '';
    this.answers();
  }

  // ---- the window --------------------------------------------------------------------------------------------------
  /** Made when the desktop player is switched on, closed when it is switched off. */
  sync() {
    const on = this.underglow.settings.get().desktop.isOn;
    if (on && !this.win) this.open();
    else if (!on && this.win) this.close();
    else if (this.win) { this.fitWindow(); this.send('desk-style', this.style()); }
  }

  /** The design's scale: the user's size, made smaller only where the screen is too small for it. */
  metrics() {
    const { desktop } = this.underglow.settings.get();
    const area = this.display().workArea;
    const s0 = 0.8 + 0.45 * (desktop.size ?? 0.45);
    const fit = Math.min(1, area.width / (DESIGN_WIDTH * s0), (area.height - 16) / (DESIGN_HEIGHT * s0));
    const s = s0 * fit;
    return { fit, width: Math.round(DESIGN_WIDTH * s), height: Math.round(DESIGN_HEIGHT * s) };
  }

  display() {
    const { mainDisplay } = this.underglow.settings.get();
    const id = mainDisplay?.id ?? mainDisplay;
    return screen.getAllDisplays().find((d) => d.id === id) || screen.getPrimaryDisplay();
  }

  /** Where the window goes: its saved middle (fractions of the work area), else centred near the bottom. */
  bounds() {
    const { width, height } = this.metrics();
    const area = this.display().workArea;
    const place = this.underglow.settings.get().desktop.place;
    const [fx, fy] = Array.isArray(place) ? place : [0.5, null];
    const cx = area.x + fx * area.width;
    const cy = fy == null ? area.y + area.height - height / 2 - 24 : area.y + fy * area.height;
    const room = this.underglow.care?.room() || { x: 0, y: 0 };
    const x = Math.round(Math.min(Math.max(cx - width / 2, area.x + room.x), area.x + area.width - width - room.x));
    const y = Math.round(Math.min(Math.max(cy - height / 2, area.y + room.y), area.y + area.height - height - room.y));
    const drift = this.drift();
    return { x: x + drift.x, y: y + drift.y, width, height };
  }

  /** How far off its place it stands now (screencare.js). */
  drift() { return this.underglow.care?.offset() || { x: 0, y: 0 }; }

  fitWindow() {
    if (!this.win || this.drag) return;
    const next = this.bounds();
    const now = this.win.getBounds();
    if (next.x !== now.x || next.y !== now.y || next.width !== now.width || next.height !== now.height) this.win.setBounds(next);
  }

  open() {
    this.ready = false;
    const win = this.win = new BrowserWindow({
      ...this.bounds(),
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      focusable: false,
      skipTaskbar: true,
      movable: false,
      alwaysOnTop: false,
      type: 'toolbar',
      webPreferences: { preload: this.underglow.preload, sandbox: true, contextIsolation: true, backgroundThrottling: false },
    });
    // Clicks pass through until the page says the pointer is over something of the player (desk-solid). Not forwarded:
    // forwarding has Windows hand the app every move of the mouse anywhere on the screen, and the page then reworks its
    // hover under each one; iBaila never forwards, and the live wallpaper's video stuttered under a moving pointer.
    win.setIgnoreMouseEvents(true);
    this.solid = false;
    this.lastPointer = null;
    keepPresses(win.webContents, () => Boolean(this.drag));
    win.once('ready-to-show', () => {
      win.showInactive();
      // Throttled once shown, as iBaila's is: covered by apps, the page stops drawing.
      win.webContents.setBackgroundThrottling(true);
      this.keepDown();
    });
    win.on('closed', () => { if (this.win === win) { this.win = null; clearTimeout(this.pointerTimer); } });
    win.webContents.on('console-message', (event) => {
      if (event.level === 'error' || event.level === 'warning') console.warn(`[desk] ${event.message}`);
    });
    win.webContents.on('render-process-gone', (_event, details) => {
      console.warn(`[desk] page gone (${details.reason}): opening it again`);
      this.close();
      setTimeout(() => this.sync(), 1000);
    });
    win.loadURL(this.underglow.pageUrl('desktop/desktop.html'));
    this.feelPointer();
  }

  close() {
    clearTimeout(this.pointerTimer);
    this.pointerTimer = null;
    const win = this.win;
    this.win = null;
    this.ready = false;
    if (win && !win.isDestroyed()) win.destroy();
    this.underglow.keepDown?.();
  }

  /** Kept just above the desktop, under every app, as a widget is (the helper keeps it there as windows move). */
  keepDown() { this.underglow.keepDown?.(); }

  handle() {
    if (!this.win || this.win.isDestroyed() || !this.win.isVisible()) return null;
    const buffer = this.win.getNativeWindowHandle();
    return buffer.length >= 8 ? buffer.readBigUInt64LE(0).toString() : String(buffer.readUInt32LE(0));
  }

  send(channel, ...args) {
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send(channel, ...args);
  }

  /** The settings, with how much the player had to shrink to fit the screen. */
  style() {
    return { ...this.underglow.settings.get(), fit: this.metrics().fit };
  }

  // ---- the pointer: the window lets clicks through but where the player is ----------------------------------------
  /** Looks where the pointer is, again and again: often while it is near the player, seldom while it is away. */
  feelPointer() {
    clearTimeout(this.pointerTimer);
    this.pointerTimer = null;
    if (!this.win || this.win.isDestroyed()) return;
    const near = this.win.isVisible() && !this.drag && this.felt(screen.getCursorScreenPoint(), this.win.getBounds());
    this.pointerTimer = setTimeout(() => this.feelPointer(), near ? POINTER_NEAR_MS : POINTER_FAR_MS);
  }

  /** While the window lets clicks through it hears no pointer: it is told where the pointer is (desk-pointer), and
   *  answers whether something of the player is under it (desk-solid). Taking clicks, it hears the pointer itself, and
   *  is told only when the pointer leaves it. Answers whether the pointer is near the player. */
  felt(cursor, b) {
    const dx = Math.max(b.x - cursor.x, cursor.x - (b.x + b.width - 1), 0);
    const dy = Math.max(b.y - cursor.y, cursor.y - (b.y + b.height - 1), 0);
    const inside = dx === 0 && dy === 0;
    const at = inside ? `${cursor.x - b.x},${cursor.y - b.y}` : null;
    if (at !== this.lastPointer) {
      this.lastPointer = at;
      if (!this.solid || !inside) this.send('desk-pointer', inside ? { x: cursor.x - b.x, y: cursor.y - b.y } : null);
    }
    return dx < NEAR_PX && dy < NEAR_PX;
  }

  setSolid(solid) {
    this.solid = Boolean(solid);
    if (this.win && !this.win.isDestroyed()) this.win.setIgnoreMouseEvents(!this.solid);
  }

  /** Dragging the player: it follows the pointer from where the press began; its middle is kept when let go. */
  dragging(phase, moved) {
    if (!this.win) return;
    if (phase === 'start') {
      if (this.underglow.settings.get().desktop.locked) return;
      const cursor = screen.getCursorScreenPoint();
      const [x, y] = this.win.getPosition();
      this.drag = { anchor: { x: cursor.x - (moved?.dx || 0), y: cursor.y - (moved?.dy || 0) }, from: { x, y } };
      clearInterval(this.dragTimer);
      this.dragTimer = setInterval(() => {
        if (!this.win || !this.drag) return;
        const c = screen.getCursorScreenPoint();
        this.win.setPosition(Math.round(this.drag.from.x + c.x - this.drag.anchor.x), Math.round(this.drag.from.y + c.y - this.drag.anchor.y));
      }, 16);
      return;
    }
    if (!this.drag) return;   // 'end' comes twice at times
    clearInterval(this.dragTimer);
    this.drag = null;
    const b = this.win.getBounds();
    const area = screen.getDisplayMatching(b).workArea;
    const drift = this.drift();
    const place = [(b.x - drift.x + b.width / 2 - area.x) / area.width, (b.y - drift.y + b.height / 2 - area.y) / area.height];
    this.underglow.settings.set({ desktop: { place: place.map((v) => Math.round(v * 10000) / 10000) } });
  }

  /** A text field wants the keyboard (search): the window can take it while the field is open. */
  keys(on) {
    if (!this.win) return;
    if (on) { this.win.setFocusable(true); this.win.focus(); } else { this.win.setFocusable(false); this.win.blur(); }
    this.underglow.keepDown?.(on ? [] : null);
  }

  choice() { const c = this.underglow.settings.get().listenChoice; return c in CHOICES ? c : null; }

  // ---- the song ---------------------------------------------------------------------------------------------------
  /** What the page shows of the song playing (desktop.js Now). */
  now() {
    const song = this.underglow.nowPlaying.song;
    const state = this.underglow.nowPlaying.state;
    if (!song?.title) return { track: null, playing: false, clock: null, repeat: 'off', shuffle: false, artwork: null, mark: null, choice: this.choice() };
    return {
      track: { id: songIdOf(song), title: song.title, artist: song.artist || '', album: song.album || '', duration: song.duration || 0 },
      playing: Boolean(song.playing),
      clock: this.clock,
      repeat: REPEAT[song.repeat] || 'off',
      shuffle: Boolean(song.shuffle),
      artwork: state.artwork,
      mark: markOf(song.app),
      choice: this.choice(),
      canLike: false,
      searchIn: null,
    };
  }

  /** The helper said something of the song: the clock is set again only when the song changed, it started or stopped,
   *  or its place strayed from where the page thinks it is. */
  heard(song) {
    if (!song?.title) { this.clock = null; this.trackId = null; this.pushNow(); return; }
    const id = songIdOf(song);
    const at = song.at / 1000;
    const running = Boolean(song.playing);
    const seconds = Number(song.position) || 0;
    const old = this.clock;
    const expected = old ? old.seconds + (old.running ? at - old.at : 0) : null;
    if (id !== this.trackId || !old || old.running !== running || Math.abs(expected - seconds) > DRIFT) {
      this.clock = { seconds, at, running };
    }
    if (id !== this.trackId) { this.trackId = id; this.findShelf(song); }
    this.pushNow();
  }

  pushNow() {
    const now = this.now();
    const text = JSON.stringify(now);
    if (text === this.lastNow) return;
    this.lastNow = text;
    this.send('now', now);
    for (const widget of this.underglow.widgets || []) widget.send('now', now);
    this.underglow.cornerLyrics?.send('now', now);
    this.underglow.notch?.send('now', now);
  }

  // ---- the artist's albums -------------------------------------------------------------------------------------------
  async findShelf(song) {
    const artist = song.artist || '';
    const album = song.album || '';
    const wanted = `${artist}|${album}`;
    if (wanted === this.shelfFor) return;
    this.shelfFor = wanted;
    if (!artist) { this.setShelf({ artist: '', albums: [], playingIndex: null }); return; }
    try {
      let albums = await catalog.artistAlbums(artist);
      let index = this.indexOf(albums, album);
      // The song's album isn't among the artist's own (a single, a feature): found by name and set in by its date.
      if (index === null && album) {
        const extra = await catalog.findAlbum(album, artist).catch(() => null);
        if (extra) {
          albums = [...albums, extra].sort((a, b) => a.date.localeCompare(b.date));
          index = albums.indexOf(extra);
        }
      }
      if (this.shelfFor !== wanted) return;   // the song changed meanwhile
      this.setShelf({ artist: catalog.leadArtist(artist), albums, playingIndex: index });
    } catch (error) {
      console.warn('[desk] albums not found:', error.message);
      if (this.shelfFor === wanted) this.shelfFor = '';
    }
  }

  indexOf(albums, album) {
    if (!album) return null;
    const want = catalog.plainTitle(album);
    const i = albums.findIndex((a) => catalog.plainTitle(a.title) === want);
    return i >= 0 ? i : null;
  }

  setShelf(shelf) {
    this.shelf = shelf;
    this.send('shelf', this.pageShelf());
  }

  /** The shelf as the page takes it: only what it reads. */
  pageShelf() {
    return {
      artist: this.shelf.artist,
      albums: this.shelf.albums.map(({ id, title, line, art }) => ({ id, title, line, art, link: null })),
      playingIndex: this.shelf.playingIndex,
    };
  }

  // ---- what the page asks and tells --------------------------------------------------------------------------------
  answers() {
    const { underglow } = this;
    const fromDesk = (event) => this.win && event.sender === this.win.webContents;

    ipcMain.handle('desk-hello', () => ({ style: this.style(), shelf: this.pageShelf(), history: [], now: this.now() }));
    ipcMain.on('desk-ready', (event) => { if (fromDesk(event)) { this.ready = true; this.lastNow = ''; this.pushNow(); underglow.playlist?.deskReady(); } });
    ipcMain.on('desk-solid', (event, solid) => { if (fromDesk(event)) this.setSolid(solid); });
    ipcMain.on('desk-drag', (event, phase, moved) => { if (fromDesk(event)) this.dragging(phase, moved); });
    ipcMain.on('desk-keys', (event, on) => { if (fromDesk(event)) this.keys(on); });
    ipcMain.on('desk-control', (_event, action, value) => this.control(action, value));
    ipcMain.handle('desk-volume', () => underglow.volume.read());
    ipcMain.on('desk-choose', (_event, choice) => {
      const next = typeof choice === 'string' && choice in CHOICES ? choice : null;
      underglow.settings.set({ listenChoice: next });
      this.pushNow();
    });
    ipcMain.on('desk-meter', () => {});

    ipcMain.handle('desk-lyrics', async () => {
      const track = this.now().track;
      if (!track) return null;
      return lyricsFor(track);
    });
    ipcMain.on('desk-lyrics-menu', (event) => {
      Menu.buildFromTemplate([{ label: 'Lyrics Timing…', click: () => event.sender.send('desk-lyrics-timing') }]).popup();
    });

    ipcMain.handle('desk-album-songs', async (_event, card) => {
      if (!card?.key) return null;
      try { return await catalog.albumSongs(card.key); } catch (error) { console.warn('[desk] album songs:', error.message); return null; }
    });
    ipcMain.handle('desk-album-play', async (_event, pick) => underglow.player?.playSong?.(pick) ?? false);
    ipcMain.handle('desk-play-album', async () => false);
    ipcMain.handle('desk-starting', () => underglow.player?.starting ?? null);
    ipcMain.handle('desk-search', async (_event, term) => {
      try { return { top: [], ...(await catalog.search(term)) }; } catch { return null; }
    });
    ipcMain.handle('desk-search-play', async (_event, item) => underglow.player?.playItem?.(item) ?? false);
  }

  control(action, value) {
    const { nowPlaying, settings } = this.underglow;
    const song = nowPlaying.song;
    switch (action) {
      case 'toggle': case 'previous': case 'next':
        nowPlaying.command(action);
        break;
      case 'seek':
        if (song?.duration > 0) nowPlaying.command(`seek ${(Math.min(Math.max(Number(value) || 0, 0), 1) * song.duration).toFixed(2)}`);
        break;
      case 'repeat':
        nowPlaying.command(`repeat ${NEXT_REPEAT[REPEAT[song?.repeat] || 'off']}`);
        break;
      case 'mini':
        settings.set({ desktop: { mini: Boolean(value) } });
        break;
      case 'lyricsCard':
        settings.set({ desktop: { hidesLyricsCard: Boolean(value) } });
        break;
      case 'settings':
        this.underglow.openSettings?.();
        break;
      case 'open':
        if (/spotify/i.test(song?.app || '')) shell.openExternal('spotify:');
        break;
      case 'more':
        this.songMenu();
        break;
      case 'clear':
        this.underglow.clearDesk?.toggle();
        break;
      case 'volume':
        this.underglow.volume.set(value);
        break;
      default:
        break;   // read-modes, like: not in Underglow
    }
  }

  songMenu() {
    const song = this.underglow.nowPlaying.song;
    if (!song?.title) return;
    const name = song.artist ? `${song.title} · ${song.artist}` : song.title;
    Menu.buildFromTemplate([
      { label: name.length > 50 ? `${name.slice(0, 47)}…` : name, enabled: false },
      { type: 'separator' },
      { label: 'Copy Song and Artist', click: () => clipboard.writeText(name) },
    ]).popup();
  }
}

module.exports = { Desk, markOf, songIdOf, preferOf };
