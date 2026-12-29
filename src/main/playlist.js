// The playlist panel: a tilted glass list on the desktop (panel/panel.html, iBaila's page). Underglow's list is "Continue
// Playing": the playing artist's most listened-to songs, two to one with the songs of the artists on the song with
// them (as iBaila mixes them), from Apple's catalog; clicking one plays it in the music app. Or the queue: what Spotify
// plays next (spotifyqueue.js), a click going on from there. Or a folder of the
// user's own songs (dropped on the panel, or added from the lists), played by Underglow itself (fileplayer.js). The header
// opens the lists on the desktop player.
const { BrowserWindow, clipboard, dialog, ipcMain, Menu, screen, shell } = require('electron');
const { DeskWidget, fitAt } = require('./widget');
const catalog = require('./catalog');
const { sameTitle } = require('./player');

const MAX_SONGS = 25;
const MAIN_SONGS = 18;
const OTHER_SONGS = 6;
const PUBLISH_MS = 30;
const CONTINUE = 'continue';
const QUEUE = 'queue';
const ADD_FOLDER = 'add-folder';
const SPOTIFY = 'spotify:';
const FOLDER = 'folder:';

/** The artists on a song besides the first: "A, B & C", "A feat. B", "Song (feat. B)". */
function otherArtists(song) {
  const names = (song.artist || '').split(/\s*(?:,|&|\bfeat\.?|\bft\.?|\bwith\b|\bx\b)\s*/i).slice(1);
  const inTitle = (song.title || '').match(/[([](?:feat\.?|ft\.?|with)\s([^)\]]+)[)\]]/i);
  if (inTitle) names.push(...inTitle[1].split(/\s*(?:,|&)\s*/));
  return [...new Set(names.map((n) => n.trim()).filter(Boolean))].slice(0, 3);
}

class Playlist extends DeskWidget {
  constructor(underglow) {
    super(underglow, { part: 'playlist', page: 'panel/panel.html', size: { width: 400, height: 520 }, defaultPlace: [0.14, 0.5], rect: 'bounds', overhang: 24 });
    this.songs = [];
    this.title = 'Continue Playing';
    this.subtitle = 'Play a song to start';
    this.builtFor = '';
    this.building = false;
    this.publishTimer = null;
    this.listsOpen = false;
    this.folderSongs = null;
    this.folderFor = null;
    this.scanning = false;
    underglow.folders.on('change', () => { this.pushLists(); this.publish(); });
    this.answers();
    this.loadFolder();
  }

  // ---- which list -------------------------------------------------------------------------------------------------
  /** The folder shown, or null for Continue Playing. */
  showing() {
    const id = this.settings().list;
    return id && this.underglow.folders.get(id) ? id : null;
  }

  /** Whether it shows what Spotify plays next (spotifyqueue.js). */
  showsQueue() { return this.settings().list === QUEUE; }

  show(id) {
    this.underglow.settings.set({ playlist: { list: id || null } });
    this.loadFolder();
    this.publish();
    this.pushLists();
  }

  async loadFolder(fresh = false) {
    const id = this.showing();
    if (!id || (!fresh && this.folderFor === id && this.folderSongs)) return;
    this.folderFor = id;
    this.folderSongs = null;
    this.scanning = true;
    this.publish();
    try {
      const songs = await this.underglow.folders.songs(id, fresh);
      if (this.folderFor === id) this.folderSongs = songs;
    } catch (error) {
      console.warn('[playlist] folder not read:', error.message);
    } finally {
      if (this.folderFor === id) this.scanning = false;
      this.publish();
    }
  }

  async addFolder() {
    const { canceled, filePaths } = await dialog.showOpenDialog({ title: 'Add a folder of songs', properties: ['openDirectory', 'multiSelections'] });
    if (canceled || !filePaths?.length) return;
    const ids = this.underglow.folders.add(filePaths);
    if (ids.length) this.show(ids[0]);
  }

