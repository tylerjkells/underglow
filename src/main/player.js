// Playing a song or an album that was picked in Underglow (an album's song, a search result, the playlist panel), in the
// music app: Spotify, or the Apple Music app. Neither takes orders from other apps, so iBaila's helper
// (helpers/spotify-agent.ps1) searches inside the app's own window and presses its Play button, as a screen reader
// would. While that happens the desktop shows the pick "starting"; it is confirmed by what Windows then says is playing.
const path = require('path');
const { Helper } = require('./helper');
const catalog = require('./catalog');

const PLAY_TIMEOUT_MS = 45000;
const CONFIRM_MS = 7000;
const FAILED_SHOWN_MS = 2500;

const SERVICES = {
  spotify: { mark: { kind: 'spotify', name: 'Spotify' }, command: 'play' },
  appleMusic: { mark: { kind: 'appleMusic', name: 'Apple Music' }, command: 'apple' },
};

/** Two titles of one song: "Song - Remix", "Song (Remix)" and "Song [Remix]" are the same; so is "Song (feat. X)". */
function sameTitle(a = '', b = '') {
  const words = (t) => catalog.plainTitle(t.replace(/\s*[([](feat\.?|ft\.?|with)\s[^)\]]*[)\]]/gi, '')).replace(/\s+/g, ' ');
  const x = words(a), y = words(b);
  return Boolean(x) && (x === y || x.startsWith(`${y} `) || y.startsWith(`${x} `));
}

class Player {
  constructor(underglow) {
    this.underglow = underglow;
    this.agent = new Helper('spotify-agent', path.join(underglow.src, 'helpers', 'spotify-agent.ps1'));
    this.starting = null;
    this.pick = 0;
  }

  /** Where picks play: the app chosen in the settings, else the one playing now, else Spotify. */
  service() {
    const choice = this.underglow.settings.get().listenChoice;
    if (SERVICES[choice]) return choice;
    const app = this.underglow.nowPlaying.song?.app || '';
    return /applemusic|itunes/i.test(app) ? 'appleMusic' : 'spotify';
  }

  setStarting(starting) {
    this.starting = starting;
    this.underglow.desk?.send('desk-starting', starting);
    this.underglow.playlist?.publish();
  }

  /** Plays `{ kind: 'track'|'album', title, artist, album?, picture? }`; true once Windows says it plays. */
  async play({ kind = 'track', title, artist = '', picture = null }) {
    if (!title) return false;
    const pick = ++this.pick;
    this.underglow.files?.release();   // the user's own songs give way
    const name = this.service();
    const service = SERVICES[name];
    const starting = { id: `${kind}:${pick}`, title, artist, picture, album: kind === 'album', mark: service.mark };
    this.setStarting(starting);
    const before = this.underglow.nowPlaying.songKey();
    console.log(`[play] ${kind} "${title}" by ${artist || '?'} in ${service.mark.name}`);

    const answer = await this.agent.ask({ do: service.command, kind, title, artist }, PLAY_TIMEOUT_MS);
    if (pick !== this.pick) return false;   // a newer pick took over
    const started = answer.ok !== false && await this.confirm(kind, title, before);
    if (pick !== this.pick) return false;
    if (started) {
      this.setStarting(null);
      // "Start songs at 0:15": past the intro.
      if (kind === 'track' && this.underglow.settings.get().general?.startLater) this.underglow.nowPlaying.command('seek 15');
      return true;
    }
    console.warn(`[play] didn't start: ${answer.error || 'nothing new played'}`);
    this.setStarting({ ...starting, failed: true, why: answer.error === 'not installed' ? `${service.mark.name} isn't installed` : undefined });
    setTimeout(() => { if (pick === this.pick) this.setStarting(null); }, FAILED_SHOWN_MS);
    return false;
  }

  /** One of the user's Spotify playlists (main/spotifylists.js), always in Spotify; true once something of it plays. */
  async playList(entry) {
    const pick = ++this.pick;
    this.setStarting(null);
    this.underglow.files?.release();
    const before = this.underglow.nowPlaying.songKey();
    const answer = await this.agent.ask({ do: 'playlist', name: entry.name, rest: entry.rest }, PLAY_TIMEOUT_MS);
    if (pick !== this.pick) return false;
    const started = answer.ok === true && (answer.already || await this.confirm('album', '', before));
    if (!started) console.warn(`[play] playlist didn't start: ${answer.error || 'nothing new played'}`);
    return Boolean(started);
  }

  /** A song of Spotify's queue, by its own button on the queue's page: the queue goes on from it. */
  async playFromQueue(song, nth) {
    const pick = ++this.pick;
    const starting = { id: `track:${pick}`, title: song.title, artist: song.artist, picture: song.cover, album: false, mark: SERVICES.spotify.mark };
    this.setStarting(starting);
    const answer = await this.agent.ask({ do: 'play-queue', title: song.title, artist: song.artist, nth }, PLAY_TIMEOUT_MS);
    if (pick !== this.pick) return false;
    const started = answer.ok === true && await this.confirm('track', song.title, '');
    if (pick !== this.pick) return false;
    if (started) { this.setStarting(null); return true; }
    console.warn(`[play] song of the queue didn't start: ${answer.error || 'nothing new played'}`);
    this.setStarting({ ...starting, failed: true });
    setTimeout(() => { if (pick === this.pick) this.setStarting(null); }, FAILED_SHOWN_MS);
    this.underglow.spotifyQueue.later(0);
    return false;
  }

  /** Waits for Windows to say the pick plays: the song by its title, an album by any new song starting. */
  confirm(kind, title, before) {
    const { nowPlaying } = this.underglow;
    const playing = () => {
      const song = nowPlaying.song;
      if (!song?.playing) return false;
      return kind === 'track' ? sameTitle(song.title, title) : nowPlaying.songKey() !== before || sameTitle(song.album, title);
    };
    if (playing()) return Promise.resolve(true);
    return new Promise((resolve) => {
      const done = (value) => { clearTimeout(timer); nowPlaying.off('heard', check); resolve(value); };
      const check = () => { if (playing()) done(true); };
      const timer = setTimeout(() => done(false), CONFIRM_MS);
      nowPlaying.on('heard', check);
    });
  }

  /** An album's song, picked in the desktop player (desk-album-play: the songs as main gave them, and its index). */
  playSong({ songs, index, artist }) {
    const song = songs?.[index];
    if (!song) return false;
    return this.play({ kind: 'track', title: song.title, artist: song.artist || artist, picture: song.art });
  }

  /** A search result: a song or an album. */
  playItem(item) {
    if (!item) return false;
    if (item.kind === 'song') return this.play({ kind: 'track', title: item.title, artist: item.artist, picture: item.art });
    if (item.kind === 'album') return this.play({ kind: 'album', title: item.title, artist: item.artist, picture: item.art });
    return false;
  }

  stop() { this.agent.stop(); }
}

module.exports = { Player, sameTitle };
