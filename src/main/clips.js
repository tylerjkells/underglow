// The live wallpaper's clips: music-video previews (about 30 s each, Apple's own, from the iTunes Search API: no
// account or key). For a song, its own video first, then other videos of its artists. Kept on disk (Clips, at most
// 500 MB, the oldest unused go first) and remembered per song, so a song plays its clip at once the next time.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { app, net } = require('electron');
const catalog = require('./catalog');

const AGENT = 'Underglow/0.1 (personal desktop music app)';
const MAX_BYTES = 500 * 1024 * 1024;
const MAX_CHOICES = 5;
const NONE_RECHECK_MS = 3 * 24 * 3600 * 1000;
const INDEX_VERSION = 3;   // entries from before are looked up again

const folder = () => path.join(app.getPath('userData'), 'Clips');
const indexFile = () => path.join(folder(), 'index.json');

let index = null;   // song key → { choices: [{ kind, source, title }], chosen, date }

function loadIndex() {
  if (index) return index;
  try { index = JSON.parse(fs.readFileSync(indexFile(), 'utf8')); } catch { index = {}; }
  return index;
}

let saveTimer = null;
function saveIndex() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fs.mkdirSync(folder(), { recursive: true });
    fs.writeFileSync(indexFile(), JSON.stringify(index));
  }, 500);
}

const simple = (text = '') => catalog.plainTitle(text.replace(/\s*[([](feat\.?|ft\.?|with)\s[^)\]]*[)\]]/gi, ''));
const songKey = (title, artist) => `${simple(catalog.leadArtist(artist))}|${simple(title)}`;

async function getJson(url) {
  const response = await net.fetch(url, { headers: { 'user-agent': AGENT } });
  if (!response.ok) throw new Error(`catalog answered ${response.status}`);
  return response.json();
}

/** The song's artists: the lead, then those with them ("A, B & C", "feat. D"). */
function artistsOf(artist = '', title = '') {
  const names = artist.split(/\s*(?:,|&|\bfeat\.?|\bft\.?|\bwith\b|\bx\b)\s*/i);
  const inTitle = title.match(/[([](?:feat\.?|ft\.?|with)\s([^)\]]+)[)\]]/i);
  if (inTitle) names.push(...inTitle[1].split(/\s*(?:,|&)\s*/));
  return [...new Set(names.map((n) => n.trim()).filter(Boolean))].slice(0, 3);
}

const hashOf = (text) => parseInt(crypto.createHash('sha1').update(text).digest('hex').slice(0, 8), 16);

/** Finds the clips for a song, its own video first. Remembered; a song with none is looked at again after 3 days. */
async function choicesFor(title, artist, artistOverride = null) {
  const key = songKey(title, artistOverride || artist);
  const known = loadIndex()[key];
  if (known?.v === INDEX_VERSION && (known.choices.length || Date.now() - known.date < NONE_RECHECK_MS)) return { key, ...known };

  const wanted = simple(title);
  const own = [];
  const others = [];   // per artist, the lead first: their other videos stand in for the song's own
  for (const name of artistOverride ? [artistOverride] : artistsOf(artist, title)) {
    const lead = simple(name);
    const found = await getJson(`https://itunes.apple.com/search?term=${encodeURIComponent(`${name} ${title}`)}&entity=musicVideo&limit=10&country=us`);
    let artistId = null;
    for (const r of found.results || []) {
      if (!r.previewUrl || !simple(r.artistName).includes(lead)) continue;
      artistId = artistId || r.artistId;
      if (simple(r.trackName) === wanted) own.push({ kind: 'musicVideo', source: r.previewUrl, title: r.trackName });
    }
    if (!artistId) {
      const people = await getJson(`https://itunes.apple.com/search?term=${encodeURIComponent(name)}&entity=musicArtist&limit=3&country=us`);
      artistId = (people.results || []).find((a) => simple(a.artistName) === lead)?.artistId;
    }
    const theirs = [[], [], [], []];   // by billing: their own videos, theirs first with others, shared, guest spots
    others.push(theirs);
    if (artistId) {
      // Apple lists every video an artist is on, as a guest too: their own first, then shared ones, guest spots last.
      const billing = (r) => { const by = simple(r.artistName); return by === lead ? 0 : by.startsWith(lead) ? 1 : by.includes(lead) && !/\bfeat\b/i.test(r.trackName) ? 2 : 3; };
      const videos = await getJson(`https://itunes.apple.com/lookup?id=${artistId}&entity=musicVideo&limit=50&country=us`);
      const tracks = (videos.results || []).filter((r) => r.wrapperType === 'track' && r.previewUrl);
      for (const r of tracks) {
        const clip = { kind: simple(r.trackName) === wanted ? 'musicVideo' : 'artistVideo', source: r.previewUrl, title: r.trackName };
        (clip.kind === 'musicVideo' ? own : theirs[billing(r)]).push(clip);
      }
    }
    if (own.length) break;
  }
  // Else another video of the lead artist (then of those with them), the best billed first, picked within that by the
  // song, so each song keeps its own.
  const seen = new Set();
  const unique = (list) => list.filter((c) => !seen.has(c.source) && seen.add(c.source));
  const rotate = (list) => {
    const start = list.length ? hashOf(key) % list.length : 0;
    return [...list.slice(start), ...list.slice(0, start)];
  };
  const choices = [...unique(own), ...others.flatMap((tiers) => tiers.flatMap((tier) => rotate(unique(tier))))].slice(0, MAX_CHOICES);
  const entry = { v: INDEX_VERSION, choices, chosen: 0, date: Date.now() };
  loadIndex()[key] = entry;
  saveIndex();
  return { key, ...entry };
}

