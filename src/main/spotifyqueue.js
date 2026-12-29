// What Spotify plays next, for the playlist panel's Queue: read from Spotify's own window (helpers/spotify-library.ps1), as
// Windows tells only of the song playing. A reading turns Spotify to its queue for a few seconds (out of sight when it
// is minimized), so between readings the list moves on by itself with the songs (queueorder.js). Read while the panel
// shows the queue and can be seen; never while the user is in Spotify's window or in a full-screen app.
const { EventEmitter } = require('events');
const { net, screen } = require('electron');
const catalog = require('./catalog');
const { sameTitle } = require('./player');
const { movedOn, readAgain } = require('./queueorder');

const STALE_MS = 3 * 60 * 1000;     // songs added in Spotify meanwhile show by then, at the next song
const SETTLE_MS = 1500;             // skipping through songs: one reading, at the end
const RETRY_MS = 20000;
const READ_TIMEOUT_MS = 45000;
const FEW_LEFT = 6;
const COVERS_AT_ONCE = 3;
const AGENT = 'Underglow/0.1 (personal desktop music app)';

const lead = (artist) => catalog.leadArtist(artist || '').toLowerCase();
const isSame = (a, b) => sameTitle(a.title, b.title) && lead(a.artist) === lead(b.artist);
const rowOf = ({ title, artist = '', album = '', link = '', added = false }) => ({ id: `queue:${title}|${artist}`, title, artist, album, link, added, cover: null });

class SpotifyQueue extends EventEmitter {
  constructor(underglow) {
    super();
    this.underglow = underglow;
    this.songs = [];         // the song playing, then the next ones
    this.reading = false;
    this.error = null;
    this.at = 0;             // when last read
    this.wanted = false;     // a reading waits for a better moment
    this.playingKey = '';
    this.shuffle = null;
    this.covers = new Map(); // an album's link → its cover's address, or null
  }

  isOn() { return this.underglow.playlist.showsQueue() && Boolean(this.underglow.playlist.win); }
  /** Spotify's song playing (or paused), or null. */
  playing() { const { song } = this.underglow.nowPlaying; return song?.title && /spotify/i.test(song.app || '') ? song : null; }

  /** The panel turned to the queue. */
  open() { this.playingKey = ''; this.at = 0; this.heard(); }

  heard() {
    if (!this.isOn()) return;
    const song = this.playing();
    if (!song) { this.playingKey = ''; return; }
    const key = this.underglow.nowPlaying.songKey();
    const shuffled = this.shuffle !== null && this.shuffle !== Boolean(song.shuffle);
    this.shuffle = Boolean(song.shuffle);
    if (key === this.playingKey && !shuffled) return;
    this.playingKey = key;
    const on = movedOn(this.songs, song, isSame);
    this.songs = on || [rowOf(song)];
    this.error = null;
    if (!on || shuffled || this.songs.length <= FEW_LEFT || Date.now() - this.at > STALE_MS) this.later(SETTLE_MS);
    this.emit('change');
  }

  later(ms) {
    this.wanted = true;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.look(), ms);
  }

  /** Whether the panel can be seen: no reading for a list behind other windows. */
  seen() {
    const { playlist, livewall, fullscreen, away } = this.underglow;
    return Boolean(playlist.win) && !away && !fullscreen?.length && !livewall?.covers(screen.getDisplayMatching(playlist.win.getBounds()));
  }

  /** The reading that waits, if now is the moment (the windows over the desktop changed, or a while passed). */
  look() {
    if (!this.wanted || !this.isOn() || !this.playing() || !this.seen()) return;
    this.read();
  }

  async read(asked = false) {
    if (this.reading || !this.playing()) return;
    clearTimeout(this.timer);
    this.wanted = false;
    this.reading = true;
    this.error = null;
    this.emit('change');
    const key = this.underglow.nowPlaying.songKey();
    const answer = await this.underglow.player.agent.ask({ do: 'queue', asked, open: asked || this.songs.length < 2 }, READ_TIMEOUT_MS);
    this.reading = false;
    const song = this.playing();
    if (!song) { this.emit('change'); return; }
    if (this.underglow.nowPlaying.songKey() !== key) this.later(SETTLE_MS);   // a new song began meanwhile
    else if (answer.ok) {
      this.at = Date.now();
      this.songs = readAgain(this.songs, rowOf(song), (answer.songs || []).map(rowOf), isSame);
      this.findCovers();
      console.log(`[queue] ${this.songs.length - 1} next`);
    } else if (['in use', 'gave way', 'closed'].includes(answer.error)) { if (answer.error !== 'closed') this.later(RETRY_MS); }
    else {
      this.error = answer.error === 'not installed' ? 'Spotify isn’t installed on this PC' : 'Couldn’t read Spotify’s queue';
      console.warn('[queue]', answer.error || 'nothing read');
    }
    this.emit('change');
  }

  /** The songs' covers, by their albums' public pages at Spotify; else from Apple's catalog. */
  async findCovers() {
    const work = this.songs.slice(1).filter((s) => !s.cover);
    const coverOf = async ({ link, title, artist, album }) => {
      const id = link.match(/\/album\/([A-Za-z0-9]{22})/)?.[1];
      if (id) {
        const response = await net.fetch(`https://open.spotify.com/oembed?url=https://open.spotify.com/album/${id}`, { headers: { 'user-agent': AGENT } });
        const url = response.ok ? (await response.json()).thumbnail_url : null;
        if (/^https:\/\//.test(url || '')) return url;
      }
      return catalog.songArt(title, artist, album);
    };
    const next = async () => {
      for (let song = work.shift(); song; song = work.shift()) {
        const key = song.link || song.id;
        if (!this.covers.has(key)) this.covers.set(key, await coverOf(song).catch(() => null));
        const cover = this.covers.get(key);
        const now = this.songs.find((s) => s.id === song.id);
        if (cover) { song.cover = cover; if (now) now.cover = cover; this.emit('change'); }
      }
    };
    await Promise.all(Array.from({ length: COVERS_AT_ONCE }, next));
    if (this.covers.size > 400) this.covers.clear();
  }

  /** The song in `index` played from the queue, the ones before it passed over, as Spotify does. */
  play(index) {
    const song = this.songs[index];
    if (!song || index === 0) return;
    const nth = this.songs.slice(1, index).filter((s) => s.title === song.title && s.artist === song.artist).length;
    this.underglow.player.playFromQueue(song, nth);
  }
}

module.exports = { SpotifyQueue };