  removeFolder(id) {
    if (this.underglow.files.folderId === id) this.underglow.files.stop();
    this.underglow.folders.remove(id);
    if (this.settings().list === id) this.show(null);
  }

  /** The folder list's row that plays, or null. */
  folderPlaying(id) {
    const files = this.underglow.files;
    if (files.folderId !== id || files.index == null || !this.folderSongs) return null;
    const at = this.folderSongs.findIndex((s) => s.path === files.current.song.path);
    return at >= 0 ? at : null;
  }

  defaultPlaceFor() { return [this.settings().side === 'right' ? 0.86 : 0.14, 0.5]; }

  /** The design's size (panel.js metrics): 300 wide, a 66 header, 8 apart, then the rows. */
  measure() {
    const p = this.settings();
    const s = (0.8 + 0.5 * (p.size ?? 0.4)) * fitAt(this.display());
    const rows = p.rows || 8;
    return { width: Math.ceil(300 * s + 48), height: Math.ceil(66 * s + 8 * s + rows * 50 * s + 48) };
  }

  sync() {
    this.defaultPlace = this.defaultPlaceFor();
    this.size = this.measure();
    super.sync();
  }

  restyle() {
    this.placeAt(this.measure());
    // Turned to another list, here or in the settings.
    const list = this.settings().list;
    if (list !== this.shownList) {
      this.shownList = list;
      if (this.showsQueue()) this.underglow.spotifyQueue.open();
      else if (!this.showing() && this.underglow.nowPlaying?.song) this.heard(this.underglow.nowPlaying.song);
      this.pushLists();
    }
    this.publish();
  }

  // ---- the list ----------------------------------------------------------------------------------------------------
  /** The song playing changed: a list made for it, unless it's already in the one shown. */
  heard(song) {
    if (!song?.title) { this.publish(); return; }
    // The user's own songs aren't looked for in Apple's catalog.
    if (!this.showsQueue() && song.app !== 'Underglow' && this.indexOfPlaying() == null && !this.building) this.build(song);
    this.publish();
  }

