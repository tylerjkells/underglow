// The user's Spotify playlists (and saved albums and artists), as Spotify's own window lists them
// (helpers/spotify-library.ps1), kept in <userData>/spotify-lists.json so they are there at once. Read again when asked
// for and older than a while; never sent anywhere.
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const { app } = require('electron');

const FRESH_MS = 10 * 60 * 1000;
const READ_TIMEOUT_MS = 45000;
const NOT_MUSIC = /^(podcast|audiobook|folder)/i;

/** A library row's words after its name: "Pinned Playlist • 107 songs", "Album • Frank Ocean". */
function entryOf({ name, rest = '' }) {
  const pinned = /^Pinned\s/.test(rest);
  const [kind, ...by] = rest.replace(/^Pinned\s+/, '').split('•').map((part) => part.trim());
  return { name, rest, kind, by: by.join(' • '), pinned };
}
const isMusic = (entry) => Boolean(entry.name) && !NOT_MUSIC.test(entry.kind);

class SpotifyLists extends EventEmitter {
  constructor(underglow) {
    super();
    this.underglow = underglow;
    this.file = path.join(app.getPath('userData'), 'spotify-lists.json');
    this.at = 0;
    this.list = [];
    this.reading = false;
    this.error = null;
    try {
      const kept = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (Array.isArray(kept.list)) { this.list = kept.list.filter((e) => typeof e?.name === 'string'); this.at = Number(kept.at) || 0; }
    } catch { /* none kept yet */ }
  }

  /** Read again if old. Spotify is opened for it only when there is nothing to show yet, or the user asked. */
  async refresh(asked = false) {
    if (this.reading || (!asked && Date.now() - this.at < FRESH_MS)) return;
    this.reading = true;
    this.error = null;
    this.emit('change');
    const answer = await this.underglow.player.agent.ask({ do: 'library', open: asked || !this.list.length }, READ_TIMEOUT_MS);
    this.reading = false;
    if (answer.ok && answer.lists?.length) {
      this.list = answer.lists.map(entryOf).filter(isMusic);
      this.at = Date.now();
      fs.writeFile(this.file, JSON.stringify({ at: this.at, list: this.list }), () => {});
      console.log(`[spotify lists] ${this.list.length} read`);
    } else if (answer.error !== 'closed' && answer.error !== 'gave way') {
      this.error = answer.error === 'not installed' ? 'Spotify isn’t installed on this PC' : 'Couldn’t read your playlists from Spotify';
      console.warn('[spotify lists]', answer.error || 'nothing read');
    }
    this.emit('change');
  }
}

module.exports = { SpotifyLists, entryOf, isMusic };
