// Albums and their songs, from Apple's public catalog (the iTunes Search API: no account or key). The desktop's cover
// flow shows the playing artist's albums, oldest at the left, and opens one to its songs.
const { app, net } = require('electron');

const AGENT = 'Underglow/0.1 (personal desktop music app)';
const ART_SIZE = '600x600bb';

const country = () => (app.getLocaleCountryCode() || 'US').toUpperCase();

async function getJson(url) {
  const response = await net.fetch(url, { headers: { 'user-agent': AGENT } });
  if (!response.ok) throw new Error(`catalog answered ${response.status}`);
  return response.json();
}

/** The name to look an artist up by: the first of several ("JID, 6LACK", "A & B", "A feat. B"). */
function leadArtist(name = '') {
  return name.split(/\s*(?:,|&|\bfeat\.?|\bft\.?|\bwith\b|\bx\b)\s*/i)[0].trim() || name.trim();
}

/** A title made comparable: lower case, without "- Single", "(Deluxe Edition)", "[Remastered]" and the like. */
function plainTitle(title = '') {
  return title.toLowerCase()
    .replace(/\s+-\s+(single|ep)$/i, '')
    .replace(/\s*[([][^)\]]*(deluxe|edition|remaster|version|expanded|anniversary|bonus)[^)\]]*[)\]]/gi, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

const bigArt = (url) => (url ? url.replace(/\/\d+x\d+bb\./, `/${ART_SIZE}.`) : null);
const yearOf = (date) => (date ? String(new Date(date).getFullYear()) : '');

function albumOf(result) {
  return {
    id: String(result.collectionId),
    title: result.collectionName.replace(/\s+-\s+(Single|EP)$/, ''),
    line: yearOf(result.releaseDate),
    art: bigArt(result.artworkUrl100),
    date: result.releaseDate || '',
    single: /\s-\sSingle$/.test(result.collectionName),
    tracks: result.trackCount || 0,
    explicit: result.collectionExplicitness === 'explicit',
  };
}

const artistCache = new Map();   // lead artist (lower case) → Promise of albums

/** The artist's albums and EPs, oldest first; one of each (the explicit one where there are two). */
function artistAlbums(artist) {
  const lead = leadArtist(artist);
  const key = lead.toLowerCase();
  if (!artistCache.has(key)) {
    const found = (async () => {
      const search = await getJson(`https://itunes.apple.com/search?term=${encodeURIComponent(lead)}&entity=musicArtist&limit=5&country=${country()}`);
      const artists = search.results || [];
      const match = artists.find((a) => a.artistName?.toLowerCase() === key) || artists[0];
      if (!match) return [];
      const looked = await getJson(`https://itunes.apple.com/lookup?id=${match.artistId}&entity=album&limit=200&country=${country()}`);
      const byTitle = new Map();
      for (const result of looked.results || []) {
        if (result.wrapperType !== 'collection' || !result.collectionName) continue;
        const album = albumOf(result);
        if (album.single) continue;
        const kept = byTitle.get(plainTitle(album.title));
        if (!kept || (album.explicit && !kept.explicit)) byTitle.set(plainTitle(album.title), album);
      }
      return [...byTitle.values()].sort((a, b) => a.date.localeCompare(b.date));
    })();
    found.catch(() => artistCache.delete(key));   // a failed lookup is tried again next time
    artistCache.set(key, found);
    if (artistCache.size > 40) artistCache.delete(artistCache.keys().next().value);
  }
  return artistCache.get(key);
}

/** One album by name and artist (for a song whose album isn't among the artist's own, a single or a feature). */
async function findAlbum(title, artist) {
  const term = `${leadArtist(artist)} ${title}`;
  const search = await getJson(`https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=album&limit=10&country=${country()}`);
  const want = plainTitle(title);
  const result = (search.results || []).find((r) => plainTitle(r.collectionName) === want);
  return result ? albumOf(result) : null;
}

/** An album's songs, in order. */
async function albumSongs(albumId) {
  const looked = await getJson(`https://itunes.apple.com/lookup?id=${encodeURIComponent(albumId)}&entity=song&limit=200&country=${country()}`);
  return (looked.results || [])
    .filter((r) => r.wrapperType === 'track' && r.kind === 'song')
    .sort((a, b) => (a.discNumber - b.discNumber) || (a.trackNumber - b.trackNumber))
    .map((r) => ({
      title: r.trackName,
      artist: r.artistName,
      duration: (r.trackTimeMillis || 0) / 1000,
      art: bigArt(r.artworkUrl100),
      album: r.collectionName,
      catalogId: String(r.trackId),
      isrc: r.isrc || null,
    }));
}

