// The words in a corner (main/cornerlyrics.js): the line sung now, word by word, and the one after it. They keep the
// timing set by hand on the desktop player ("Lyrics Timing"), which its page keeps in the storage both share. Nothing
// runs between changes: each time, the next one is worked out and waited for.
import { paletteFromPixels, hsbToRgb } from '../light/engine.js';
import { sungAt } from './lines.js';

const api = window.ibaila;
const $ = (selector) => document.querySelector(selector);
const RETRIES = [3000, 8000, 20000];
const LONGEST_WAIT_MS = 5000;

let style = {};
let now = { track: null, clock: null };
let found = null;         // { songID, title, artist, lyrics: { isSynced, lines } }
let findingFor = null;
let tries = 0;
let timer = null;
let drawn = '';
let colorsFor = null;
let shown = false;

// ---- the words ----

async function find() {
  const id = now.track?.id;
  if (!id) { findingFor = null; found = null; tell(); return; }
  if (findingFor === id) return;
  findingFor = id;
  found = null;
  tell();
  const answer = await api.invoke('desk-lyrics').catch(() => null);
  if (findingFor !== id) return;
  if (!answer || answer.status === 'failed') {
    if (tries < RETRIES.length) setTimeout(() => { if (now.track?.id === id && findingFor === id) { findingFor = null; find(); } }, RETRIES[tries++]);
    return;
  }
  if (answer.songID !== id) { findingFor = null; find(); return; }   // the song changed on the way
  found = answer.lyrics?.lines?.length ? answer : null;
  tell();
  draw();
}

const tell = () => api.send('corner-words', Boolean(found));

function delay() {
  try {
    const key = `${String(found.title || '').toLowerCase().trim()}|${String(found.artist || '').toLowerCase().trim()}`;
    return (Number(localStorage.getItem('lyricsTimingAll')) || 0) + (JSON.parse(localStorage.getItem('lyricsTiming') || '{}')[key] || 0);
  } catch { return 0; }
}

/** Where the song is, in its words' own seconds. */
function place() {
  const { clock } = now;
  if (!clock) return 0;
  return clock.seconds + (clock.running ? Date.now() / 1000 - clock.at : 0) - delay();
}

// ---- drawing ----

function words(line) {
  const parts = [...(line.words || [])];
  const spans = parts.map((w) => span(w.text));
  if (line.adlibs?.length) spans.push(span(line.adlibs.map((w) => w.text).join(' '), 'adlib'));
  return spans.flatMap((s, i) => (i ? [document.createTextNode(' '), s] : [s]));
}
function span(text, className) {
  const s = document.createElement('span');
  s.textContent = text;
  if (className) s.className = className;
  return s;
}
const textOf = (line) => (line ? line.text || (line.adlibs || []).map((w) => w.text).join(' ') : '');

function draw() {
  clearTimeout(timer);
  if (!found || !shown) return;
  const { lines, isSynced } = found.lyrics;
  const t = place();
  const at = sungAt(lines, t);
  const key = `${found.songID}|${at.index}|${at.kind}`;
  const lineEl = $('#line');
  if (key !== drawn) {
    drawn = key;
    const isLine = at.kind === 'line';
    lineEl.classList.toggle('quiet', !isLine);
    if (isLine) lineEl.replaceChildren(...words(lines[at.index]));
    else lineEl.textContent = at.kind === 'intro' && style.showSong === false ? [found.title, found.artist].filter(Boolean).join(' · ') : '♪';
    $('#next').textContent = textOf(lines[at.index + 1]);
    $('#note').textContent = isSynced ? '' : 'Untimed lyrics: the place is a guess';
    if (isLine) lineEl.animate([{ opacity: 0.25, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'ease-out' });
    sayCard();
  }
  // Words with a guessed time aren't followed one by one: the whole line is lit.
  [...lineEl.querySelectorAll('span')].forEach((s, i, all) => s.classList.toggle('sung', !isSynced || i < at.sung || (s.className.includes('adlib') && at.sung >= all.length - 1)));
  if (now.clock?.running && at.changesAt < Infinity) timer = setTimeout(draw, Math.min(Math.max((at.changesAt - t) * 1000, 15), LONGEST_WAIT_MS));
}

/** The song's cover, name, artist and album; a single's album, named as the song is, isn't said twice. */
function drawSong() {
  const { title = '', artist = '', album = '' } = now.track || {};
  const plain = (text) => text.toLowerCase().replace(/\s*-\s*(single|ep)$/, '').trim();
  $('#title').textContent = title;
  $('#by').textContent = [artist, plain(album) === plain(title) ? '' : album].filter(Boolean).join(' · ');
  if (now.artwork) $('#cover').src = now.artwork; else $('#cover').removeAttribute('src');
  requestAnimationFrame(sayCard);
}

/** Where the card is in the window: the app fades it from under the pointer. */
function sayCard() {
  const { x, y, width, height } = $('#card').getBoundingClientRect();
  api.send('corner-card', { x, y, width, height });
}

function applyStyle() {
  document.documentElement.style.setProperty('--s', (0.7 + 0.6 * (style.size ?? 0.5)).toFixed(3));
  for (const corner of ['bottomRight', 'bottomLeft', 'topLeft', 'topRight']) document.body.classList.toggle(corner, corner === style.corner);
  document.body.classList.toggle('backdrop', style.backdrop !== false);
  document.body.classList.toggle('song', style.showSong !== false);
  tint();
  requestAnimationFrame(sayCard);
}

let colors = null;
function tint() {
  let rgb = [255, 255, 255];
  if (style.useArtworkColor !== false && colors) {
    const c = colors.primary;
    rgb = hsbToRgb({ hue: c.hue, saturation: Math.min(c.saturation, 0.5), brightness: 1 }).map((v) => Math.round(v * 255));
  }
  document.documentElement.style.setProperty('--tint', rgb.join(', '));
}
function readColors(url) {
  if (url === colorsFor) return;
  colorsFor = url;
  if (!url) { colors = null; tint(); return; }
  const image = new Image();
  image.onload = () => {
    if (colorsFor !== url) return;
    const canvas = document.createElement('canvas');
    canvas.width = 32; canvas.height = 32;
    const g = canvas.getContext('2d', { willReadFrequently: true });
    g.drawImage(image, 0, 0, 32, 32);
    colors = paletteFromPixels(g.getImageData(0, 0, 32, 32).data);
    tint();
  };
  image.src = url;
}

// ---- what the app says ----

function heard(next) {
  if (next.track?.id !== now.track?.id) tries = 0;
  now = next;
  readColors(now.artwork);
  drawSong();
  find();
  draw();
}
api.onNow(heard);
api.listen('corner-style', (next) => { style = next; applyStyle(); drawn = ''; draw(); });
api.listen('corner-show', (on) => { shown = on; document.body.classList.toggle('shown', on); drawn = ''; draw(); });
api.listen('corner-under', (on) => document.body.classList.toggle('under', on));
api.listen('corner-again', () => { findingFor = null; tries = 0; find(); });
window.addEventListener('storage', (event) => { if (event.key?.startsWith('lyricsTiming')) draw(); });
window.addEventListener('resize', sayCard);

api.invoke('corner-hello').then((hello) => {
  if (!hello) return;
  style = hello.style;
  applyStyle();
  heard(hello.now);
});
