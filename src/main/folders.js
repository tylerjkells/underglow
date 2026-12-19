// The user's own music: folders of songs dropped on the playlist panel (or added from its menu), each a playlist.
// Kept in <userData>/folders.json, the folders only: their songs are looked for afresh when shown. A song's title,
// artist and album come from its tags (MP3's ID3, FLAC's comments), else its file name ("01 - Artist - Title").
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const { app } = require('electron');

const AUDIO = new Set(['.mp3', '.m4a', '.aac', '.flac', '.wav', '.ogg', '.oga', '.opus', '.webm']);
const MAX_DEPTH = 4;
const MAX_SONGS = 3000;
const TAG_BYTES = 2 * 1024 * 1024;     // read of a tag at most; its pictures may be cut short, its words never are
const MAX_PICTURE = 4 * 1024 * 1024;
const COVER_NAMES = ['cover', 'folder', 'front', 'album', 'albumart'];

const natural = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const lower = (p) => path.resolve(p).toLowerCase();

// ---- tags ---------------------------------------------------------------------------------------------------------

function readHead(file, bytes) {
  const fd = fs.openSync(file, 'r');
  try {
    const buffer = Buffer.alloc(bytes);
    const read = fs.readSync(fd, buffer, 0, bytes, 0);
    return buffer.subarray(0, read);
  } finally { fs.closeSync(fd); }
}

const synchsafe = (b, at) => ((b[at] & 0x7f) << 21) | ((b[at + 1] & 0x7f) << 14) | ((b[at + 2] & 0x7f) << 7) | (b[at + 3] & 0x7f);

/** ID3 text: its first byte says how it's written. */
function id3Text(data) {
  const kind = data[0];
  const body = data.subarray(1);
  let text;
  if (kind === 1 || kind === 2) {
    let bytes = body;
    let big = kind === 2;
    if (bytes[0] === 0xfe && bytes[1] === 0xff) { big = true; bytes = bytes.subarray(2); } else if (bytes[0] === 0xff && bytes[1] === 0xfe) { big = false; bytes = bytes.subarray(2); }
    const even = Buffer.from(bytes.subarray(0, bytes.length - (bytes.length % 2)));
    if (big) even.swap16();
    text = even.toString('utf16le');
  } else text = body.toString(kind === 3 ? 'utf8' : 'latin1');
  return text.split('\0')[0].trim();
}

/** ID3's picture: [encoding][mime\0][type][description\0][data] (v2.2: a 3-letter format instead of the mime). */
function id3Picture(data, old) {
  const kind = data[0];
  let at = 1;
  let mime;
  if (old) { mime = `image/${data.subarray(1, 4).toString('latin1').toLowerCase().replace('jpg', 'jpeg')}`; at = 4; } else {
    const end = data.indexOf(0, at);
    if (end < 0) return null;
    mime = data.subarray(at, end).toString('latin1') || 'image/jpeg';
    at = end + 1;
  }
  at += 1;   // what the picture is (front cover, …)
  if (kind === 1 || kind === 2) { while (at + 1 < data.length && (data[at] || data[at + 1])) at += 2; at += 2; } else { while (at < data.length && data[at]) at += 1; at += 1; }
  const bytes = data.subarray(at);
  if (bytes.length < 64) return null;
  return { mime: mime.includes('/') ? mime : `image/${mime}`, bytes };
}