/** A song's cover from the catalog (for players that give Windows none): the song itself, else its album. */
async function songArt(title, artist, album) {
  const q = encodeURIComponent(`${leadArtist(artist)} ${title.replace(/\s*[([].*?[)\]]/g, '')}`);
  const found = await getJson(`https://itunes.apple.com/search?term=${q}&entity=song&limit=10&country=${country()}`);
  const want = plainTitle(title);
  const results = found.results || [];
  const song = results.find((r) => plainTitle(r.trackName) === want && (!album || plainTitle(r.collectionName) === plainTitle(album)))
    || results.find((r) => plainTitle(r.trackName) === want);
  if (song?.artworkUrl100) return bigArt(song.artworkUrl100);
  const albumFound = album ? await findAlbum(album, artist).catch(() => null) : null;
  return albumFound?.art || null;
}

/** An image as a data: URL (the pages read its colors, which needs the picture on their own origin). */
async function dataUrlOf(url) {
  const response = await net.fetch(url, { headers: { 'user-agent': AGENT } });
  if (!response.ok) throw new Error(`image answered ${response.status}`);
  const type = response.headers.get('content-type') || 'image/jpeg';
  if (!type.startsWith('image/')) throw new Error('not an image');
  return `data:${type};base64,${Buffer.from(await response.arrayBuffer()).toString('base64')}`;
}

const songsCache = new Map();   // artist (lower case) → Promise of songs

/** An artist's songs, the most listened to first (as the catalog's search ranks them), one of each title. */
function artistSongs(artist, limit = 30) {
  const lead = leadArtist(artist);
  const key = lead.toLowerCase();
  if (!songsCache.has(key)) {
    const found = (async () => {
      const q = encodeURIComponent(lead);
      const result = await getJson(`https://itunes.apple.com/search?term=${q}&entity=song&attribute=artistTerm&limit=60&country=${country()}`);
      const seen = new Set();
      const songs = [];
      for (const r of result.results || []) {
        if (r.kind !== 'song' || !r.artistName?.toLowerCase().includes(key)) continue;
        const plain = plainTitle(r.trackName.replace(/\s*[([](feat\.?|ft\.?|with)\s[^)\]]*[)\]]/gi, ''));
        if (seen.has(plain)) continue;
        seen.add(plain);
        songs.push({
          id: `song:${r.trackId}`, title: r.trackName, artist: r.artistName, album: r.collectionName,
          cover: bigArt(r.artworkUrl100), duration: (r.trackTimeMillis || 0) / 1000,
        });
      }
      return songs;
    })();
    found.catch(() => songsCache.delete(key));
    songsCache.set(key, found);
    if (songsCache.size > 40) songsCache.delete(songsCache.keys().next().value);
  }
  return songsCache.get(key).then((songs) => songs.slice(0, limit));
}

/** Songs, albums and artists for a search (the desktop's search bar). */
async function search(term) {
  const q = encodeURIComponent(term);
  const [songs, albums, artists] = await Promise.all([
    getJson(`https://itunes.apple.com/search?term=${q}&entity=song&limit=12&country=${country()}`),
    getJson(`https://itunes.apple.com/search?term=${q}&entity=album&limit=8&country=${country()}`),
    getJson(`https://itunes.apple.com/search?term=${q}&entity=musicArtist&limit=6&country=${country()}`),
  ]);
  return {
    songs: (songs.results || []).map((r) => ({
      kind: 'song', id: `song:${r.trackId}`, title: r.trackName, artist: r.artistName, album: r.collectionName,
      art: bigArt(r.artworkUrl100), duration: (r.trackTimeMillis || 0) / 1000,
    })),
    albums: (albums.results || []).map((r) => ({
      kind: 'album', id: `album:${r.collectionId}`, title: r.collectionName.replace(/\s+-\s+(Single|EP)$/, ''),
      artist: r.artistName, art: bigArt(r.artworkUrl100), albumId: String(r.collectionId),
    })),
    artists: (artists.results || []).map((r) => ({ kind: 'artist', id: `artist:${r.artistId}`, title: r.artistName })),
  };
}

module.exports = { artistAlbums, findAlbum, albumSongs, artistSongs, songArt, dataUrlOf, search, leadArtist, plainTitle };
