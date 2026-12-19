// The artist page (artist/, iBaila's page), opened from an artist in the desktop player's search: photo, name, a few
// lines about them, Play and Shuffle, top songs, albums and similar artists.
// iBaila read Apple Music's web pages for this; Underglow asks two public, keyless APIs instead: Deezer (photo, top songs,
// albums, similar artists) and Wikipedia (the lines about them). Both are told the artist's name and nothing else.
// Pictures go through Underglow's own /cover/ route: the page reads their colors, which only works on its own origin.
const crypto = require('crypto');
const { BrowserWindow, ipcMain, net } = require('electron');

const AGENT = 'Underglow/0.1 (personal desktop music app)';
const DEEZER = 'https://api.deezer.com';
const WIKI = 'https://en.wikipedia.org';
const COVER_HOSTS = /(^|\.)(dzcdn\.net|deezer\.com|mzstatic\.com|wikimedia\.org)$/i;
const MUSICAL = /\b(rapper|singer|musician|band|songwriter|record producer|producer|dj|disc jockey|group|duo|trio|composer|vocalist|rock|hip hop|pop)\b/i;
const TOOLS_TOP = 386;        // where the player's buttons start, in its design's points (desk.js DESIGN_*)
const LEAVE_MS = 260;

const plain = (text = '') => text.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

async function getJson(url) {
  const response = await net.fetch(url, { headers: { 'user-agent': AGENT, accept: 'application/json' } });
  if (!response.ok) throw new Error(`${new URL(url).host} answered ${response.status}`);
  const body = await response.json();
  if (body?.error) throw new Error(`${new URL(url).host}: ${body.error.message || body.error.type || 'error'}`);
  return body;
}

class ArtistPage {
  constructor(underglow) {
    this.underglow = underglow;
    this.win = null;
    this.item = null;
    this.names = new Map();     // page id → artist name, for ids that aren't Deezer's own
    this.pages = new Map();     // page id → Promise of the page
    this.covers = new Map();    // cover key → picture URL
    this.coverBytes = new Map();
    this.answers();
    underglow.nowPlaying.on('heard', () => this.tellNow());
  }

  scale() { return this.underglow.desk.metrics().width / 900; }

  nowFor() {
    const song = this.underglow.nowPlaying.song;
    return song ? { title: song.title, artist: song.artist || '', playing: Boolean(song.playing) } : null;
  }

  tellNow() {
    const now = this.nowFor();
    const key = JSON.stringify(now);
    if (key === this.lastNow) return;
    this.lastNow = key;
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send('artist-now', now);
  }

  // ---- the window -------------------------------------------------------------------------------------------

  bounds() {
    const s = this.scale();
    const width = Math.round(880 * s + 20 * s);
    const height = Math.round(470 * s + 20 * s);
    const desk = this.underglow.desk.win;
    const area = this.underglow.desk.display().workArea;
    let x;
    let y;
    if (desk && !desk.isDestroyed() && desk.isVisible()) {
      const b = desk.getBounds();
      x = b.x + (b.width - width) / 2;
      y = b.y + TOOLS_TOP * s - 2 * s - height;
    } else {
      x = area.x + (area.width - width) / 2;
      y = area.y + (area.height - height) / 2;
    }
    x = Math.min(Math.max(x, area.x), area.x + area.width - width);
    y = Math.min(Math.max(y, area.y), area.y + area.height - height);
    return { x: Math.round(x), y: Math.round(y), width, height };
  }

