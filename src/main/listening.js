// The listening widget (widgets/listening.html): how long the user has listened today and this week, their top
// artists and what played last. Underglow counts it itself, while the widget is on: every five seconds of a song playing
// are added to the day's total, and a song heard for 30 seconds counts as played. It is kept on this PC only, in
// listening.json (90 days), and "Clear History" in the settings forgets it.
const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const { UnderglowWidget } = require('./underglowwidget');

const TICK_S = 5;
const PLAYED_S = 30;
const KEEP_DAYS = 90;
const RECENT = 20;
const SAVE_MS = 60 * 1000;

const dayKey = (at = Date.now()) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
/** The first of several artists ("A, B", "A & B", "A feat. B"): who the song is by, for the top artists. */
const leadArtist = (name = '') => name.split(/\s*(?:,|&|\bfeat\.?|\bft\.?|\bwith\b|\bx\b)\s*/i)[0].trim() || name.trim();

class Listening extends UnderglowWidget {
  constructor(underglow) {
    super(underglow, { part: 'listening', title: 'Your Listening', size: { width: 380, height: 360 }, defaultPlace: [0.68, 0.22] });
    this.file = path.join(app.getPath('userData'), 'listening.json');
    this.log = this.load();
    this.current = null;
    this.dirty = false;
  }

  load() {
    try {
      const log = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (log && typeof log.days === 'object') return { days: log.days, recent: Array.isArray(log.recent) ? log.recent : [] };
    } catch { /* none yet */ }
    return { days: {}, recent: [] };
  }

  save() {
    if (!this.dirty) return;
    const oldest = dayKey(Date.now() - KEEP_DAYS * 86400000);
    for (const key of Object.keys(this.log.days)) if (key < oldest) delete this.log.days[key];
    try { fs.writeFileSync(this.file, JSON.stringify(this.log)); this.dirty = false; } catch (error) { console.warn('[listening] could not save:', error.message); }
  }

  start() {
    this.loop = setInterval(() => this.tick(), TICK_S * 1000);
    this.saving = setInterval(() => this.save(), SAVE_MS);
  }

  stop() {
    clearInterval(this.loop);
    clearInterval(this.saving);
    this.current = null;
    this.save();
  }

  tick() {
    const song = this.underglow.nowPlaying?.song;
    if (!song?.title || !song.playing) { this.current = null; return; }
    const artist = song.artist || '';
    const key = `${song.title}\u0001${artist}`;
    if (this.current?.key !== key) this.current = { key, seconds: 0, counted: false };
    this.current.seconds += TICK_S;
    const today = dayKey();
    const day = this.log.days[today] || (this.log.days[today] = { seconds: 0, artists: {}, songs: {} });
    day.seconds += TICK_S;
    const lead = leadArtist(artist) || 'Unknown artist';
    day.artists[lead] = (day.artists[lead] || 0) + TICK_S;
    const entry = day.songs[key] || (day.songs[key] = { title: song.title, artist, seconds: 0, plays: 0 });
    entry.seconds += TICK_S;
    if (!this.current.counted && this.current.seconds >= PLAYED_S) {
      this.current.counted = true;
      entry.plays++;
      const last = this.log.recent[0];
      if (!(last && last.title === song.title && last.artist === artist && Date.now() - last.at < 15 * 60000)) {
        this.log.recent.unshift({ title: song.title, artist, at: Date.now() });
        this.log.recent.length = Math.min(this.log.recent.length, RECENT);
      }
    }
    this.dirty = true;
    this.publish();
  }

  data() {
    const week = [];
    const artists = {};
    for (let i = 6; i >= 0; i--) {
      const at = Date.now() - i * 86400000;
      const day = this.log.days[dayKey(at)];
      week.push({ at, minutes: Math.floor((day?.seconds || 0) / 60) });
      for (const [name, seconds] of Object.entries(day?.artists || {})) artists[name] = (artists[name] || 0) + seconds;
    }
    const top = Object.entries(artists).sort((a, b) => b[1] - a[1]).slice(0, 3)
      .map(([name, seconds]) => ({ name, minutes: Math.floor(seconds / 60) }));
    return {
      today: week[6].minutes,
      week,
      weekTotal: week.reduce((sum, d) => sum + d.minutes, 0),
      top,
      recent: this.log.recent.slice(0, 3),
    };
  }

  async ask(action) {
    if (action !== 'clear') return null;
    this.log = { days: {}, recent: [] };
    this.current = null;
    this.dirty = true;
    this.save();
    this.publish();
    return { ok: true };
  }
}

module.exports = { Listening };