function readId3(head, wantPicture) {
  if (head.length < 10 || head.toString('latin1', 0, 3) !== 'ID3') return null;
  const version = head[3];
  const flags = head[5];
  const size = synchsafe(head, 6);
  const end = Math.min(head.length, 10 + size);
  let at = 10;
  if (flags & 0x40 && version >= 3) at += version === 4 ? synchsafe(head, at) : head.readUInt32BE(at) + 4;
  const old = version === 2;
  const names = old ? { TT2: 'title', TP1: 'artist', TAL: 'album', TRK: 'track' } : { TIT2: 'title', TPE1: 'artist', TALB: 'album', TRCK: 'track' };
  const tags = {};
  while (at + (old ? 6 : 10) <= end) {
    const id = head.toString('latin1', at, at + (old ? 3 : 4));
    if (!/^[A-Z0-9]{3,4}$/.test(id)) break;
    const length = old ? head.readUIntBE(at + 3, 3) : version === 4 ? synchsafe(head, at + 4) : head.readUInt32BE(at + 4);
    const start = at + (old ? 6 : 10);
    if (length <= 0 || start + length > head.length) { if (start + length > head.length && (id === 'APIC' || id === 'PIC')) { tags.hasPicture = true; break; } at = start + Math.max(length, 0); continue; }
    const data = head.subarray(start, start + length);
    if (names[id]) tags[names[id]] = id3Text(data);
    else if (id === 'APIC' || id === 'PIC') { tags.hasPicture = true; if (wantPicture && !tags.picture) tags.picture = id3Picture(data, old); }
    at = start + length;
  }
  return tags;
}

/** FLAC's comments ("TITLE=…") and picture, from its metadata blocks. */
function readFlac(head, wantPicture) {
  if (head.length < 8 || head.toString('latin1', 0, 4) !== 'fLaC') return null;
  const tags = {};
  let at = 4;
  for (let last = false; !last && at + 4 <= head.length;) {
    last = Boolean(head[at] & 0x80);
    const type = head[at] & 0x7f;
    const length = head.readUIntBE(at + 1, 3);
    const start = at + 4;
    if (type === 6) tags.hasPicture = true;
    if (start + length > head.length) break;
    const block = head.subarray(start, start + length);
    if (type === 4) {
      let p = 4 + block.readUInt32LE(0);
      const count = block.readUInt32LE(p);
      p += 4;
      for (let i = 0; i < count && p + 4 <= block.length; i++) {
        const n = block.readUInt32LE(p);
        const [key, ...rest] = block.toString('utf8', p + 4, p + 4 + n).split('=');
        const name = { TITLE: 'title', ARTIST: 'artist', ALBUM: 'album', TRACKNUMBER: 'track' }[key.toUpperCase()];
        if (name && !tags[name]) tags[name] = rest.join('=').trim();
        p += 4 + n;
      }
    }
    if (type === 6 && wantPicture && !tags.picture) {
      let p = 4;
      const mimeLength = block.readUInt32BE(p); p += 4;
      const mime = block.toString('latin1', p, p + mimeLength); p += mimeLength;
      const describe = block.readUInt32BE(p); p += 4 + describe + 16;
      const bytes = block.readUInt32BE(p); p += 4;
      tags.picture = { mime: mime || 'image/jpeg', bytes: block.subarray(p, p + bytes) };
    }
    at = start + length;
  }
  return tags;
}

/** "01 - Artist - Title.mp3", "01. Title.mp3", "Artist - Title.mp3". */
function fromName(file) {
  const name = path.basename(file, path.extname(file)).replace(/^\s*\d{1,3}\s*[-.)_ ]\s*/, '').trim();
  const parts = name.split(/\s+-\s+/);
  return parts.length >= 2 ? { artist: parts[0], title: parts.slice(1).join(' - ') } : { title: name || path.basename(file) };
}

function tagsOf(file, wantPicture = false) {
  try {
    const head = readHead(file, wantPicture ? TAG_BYTES + MAX_PICTURE : TAG_BYTES);
    return readId3(head, wantPicture) || readFlac(head, wantPicture) || {};
  } catch { return {}; }
}

/** A folder's cover picture: cover.jpg, folder.png and the like, or its only picture. */
function coverIn(dir) {
  try {
    const images = fs.readdirSync(dir).filter((n) => /\.(jpe?g|png|webp)$/i.test(n));
    return images.find((n) => COVER_NAMES.includes(path.basename(n, path.extname(n)).toLowerCase())) || (images.length === 1 ? images[0] : null);
  } catch { return null; }
}

// ---- the library -------------------------------------------------------------------------------------------------

class Folders extends EventEmitter {
  constructor() {
    super();
    this.file = path.join(app.getPath('userData'), 'folders.json');
    this.list = [];
    this.songCache = new Map();   // folder id → Promise of its songs
    this.load();
  }