  open(item) {
    if (!item?.id || !item.title) return;
    this.item = { id: String(item.id), title: String(item.title), art: item.art || null, link: null };
    this.names.set(this.item.id, this.item.title);
    if (this.win && !this.win.isDestroyed()) {
      this.win.setBounds(this.bounds());
      this.win.webContents.send('artist-scale', this.scale());
      this.win.webContents.send('artist-show', this.item);
      this.win.show();
      this.win.focus();
      return;
    }
    const desk = this.underglow.desk.win;
    const win = this.win = new BrowserWindow({
      ...(desk && !desk.isDestroyed() ? { parent: desk } : {}), ...this.bounds(),
      type: 'toolbar', frame: false, transparent: true, resizable: false, movable: false, minimizable: false,
      maximizable: false, fullscreenable: false, skipTaskbar: true, hasShadow: false, show: false,
      backgroundColor: '#00000000', title: 'Underglow',
      webPreferences: { preload: this.underglow.preload, sandbox: true, contextIsolation: true },
    });
    win.once('ready-to-show', () => { win.show(); win.focus(); this.underglow.clearDesk?.adopt(win); });
    win.webContents.on('console-message', (event) => {
      if (event.level === 'error' || event.level === 'warning') console.warn(`[artist] ${event.message}`);
    });
    win.on('closed', () => { if (this.win === win) this.win = null; });
    win.loadURL(this.underglow.pageUrl('artist/artist.html'));
  }

  close() {
    const win = this.win;
    this.win = null;
    if (!win || win.isDestroyed()) return;
    win.webContents.send('artist-leaving');
    setTimeout(() => { if (!win.isDestroyed()) win.destroy(); }, LEAVE_MS);
  }

  // ---- the page's music -------------------------------------------------------------------------------------

  /** A picture by way of Underglow's /cover/ route, so the page can read its colors. */
  cover(url) {
    if (!url) return null;
    try { if (!COVER_HOSTS.test(new URL(url).hostname)) return null; } catch { return null; }
    const key = crypto.createHash('sha1').update(url).digest('hex').slice(0, 24);
    this.covers.set(key, url);
    if (this.covers.size > 400) this.covers.delete(this.covers.keys().next().value);
    return this.underglow.pageUrl(`cover/${key}`);
  }

  /** The /cover/<key> route: the picture fetched once, kept for a while. */
  async serveCover(key) {
    const url = this.covers.get(key);
    if (!url) return null;
    if (!this.coverBytes.has(key)) {
      const fetching = (async () => {
        const response = await net.fetch(url, { headers: { 'user-agent': AGENT } });
        if (!response.ok) throw new Error(`picture answered ${response.status}`);
        return { type: response.headers.get('content-type') || 'image/jpeg', bytes: Buffer.from(await response.arrayBuffer()) };
      })();
      this.coverBytes.set(key, fetching);
      fetching.catch(() => this.coverBytes.delete(key));
      if (this.coverBytes.size > 150) this.coverBytes.delete(this.coverBytes.keys().next().value);
    }
    try {
      const { type, bytes } = await this.coverBytes.get(key);
      return new Response(bytes, { headers: { 'content-type': type, 'cache-control': 'max-age=86400' } });
    } catch { return null; }
  }

  page(id) {
    if (!this.pages.has(id)) {
      const made = this.build(id).catch((error) => {
        console.warn(`[artist] ${error.message}`);
        this.pages.delete(id);
        return null;
      });
      this.pages.set(id, made);
      if (this.pages.size > 30) this.pages.delete(this.pages.keys().next().value);
    }
    return this.pages.get(id);
  }

  /** Deezer's artist for a name: the one named exactly so, else the best known. */
  async deezerArtist(name) {
    const found = (await getJson(`${DEEZER}/search/artist?${new URLSearchParams({ q: name, limit: '8' })}`)).data || [];
    return found.find((a) => plain(a.name) === plain(name)) || found[0] || null;
  }

