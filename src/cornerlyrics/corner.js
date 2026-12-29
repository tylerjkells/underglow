// The words in a corner (main/cornerlyrics.js): the line sung now, word by word, and the one after it (follow.js), with
// the song and its buttons. The app fades the card from under the pointer, but for the buttons, which take clicks.
import { paletteFromPixels, hsbToRgb } from '../light/engine.js';
import { icons } from '../desktop/icons.js';
import { follow } from './follow.js';

const api = window.ibaila;
const $ = (selector) => document.querySelector(selector);
const CORNERS = ['bottomRight', 'bottomLeft', 'topLeft', 'topRight'];

let style = {};
let now = { track: null, clock: null };
let colorsFor = null;
let colors = null;

/** A line that wraps keeps the whole width it had room for, an empty strip beside its shorter rows: it is made as wide
 *  as its widest row. */
function hug(el) {
  el.style.width = '';
  const range = document.createRange();
  range.selectNodeContents(el);
  const rects = [...range.getClientRects()].filter((r) => r.width);
  if (!rects.length) return;
  const wide = Math.max(...rects.map((r) => r.right)) - Math.min(...rects.map((r) => r.left));
  if (wide < el.clientWidth - 1) el.style.width = `${Math.ceil(wide) + 1}px`;
}

const lyrics = follow({
  line: $('#line'),
  onFound: (has) => api.send('corner-words', has),
  onLine({ kind, found, next, isSynced }) {
    if (kind === 'intro' && style.showSong === false) $('#line').textContent = [found.title, found.artist].filter(Boolean).join(' · ');
    $('#next').textContent = next;
    $('#note').textContent = isSynced ? '' : 'Untimed lyrics: the place is a guess';
    hug($('#line'));
    if (kind === 'line') $('#line').animate([{ opacity: 0.25, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'ease-out' });
    sayCard();
  },
});

/** The song's cover, name, artist and album; a single's album, named as the song is, isn't said twice. */
function drawSong() {
  const { title = '', artist = '', album = '' } = now.track || {};
  const plain = (text) => text.toLowerCase().replace(/\s*-\s*(single|ep)$/, '').trim();
  $('#title').textContent = title;
  $('#by').textContent = [artist, plain(album) === plain(title) ? '' : album].filter(Boolean).join(' · ');
  if (now.artwork) $('#cover').src = now.artwork; else $('#cover').removeAttribute('src');
  $('#buttons [data-do="toggle"]').innerHTML = now.playing ? icons.pause : icons.play;
  requestAnimationFrame(sayCard);
}

/** Where the card and its buttons are in the window: the app fades the one from under the pointer and lets the other
 *  be clicked. */
function sayCard() {
  const boxOf = (el) => { const { x, y, width, height } = el.getBoundingClientRect(); return width ? { x, y, width, height } : null; };
  api.send('corner-card', boxOf($('#card')), boxOf($('#buttons')));
}

function applyStyle() {
  document.documentElement.style.setProperty('--s', (0.7 + 0.6 * (style.size ?? 0.5)).toFixed(3));
  const corner = CORNERS.includes(style.corner) ? style.corner : CORNERS[0];
  for (const c of CORNERS) document.body.classList.toggle(c, c === corner);
  document.body.classList.toggle('backdrop', style.backdrop !== false);
  document.body.classList.toggle('song', style.showSong !== false);
  document.body.classList.toggle('controls', style.controls !== false);
  tint();
  requestAnimationFrame(sayCard);
}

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

for (const [action, icon] of [['previous', icons.backward], ['toggle', icons.play], ['next', icons.forward]]) {
  const button = document.createElement('button');
  button.dataset.do = action;
  button.innerHTML = icon;   // our own drawing
  button.setAttribute('aria-label', { previous: 'Previous', toggle: 'Play or pause', next: 'Next' }[action]);
  button.addEventListener('click', () => api.send('desk-control', action));
  $('#buttons').append(button);
}

// ---- what the app says ----

function heard(next) {
  now = next;
  readColors(now.artwork);
  drawSong();
  lyrics.heard(now);
}
api.onNow(heard);
api.listen('corner-style', (next) => { style = next; applyStyle(); lyrics.redraw(); });
api.listen('corner-show', (on) => { document.body.classList.toggle('shown', on); lyrics.show(on); });
api.listen('corner-under', (on) => document.body.classList.toggle('under', on));
api.listen('corner-again', () => lyrics.again());
window.addEventListener('resize', () => { hug($('#line')); sayCard(); });
document.fonts.ready.then(() => { hug($('#line')); sayCard(); });

api.invoke('corner-hello').then((hello) => {
  if (!hello) return;
  style = hello.style;
  applyStyle();
  heard(hello.now);
});