  async build(song, again = false) {
    const artist = catalog.leadArtist(song.artist || '');
    if (!artist) return;
    const wanted = `${artist}|${song.title}`;
    if (!again && wanted === this.builtFor) return;
    this.builtFor = wanted;
    this.building = true;
    this.subtitle = 'Finding songs…';
    this.publish();
    try {
      const main = await catalog.artistSongs(artist, MAIN_SONGS + 6);
      const others = await Promise.all(otherArtists(song).map((name) => catalog.artistSongs(name, OTHER_SONGS).catch(() => [])));
      const other = others.flat();
      // Refresh: the same artists, in another order.
      const pool = again ? shuffle(main) : main;
      const mixed = [];
      let m = 0, o = 0;
      while (mixed.length < MAX_SONGS && (m < pool.length || o < other.length)) {
        for (let i = 0; i < 2 && m < pool.length; i++) mixed.push(pool[m++]);
        if (o < other.length) mixed.push(other[o++]);
      }
      const seen = new Set();
      const list = mixed.filter((s) => {
        const key = catalog.plainTitle(s.title);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      // The song playing leads the list, whether or not the catalog has it.
      const at = list.findIndex((s) => sameTitle(s.title, song.title));
      const playing = at >= 0 ? list.splice(at, 1)[0]
        : { id: `now:${song.title}|${song.artist}`, title: song.title, artist: song.artist, album: song.album, cover: null };
      if (this.builtFor !== wanted) return;
      this.songs = [playing, ...list].slice(0, MAX_SONGS);
      this.subtitle = `Songs like ${artist}`;
    } catch (error) {
      console.warn('[playlist] songs not found:', error.message);
      if (this.builtFor === wanted) { this.subtitle = "Songs can't be found right now"; this.builtFor = ''; }
    } finally {
      if (this.builtFor === wanted || !this.builtFor) this.building = false;
      this.publish();
      this.pushLists();
    }
  }

  indexOfPlaying() {
    const song = this.underglow.nowPlaying.song;
    if (!song?.title) return null;
    const i = this.songs.findIndex((s) => sameTitle(s.title, song.title) && catalog.leadArtist(s.artist).toLowerCase() === catalog.leadArtist(song.artist || '').toLowerCase());
    return i >= 0 ? i : null;
  }

  /** What the page shows (panel.js PanelModel). */
  model() {
    const folder = this.showing();
    if (folder) return this.folderModel(folder);
    if (this.showsQueue()) return this.queueModel();
    const { nowPlaying, player } = this.underglow;
    const playingSong = nowPlaying.song;
    let playing = this.indexOfPlaying();
    const starting = Boolean(player?.starting && !player.starting.failed);
    if (starting) {
      const at = this.songs.findIndex((s) => sameTitle(s.title, player.starting.title));
      if (at >= 0) playing = at;
    }
    const display = this.win ? screen.getDisplayMatching(this.win.getBounds()) : this.display();
    // The playing song's cover is the one Windows was given (or found for it).
    const songs = this.songs.map((s, i) => (i === this.indexOfPlaying() && nowPlaying.state.artwork ? { ...s, cover: nowPlaying.state.artwork } : s));
    return {
      style: { ...this.settings(), fit: fitAt(display) },
      title: this.title,
      subtitle: this.subtitle,
      songs,
      playing,
      starting,
      inPlace: false,
      canPlay: this.songs.length > 0,
      listPlaying: Boolean(playingSong?.playing && playing != null),
      canRefresh: this.songs.length > 0,
      isRefreshing: this.building,
      isAlive: Boolean(playingSong?.playing),
      artwork: nowPlaying.state.artwork,
      frost: this.underglow.frostUrl?.() ?? null,
      display: display.bounds,
      frostAmount: this.underglow.settings.get().desktop.frost ?? 0.35,
    };
  }

  base() {
    const { nowPlaying } = this.underglow;
    const display = this.win ? screen.getDisplayMatching(this.win.getBounds()) : this.display();
    return {
      style: { ...this.settings(), fit: fitAt(display) },
      isAlive: Boolean(nowPlaying.song?.playing),
      artwork: nowPlaying.state.artwork,
      frost: this.underglow.frostUrl?.() ?? null,
      display: display.bounds,
      frostAmount: this.underglow.settings.get().desktop.frost ?? 0.35,
    };
  }

  /** What Spotify plays next, under the song playing. */
  queueModel() {
    const { nowPlaying, player, spotifyQueue: queue } = this.underglow;
    const song = queue.playing();
    const songs = song ? queue.songs : [];
    const picked = player.starting && !player.starting.failed ? songs.findIndex((s) => s.title === player.starting.title && s.artist === player.starting.artist) : -1;
    const next = songs.length - 1;
    return {
      ...this.base(),
      title: 'Queue',
      subtitle: !song ? 'Play something in Spotify' : queue.error ? queue.error : next > 0 ? 'Next up in Spotify' : queue.reading || queue.wanted ? 'Reading your queue…' : 'Nothing up next',
      songs: songs.map((s, i) => (i === 0 ? { ...s, cover: nowPlaying.state.artwork || s.cover } : s)),
      playing: songs.length ? Math.max(picked, 0) : null,
      starting: picked > 0,
      inPlace: false,
      movesOn: true,
      canPlay: Boolean(song),
      listPlaying: Boolean(song?.playing),
      canRefresh: Boolean(song),
      isRefreshing: queue.reading,
    };
  }

  folderModel(id) {
    const folder = this.underglow.folders.get(id);
    const songs = (this.folderFor === id && this.folderSongs) || [];
    const playing = this.folderPlaying(id);
    const count = songs.length;
    return {
      ...this.base(),
      title: folder.name,
      subtitle: this.scanning ? 'Looking for songs…' : count ? `${count} song${count === 1 ? '' : 's'} on this PC` : 'No songs found in this folder',
      songs: songs.map((s) => ({
        id: `file:${s.path}`, title: s.title, artist: s.artist, album: s.album,
        cover: s.hasArt ? this.underglow.pageUrl(`song-art/${encodeURIComponent(s.path)}`) : null,
      })),
      playing,
      starting: false,
      inPlace: true,
      canPlay: count > 0,
      listPlaying: playing != null && this.underglow.files.state.playing,
      canRefresh: true,
      isRefreshing: this.scanning,
    };
  }

  publish() {
    if (!this.win) return;
    clearTimeout(this.publishTimer);
    this.publishTimer = setTimeout(() => this.send('panel-model', this.model()), PUBLISH_MS);
  }

  play(index) {
    const folder = this.showing();
    if (folder) {
      if (index === this.folderPlaying(folder)) this.underglow.files.command('toggle');
      else this.underglow.files.playFolder(folder, index);
      return;
    }
    if (this.showsQueue()) {
      if (index === 0) this.underglow.nowPlaying.command('toggle'); else this.underglow.spotifyQueue.play(index);
      return;
    }
    const song = this.songs[index];
    if (!song) return;
    if (index === this.indexOfPlaying()) { this.underglow.nowPlaying.command('toggle'); return; }
    this.underglow.player.play({ kind: 'track', title: song.title, artist: song.artist, picture: song.cover });
  }

  // ---- the lists, on the desktop player --------------------------------------------------------------------------
  lists() {
    const folder = this.showing();
    return {
      sections: [{
        title: 'Your Lists',
        entries: [{ id: CONTINUE, title: 'Continue Playing', line: this.showsQueue() ? 'Songs like the one playing' : this.subtitle, art: this.songs[0]?.cover?.startsWith('https:') ? this.songs[0].cover : undefined, symbol: 'infinity' },
          { id: QUEUE, title: 'Queue', line: 'What Spotify plays next', symbol: 'listNumber' }],
      }, ...(this.underglow.spotifyLists.list.length ? [{
        title: 'Spotify',
        entries: this.underglow.spotifyLists.list.map((e, i) => ({ id: SPOTIFY + i, title: e.name, line: [e.kind, e.by].filter(Boolean).join(' · '), symbol: e.name === 'Liked Songs' ? 'heart' : 'list' })),
      }] : []), {
        title: 'Your Music',
        entries: [
          ...this.underglow.folders.all().map((f) => ({ id: FOLDER + f.id, title: f.name, line: f.path, symbol: 'folder' })),
          { id: ADD_FOLDER, title: 'Add Folder…', line: 'Songs on this PC', symbol: 'plus' },
        ],
        note: 'Or drop a folder of songs on the playlist. Right-click a folder to remove it.',
      }],
      chosen: folder ? FOLDER + folder : this.showsQueue() ? QUEUE : CONTINUE,
    };
  }

  pick(id) {
    if (id === CONTINUE) this.show(null);
    else if (id === QUEUE) this.show(QUEUE);
    else if (id === ADD_FOLDER) this.addFolder();
    else if (typeof id === 'string' && id.startsWith(SPOTIFY)) {
      const entry = this.underglow.spotifyLists.list[Number(id.slice(SPOTIFY.length))];
      if (entry) { if (this.showing()) this.show(null); this.toggleLists(); this.underglow.player.playList(entry); return; }
    }
    else if (typeof id === 'string' && id.startsWith(FOLDER) && this.underglow.folders.get(id.slice(FOLDER.length))) this.show(id.slice(FOLDER.length));
    this.pushLists();
  }

  pushLists() { if (this.listsOpen) this.underglow.desk?.send('lists', this.lists()); }

  toggleLists() {
    this.listsOpen = !this.listsOpen;
    if (this.listsOpen) this.underglow.spotifyLists.refresh();
    this.underglow.desk?.send('lists', this.listsOpen ? this.lists() : null);
  }

  answers() {
    const { underglow } = this;
    ipcMain.handle('panel-hello', () => this.model());
    ipcMain.on('panel-play', (event, index) => { if (this.owns(event)) this.play(Number(index)); });
    ipcMain.on('panel-play-list', (event) => {
      if (!this.owns(event)) return;
      const folder = this.showing();
      const playing = folder ? this.folderPlaying(folder) : this.showsQueue() ? 0 : this.indexOfPlaying();
      if (playing != null) underglow.nowPlaying.command('toggle'); else this.play(0);
    });
    ipcMain.on('panel-refresh', (event) => {
      if (!this.owns(event)) return;
      if (this.showing()) this.loadFolder(true);
      else if (this.showsQueue()) underglow.spotifyQueue.read(true);
      else if (underglow.nowPlaying.song?.title) this.build(underglow.nowPlaying.song, true);
    });
    ipcMain.on('panel-header', (event) => {
      if (!this.owns(event)) return;
      const desktop = underglow.settings.get().desktop;
      if (desktop.isOn && !desktop.mini && underglow.desk?.win) { this.toggleLists(); return; }
      const folder = this.showing();
      this.popup([
        { label: 'Continue Playing', type: 'radio', checked: !folder && !this.showsQueue(), click: () => this.show(null) },
        { label: 'Queue', type: 'radio', checked: this.showsQueue(), click: () => this.show(QUEUE) },
        ...underglow.folders.all().map((f) => ({ label: f.name, type: 'radio', checked: folder === f.id, click: () => this.show(f.id) })),
        { type: 'separator' },
        { label: 'Switch Playlist…', click: () => underglow.switcher.open() },
        { label: 'Add Folder…', click: () => this.addFolder() },
        ...(folder ? [{ label: `Remove “${underglow.folders.get(folder).name}”`, click: () => this.removeFolder(folder) }] : []),
        { type: 'separator' },
        { label: 'Hide Playlist', click: () => underglow.settings.set({ playlist: { isOn: false } }) },
      ]);
    });
    ipcMain.on('panel-song-menu', (event, index) => {
      const folder = this.showing();
      const song = folder ? this.folderSongs?.[Number(index)] : (this.showsQueue() ? underglow.spotifyQueue.songs : this.songs)[Number(index)];
      if (!this.owns(event) || !song) return;
      const name = song.artist ? `${song.title} · ${song.artist}` : song.title;
      this.popup([
        { label: 'Play', click: () => this.play(Number(index)) },
        { label: 'Copy Song and Artist', click: () => clipboard.writeText(name) },
        ...(folder ? [{ label: 'Show in Folder', click: () => shell.showItemInFolder(song.path) }] : []),
      ]);
    });
    ipcMain.on('panel-drag', (event, phase, grab) => { if (this.owns(event)) this.dragging(phase, grab); });
    ipcMain.on('panel-drop', (event, paths) => {
      if (!this.owns(event) || !Array.isArray(paths)) return;
      const ids = underglow.folders.add(paths.filter((p) => typeof p === 'string'));
      if (ids.length) this.show(ids[0]);
    });

    // The lists shelf, on the desktop player.
    ipcMain.on('lists-close', () => { this.listsOpen = false; underglow.desk?.send('lists', null); });
    ipcMain.on('lists-pick', (_event, id) => this.pick(id));
    ipcMain.on('lists-menu', (event, id) => {
      if (typeof id !== 'string' || !id.startsWith(FOLDER)) return;
      const folder = underglow.folders.get(id.slice(FOLDER.length));
      if (!folder) return;
      Menu.buildFromTemplate([
        { label: 'Show in File Explorer', click: () => shell.openPath(folder.path) },
        { label: `Remove “${folder.name}” from Underglow`, click: () => this.removeFolder(folder.id) },
      ]).popup({ window: BrowserWindowOf(event) });
    });
  }

  /** The desktop page opened again: its lists are told again if they were open. */
  deskReady() { this.pushLists(); }
}

const BrowserWindowOf = (event) => BrowserWindow.fromWebContents(event.sender) || undefined;

function shuffle(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

module.exports = { Playlist };