function choose(key, chosen) {
  const entry = loadIndex()[key];
  if (!entry || chosen < 0 || chosen >= entry.choices.length) return;
  entry.chosen = chosen;
  saveIndex();
}

const fileNameOf = (source) => `${crypto.createHash('sha256').update(source).digest('hex').slice(0, 24)}.m4v`;

/** The clip's file, fetched if not kept yet; `onProgress(fraction)` while fetching. */
async function fileFor(clip, onProgress = () => {}) {
  const name = fileNameOf(clip.source);
  const file = path.join(folder(), name);
  if (fs.existsSync(file)) {
    const now = new Date();
    fs.utimesSync(file, now, now);   // used: kept longest
    return name;
  }
  fs.mkdirSync(folder(), { recursive: true });
  const response = await net.fetch(clip.source, { headers: { 'user-agent': AGENT } });
  if (!response.ok || !response.body) throw new Error(`clip answered ${response.status}`);
  const total = Number(response.headers.get('content-length')) || 0;
  const part = `${file}.part`;
  const out = fs.createWriteStream(part);
  let got = 0;
  try {
    for await (const chunk of response.body) {
      out.write(chunk);
      got += chunk.length;
      if (total) onProgress(Math.min(got / total, 1));
    }
  } finally {
    await new Promise((resolve) => out.end(resolve));
  }
  fs.renameSync(part, file);
  trim(name);
  return name;
}

/** Keeps the clips under 500 MB, the least recently used going first; `keep` stays. */
function trim(keep) {
  let files;
  try {
    files = fs.readdirSync(folder()).filter((f) => f.endsWith('.m4v')).map((f) => {
      const stat = fs.statSync(path.join(folder(), f));
      return { f, size: stat.size, time: stat.mtimeMs };
    });
  } catch { return; }
  let bytes = files.reduce((sum, x) => sum + x.size, 0);
  for (const x of files.sort((a, b) => a.time - b.time)) {
    if (bytes <= MAX_BYTES) break;
    if (x.f === keep) continue;
    try { fs.unlinkSync(path.join(folder(), x.f)); bytes -= x.size; } catch { /* in use */ }
  }
}

/** How much the kept clips take; clearing keeps the one playing. */
function storage() {
  try { return fs.readdirSync(folder()).reduce((sum, f) => sum + fs.statSync(path.join(folder(), f)).size, 0); } catch { return 0; }
}

function clear(keep) {
  try {
    for (const f of fs.readdirSync(folder())) if (f.endsWith('.m4v') && f !== keep) fs.unlinkSync(path.join(folder(), f));
  } catch { /* nothing kept */ }
  return storage();
}

module.exports = { choicesFor, choose, fileFor, songKey, storage, clear, folder };
