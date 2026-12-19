// Lyrics for the desktop, from LRCLIB (lrclib.net: free, no account or key): timed lyrics where it has them, plain
// otherwise. The desktop's lyric looks need every word timed, so the words of a timed line share out its time, and the
// lines of plain lyrics share out the song.
const fs = require('fs');
const path = require('path');
const { app, net } = require('electron');
const { leadArtist } = require('./catalog');

const AGENT = 'Underglow/0.1 (personal desktop music app)';
const API = 'https://lrclib.net/api';

/** "Song (feat. X)" or "Song - 2015 Remaster" → "Song", as lyrics sites name it. */
function plainSongTitle(title = '') {
  return title
    .replace(/\s*[([](feat\.?|ft\.?|with)\s[^)\]]*[)\]]/gi, '')
    .replace(/\s+-\s+.*(remaster|version|edit|mix|live|mono|stereo).*$/i, '')
    .trim();
}

async function getJson(url) {
  const response = await net.fetch(url, { headers: { 'user-agent': AGENT } });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`lyrics answered ${response.status}`);
  return response.json();
}

/** LRCLIB's record for the song: the exact match first, else the closest search result (timed first). */
async function fetchRecord({ title, artist, album, duration }) {
  const name = plainSongTitle(title);
  const who = leadArtist(artist);
  const exact = new URLSearchParams({ track_name: name, artist_name: who });
  if (album) exact.set('album_name', album);
  if (duration > 0) exact.set('duration', String(Math.round(duration)));
  const found = await getJson(`${API}/get?${exact}`);
  if (found && (found.syncedLyrics || found.plainLyrics || found.instrumental)) return found;

  const results = (await getJson(`${API}/search?${new URLSearchParams({ track_name: name, artist_name: who })}`)) || [];
  const near = (r) => !(duration > 0) || !r.duration || Math.abs(r.duration - duration) <= 4;
  return results.find((r) => near(r) && r.syncedLyrics) || results.find((r) => near(r) && r.plainLyrics) || null;
}

/** Timed lines from LRC text: `[mm:ss.xx] words`, several stamps on a line allowed. */
function parseLrc(text) {
  const lines = [];
  for (const raw of text.split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    if (!stamps.length) continue;
    const words = raw.replace(/\[[^\]]*\]/g, '').trim();
    for (const [, minutes, seconds] of stamps) lines.push({ time: Number(minutes) * 60 + Number(seconds), text: words });
  }
  return lines.sort((a, b) => a.time - b.time);
}

/** A line's words, timed from `start` across `span` seconds by their length; words in parentheses are adlibs, unless
 *  the whole line is one. */