  load() {
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.list = (Array.isArray(saved) ? saved : []).filter((f) => f && typeof f.path === 'string' && typeof f.id === 'string');
    } catch { this.list = []; }
  }

  save() {
    try { fs.writeFileSync(this.file, JSON.stringify(this.list, null, 1)); } catch (error) { console.warn('[folders] could not save:', error.message); }
  }

  all() { return this.list.filter((f) => fs.existsSync(f.path)); }

  get(id) { return this.list.find((f) => f.id === id) || null; }

  /** Folders dropped or chosen (a song stands for its folder); their ids, the ones known already included. */
  add(paths) {
    const ids = [];
    for (const given of paths || []) {
      if (typeof given !== 'string') continue;
      let folder = given;
      try {
        const stat = fs.statSync(given);
        if (!stat.isDirectory()) {
          if (!AUDIO.has(path.extname(given).toLowerCase())) continue;
          folder = path.dirname(given);
        }
      } catch { continue; }
      folder = path.resolve(folder);
      const id = crypto.createHash('sha1').update(lower(folder)).digest('hex').slice(0, 10);
      if (!this.get(id)) this.list.push({ id, path: folder, name: path.basename(folder) || folder, added: Date.now() });
      this.songCache.delete(id);
      if (!ids.includes(id)) ids.push(id);
    }
    if (ids.length) { this.save(); this.emit('change'); }
    return ids;
  }

  remove(id) {
    const before = this.list.length;
    this.list = this.list.filter((f) => f.id !== id);
    this.songCache.delete(id);
    if (this.list.length !== before) { this.save(); this.emit('change'); }
  }

  /** A folder's songs, in its own order (sub-folders as they sort), with their words; looked for once, or afresh. */
  songs(id, fresh = false) {
    const folder = this.get(id);
    if (!folder) return Promise.resolve([]);
    if (fresh || !this.songCache.has(id)) {
      const found = (async () => {
        const files = [];
        const walk = async (dir, depth) => {
          if (files.length >= MAX_SONGS || depth > MAX_DEPTH) return;
          let entries;
          try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return; }
          entries.sort((a, b) => natural.compare(a.name, b.name));
          for (const entry of entries) {
            if (entry.name.startsWith('.') || files.length >= MAX_SONGS) continue;
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) await walk(full, depth + 1);
            else if (AUDIO.has(path.extname(entry.name).toLowerCase())) files.push(full);
          }
        };
        await walk(folder.path, 0);
        const covers = new Map();   // folder → whether it has a cover picture
        return files.map((file) => {
          const tags = tagsOf(file);
          const named = fromName(file);
          const dir = path.dirname(file);
          if (!covers.has(dir)) covers.set(dir, Boolean(coverIn(dir)));
          return {
            path: file,
            title: tags.title || named.title,
            artist: tags.artist || named.artist || '',
            album: tags.album || path.basename(dir),
            hasArt: Boolean(tags.hasPicture) || covers.get(dir),
          };
        });
      })();
      this.songCache.set(id, found);
    }
    return this.songCache.get(id);
  }

  /** Whether `file` is a song in one of the folders: the only files the /song/ route hands out. */
  knows(file) {
    if (!file || !AUDIO.has(path.extname(file).toLowerCase())) return false;
    const full = lower(file);
    return this.list.some((f) => full.startsWith(lower(f.path) + path.sep));
  }

  /** The song's picture as a data URL: its own (tags), else a cover image in its folder. */
  artworkOf(file) {
    const picture = tagsOf(file, true).picture;
    if (picture?.bytes?.length) return `data:${picture.mime};base64,${picture.bytes.toString('base64')}`;
    const dir = path.dirname(file);
    try {
      const cover = coverIn(dir);
      if (!cover) return null;
      const full = path.join(dir, cover);
      if (fs.statSync(full).size > MAX_PICTURE) return null;
      const type = /\.png$/i.test(cover) ? 'image/png' : /\.webp$/i.test(cover) ? 'image/webp' : 'image/jpeg';
      return `data:${type};base64,${fs.readFileSync(full).toString('base64')}`;
    } catch { return null; }
  }
}

module.exports = { Folders, fromName, readId3, readFlac };