  async build(id) {
    let deezerId = /^deezer:(\d+)$/.exec(id)?.[1];
    let name = this.names.get(id) || '';
    if (!deezerId) {
      if (!name) throw new Error(`no name for ${id}`);
      const found = await this.deezerArtist(name);
      if (!found) throw new Error(`Deezer doesn't know ${name}`);
      deezerId = String(found.id);
    }
    const [artist, top, albums, related] = await Promise.all([
      getJson(`${DEEZER}/artist/${deezerId}`),
      getJson(`${DEEZER}/artist/${deezerId}/top?limit=10`),
      getJson(`${DEEZER}/artist/${deezerId}/albums?limit=60`),
      getJson(`${DEEZER}/artist/${deezerId}/related?limit=8`).catch(() => ({ data: [] })),
    ]);
    name = artist.name || name;
    const bio = await this.bio(name).catch(() => '');

    const seenAlbums = new Set();
    const albumList = (albums.data || [])
      .filter((a) => a.record_type === 'album' || a.record_type === 'ep')
      .sort((a, b) => String(b.release_date || '').localeCompare(String(a.release_date || '')))
      .filter((a) => { const key = plain(a.title).replace(/\b(deluxe|edition|expanded|remaster(ed)?|version)\b/g, '').trim(); return !seenAlbums.has(key) && seenAlbums.add(key); })
      .slice(0, 12)
      .map((a) => ({
        id: `deezer-album:${a.id}`, title: a.title, link: null, art: this.cover(a.cover_big || a.cover_medium),
        album: [String(a.release_date || '').slice(0, 4), a.record_type === 'ep' ? 'EP' : 'Album'].filter(Boolean).join(' · '),
      }));

    return {
      name,
      bio,
      art: this.cover(artist.picture_xl || artist.picture_big),
      shuffle: null,
      topSongs: (top.data || []).map((t) => ({
        id: `deezer-track:${t.id}`, title: t.title, album: t.album?.title || '', duration: Number(t.duration) || 0,
        isExplicit: Boolean(t.explicit_lyrics), art: this.cover(t.album?.cover_medium), link: null,
      })),
      albums: albumList,
      similar: (related.data || []).slice(0, 5).map((a) => ({ id: `deezer:${a.id}`, title: a.name, art: this.cover(a.picture_medium), link: null })),
    };
  }

  /** A few lines about them from Wikipedia, if a page about a musician of that name is found; else nothing. */
  async bio(name) {
    const query = new URLSearchParams({ action: 'query', list: 'search', srsearch: `${name} musician`, srlimit: '4', format: 'json' });
    const wanted = plain(name);
    // Their own page: named as they are (or "Name (rapper)"), not a discography or a list; the exact name first.
    const hits = ((await getJson(`${WIKI}/w/api.php?${query}`)).query?.search || [])
      .filter((hit) => {
        const title = plain(hit.title);
        return (title === wanted || title.startsWith(`${wanted} `)) && !/discography|videography|list of|songs|albums|tour/i.test(hit.title);
      })
      .sort((a, b) => (plain(b.title) === wanted) - (plain(a.title) === wanted));
    for (const hit of hits) {
      const summary = await getJson(`${WIKI}/api/rest_v1/page/summary/${encodeURIComponent(hit.title.replace(/ /g, '_'))}`);
      if (summary.type === 'disambiguation' || !MUSICAL.test(`${summary.description || ''} ${summary.extract || ''}`.slice(0, 400))) continue;
      const text = String(summary.extract || '').trim();
      if (text.length <= 480) return text;
      const cut = text.slice(0, 480);
      return `${cut.slice(0, Math.max(cut.lastIndexOf('. ') + 1, 200))}`.trim();
    }
    return '';
  }

  // ---- playing ----------------------------------------------------------------------------------------------

  async play(request) {
    const player = this.underglow.player;
    if (!player || !request?.title) return false;
    if (request.kind === 'track' || request.kind === 'album') {
      return player.play({ kind: request.kind, title: request.title, artist: request.artist || '', picture: request.art || null });
    }
    if (request.kind === 'artist') {
      const started = await player.play({ kind: 'artist', title: request.title, artist: request.title, picture: request.art || null });
      if (started) this.underglow.nowPlaying.command(`shuffle ${request.shuffle ? 'on' : 'off'}`);
      return started;
    }
    return false;
  }

  answers() {
    const mine = (event) => this.win && event.sender === this.win.webContents;
    ipcMain.on('desk-open-artist', (_event, item) => this.open(item));
    ipcMain.handle('artist-hello', (event) => (mine(event) ? { item: this.item, s: this.scale(), now: this.nowFor() } : null));
    ipcMain.handle('artist-page', (event, id) => (mine(event) && typeof id === 'string' ? this.page(id) : null));
    ipcMain.handle('artist-play', (event, request) => (mine(event) ? this.play(request) : false));
    ipcMain.on('artist-close', (event) => { if (mine(event)) this.close(); });
  }
}

module.exports = { ArtistPage };