function timeLine(text, start, span) {
  const tokens = text.split(/\s+/).filter(Boolean);
  let inside = false;
  const marked = tokens.map((token) => {
    const opens = token.startsWith('(');
    const adlib = inside || opens;
    if (opens) inside = true;
    if (token.endsWith(')')) inside = false;
    return { token, adlib };
  });
  if (marked.every((m) => m.adlib)) marked.forEach((m) => { m.adlib = false; });
  const weights = marked.map((m) => m.token.replace(/[^\p{L}\p{N}']/gu, '').length + 2);
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  const words = [];
  const adlibs = [];
  let at = start;
  marked.forEach((m, i) => {
    const length = (span * weights[i]) / total;
    const word = { text: m.token, start: round(at), end: round(at + length) };
    (m.adlib ? adlibs : words).push(word);
    at += length;
  });
  return { time: round(start), text: words.map((w) => w.text).join(' '), words, adlibs };
}

const round = (n) => Math.round(n * 1000) / 1000;

/** How long a line is sung at most: about two words a second, so a line before a long break doesn't stretch across it. */
const singingTime = (text) => Math.max(1.2, text.split(/\s+/).filter(Boolean).length * 0.5 + 0.4);

function timedLyrics(lrc, duration) {
  const lines = parseLrc(lrc);
  const out = [];
  lines.forEach((line, i) => {
    if (!line.text) return;   // an empty stamp marks a break: it only ends the line before
    const next = lines[i + 1]?.time ?? (duration > 0 ? duration : line.time + 6);
    const span = Math.max(0.3, Math.min(next - line.time - 0.05, singingTime(line.text)));
    out.push(timeLine(line.text, line.time, span));
  });
  return { isSynced: true, lines: out };
}

/** Plain lyrics spread over the song, from a short intro to just before the end, each line by its length. */
function spreadLyrics(plain, duration) {
  const texts = plain.split(/\r?\n/).map((t) => t.trim()).filter(Boolean);
  const length = duration > 0 ? duration : texts.length * 3.5;
  const from = Math.min(length * 0.06, 12), to = length * 0.95;
  const weights = texts.map((t) => t.split(/\s+/).length + 2);
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  let at = from;
  const lines = texts.map((text, i) => {
    const share = ((to - from) * weights[i]) / total;
    const line = timeLine(text, at, Math.min(share * 0.9, singingTime(text) * 1.5));
    at += share;
    return line;
  });
  return { isSynced: false, lines };
}

const cache = new Map();   // song id → Promise of the desktop's LyricsResult
const picks = new Map();   // song id → the LRCLIB record the user picked for it ("Which song is this?"), kept on disk
const picksFile = () => path.join(app.getPath('userData'), 'lyrics-picks.json');
try {
  for (const [song, id] of Object.entries(JSON.parse(fs.readFileSync(picksFile(), 'utf8')))) {
    if (/^\d+$/.test(String(id))) picks.set(song, String(id));
  }
} catch { /* none picked yet */ }

/** LRCLIB's records as the search window lists them: timed ones first, each once. */
function hitsOf(records) {
  const seen = new Set();
  return (records || [])
    .filter((r) => (r.syncedLyrics || r.plainLyrics) && !seen.has(r.id) && seen.add(r.id))
    .sort((a, b) => Boolean(b.syncedLyrics) - Boolean(a.syncedLyrics))
    .slice(0, 30)
    .map((r) => ({
      title: r.trackName || '',
      artist: [r.artistName, r.albumName].filter(Boolean).join(' — ') + (r.syncedLyrics ? '' : ' · words only, not timed'),
      url: `lrclib:${r.id}`,
    }));
}

/** What the search window first asks for the song playing. */
const queryFor = (song) => `${plainSongTitle(song.title)} ${leadArtist(song.artist)}`.trim();

/** LRCLIB's songs that could be this one. */
async function candidates(song) {
  const byName = await getJson(`${API}/search?${new URLSearchParams({ track_name: plainSongTitle(song.title), artist_name: leadArtist(song.artist) })}`);
  if (byName?.length) return hitsOf(byName);
  return hitsOf(await getJson(`${API}/search?${new URLSearchParams({ q: queryFor(song) })}`));
}

/** LRCLIB's songs for the user's own words. */
async function search(text) {
  return hitsOf(await getJson(`${API}/search?${new URLSearchParams({ q: String(text).slice(0, 200) })}`));
}

/** The record picked for this song: its words from now on, fetched afresh. */
function choose(song, url) {
  const id = /^lrclib:(\d+)$/.exec(url || '')?.[1];
  if (!id || !song?.id) return false;
  picks.set(song.id, id);
  while (picks.size > 500) picks.delete(picks.keys().next().value);
  fs.writeFile(picksFile(), JSON.stringify(Object.fromEntries(picks)), () => {});
  cache.delete(song.id);
  return true;
}

/** The desktop's lyrics for a song (`song`: { id, title, artist, album, duration }). A failure isn't kept: the page
 *  asks again. */
function lyricsFor(song) {
  if (!cache.has(song.id)) {
    const result = (async () => {
      const base = { songID: song.id, title: song.title, artist: song.artist, duration: song.duration };
      try {
        const record = picks.has(song.id) ? await getJson(`${API}/get/${picks.get(song.id)}`) : await fetchRecord(song);
        if (record?.syncedLyrics) return { ...base, status: 'found', lyrics: timedLyrics(record.syncedLyrics, song.duration) };
        if (record?.plainLyrics) return { ...base, status: 'found', lyrics: spreadLyrics(record.plainLyrics, song.duration) };
        return { ...base, status: 'none', lyrics: null };
      } catch (error) {
        console.warn('[lyrics] could not fetch:', error.message);
        cache.delete(song.id);
        return { ...base, status: 'failed', lyrics: null };
      }
    })();
    cache.set(song.id, result);
    if (cache.size > 50) cache.delete(cache.keys().next().value);
  }
  return cache.get(song.id);
}

module.exports = { lyricsFor, candidates, search, choose, queryFor, parseLrc, timedLyrics, spreadLyrics };
