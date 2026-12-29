// The headlines widget (Underglow's own; main/news.js reads the feeds). A page of headlines at a time, turning on by
// itself every few seconds and held still while the pointer is on it; the dots, or the mouse wheel, turn it by hand.
// A headline opens in the browser; a long one glides along under the pointer. Feeds' words are only ever text here.
import { paletteFromPixels, hsbToRgb } from '../light/engine.js';
import { lang } from '../shared/i18n.js';

const api = window.ibaila;
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

const FRESH_MS = 45 * 60 * 1000;
const FLIP_OUT_MS = 240;
const FLIP_IN_MS = 420;
const FLIP_STEP_MS = 45;

let style = null;
let now = { playing: false, artwork: null };
let headlines = [];
let empty = '';
let page = 0;
let colors = null;
let colorsFor = null;
let hovering = false;
let pending = null;       // headlines that came while the pointer was on the widget: shown as it leaves
let minute = 0;

const rowsPer = () => Math.max(1, Number(style?.rows) || 3);
const pageCount = () => Math.max(1, Math.min(Number(style?.pages) || 5, Math.ceil(headlines.length / rowsPer())));
const pageMs = () => Math.max(3, Number(style?.seconds) || 10) * 1000;

// ---- the time and date ----

function drawWhen() {
  const date = new Date();
  const twelve = new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12;
  const h = date.getHours();
  const m = String(date.getMinutes()).padStart(2, '0');
  $('#hm').textContent = twelve ? `${h % 12 || 12}:${m}` : `${String(h).padStart(2, '0')}:${m}`;
  $('#ampm').textContent = twelve ? (h < 12 ? 'AM' : 'PM') : '';
  $('#date').textContent = date.toLocaleDateString(lang === 'en' ? 'en-US' : lang, { weekday: 'long', month: 'long', day: 'numeric' });
}

/** "now", "12m", "3h", "2d". */
function ageOf(at) {
  const minutes = Math.max(0, Math.round((Date.now() - at) / 60000));
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours}h` : `${Math.round(hours / 24)}d`;
}

function ages() {
  for (const row of $$('.row.story')) {
    const at = Number(row.dataset.at);
    row.querySelector('.meta em').textContent = ageOf(at);
    row.classList.toggle('fresh', Date.now() - at < FRESH_MS);
  }
}

// Once a minute, and not at all out of sight.
function everyMinute() {
  clearTimeout(minute);
  if (document.hidden) return;
  drawWhen();
  ages();
  minute = setTimeout(everyMinute, 60000 - (Date.now() % 60000) + 50);
}

// ---- the headlines ----

function rowFor(item) {
  const row = document.createElement('li');
  const title = document.createElement('span');
  title.className = 'title';
  row.append(title);
  if (!item) { row.className = 'row blank'; title.textContent = ' '; return row; }
  row.className = 'row story';
  row.dataset.id = item.id;
  row.dataset.at = String(item.at);
  const words = document.createElement('span');
  words.className = 'words';
  words.textContent = item.title;
  title.append(words);
  const meta = document.createElement('span');
  meta.className = 'meta';
  if (item.topic) {
    const tag = document.createElement('i');
    tag.className = 'topic';
    tag.textContent = item.topic;
    meta.append(tag);
  }
  const by = document.createElement('b');
  by.textContent = item.short || '';
  const age = document.createElement('em');
  age.textContent = ageOf(item.at);
  meta.append(by, age);
  row.append(meta);
  row.classList.toggle('fresh', Date.now() - item.at < FRESH_MS);
  row.title = [item.title, item.summary].filter(Boolean).join('\n\n');
  return row;
}

/** A page's rows: always as many as a page holds, so the widget keeps its height. */
function pageRows(index) {
  const n = rowsPer();
  if (!headlines.length) {
    const note = rowFor(null);
    note.className = 'row empty';
    note.firstChild.textContent = empty || 'No headlines right now';
    return [note, ...Array.from({ length: n - 1 }, () => rowFor(null))];
  }
  const slice = headlines.slice(index * n, index * n + n);
  return Array.from({ length: n }, (_, i) => rowFor(slice[i]));
}

/** The page turns like a drum: the rows tip away one after another, the next ones roll up into place. */
let flipping = 0;
function showPage(index, animate = true) {
  const count = pageCount();
  page = ((index % count) + count) % count;
  const list = $('#rows');
  const next = pageRows(page);
  drawDots();
  unglide();
  clearTimeout(flipping);
  if (!animate || !list.children.length || document.hidden) { list.replaceChildren(...next); return; }
  const old = [...list.children];
  old.forEach((row, i) => row.animate(
    [{ transform: 'none', opacity: 1 }, { transform: 'translateY(-35%) rotateX(75deg)', opacity: 0 }],
    { duration: FLIP_OUT_MS, delay: i * FLIP_STEP_MS, easing: 'cubic-bezier(0.5, 0, 0.9, 0.5)', fill: 'forwards' },
  ));
  flipping = setTimeout(() => {
    list.replaceChildren(...next);
    next.forEach((row, i) => row.animate(
      [{ transform: 'translateY(35%) rotateX(-75deg)', opacity: 0 }, { transform: 'none', opacity: 1 }],
      { duration: FLIP_IN_MS, delay: i * FLIP_STEP_MS, easing: 'cubic-bezier(0.2, 0.9, 0.25, 1)', fill: 'backwards' },
    ));
  }, FLIP_OUT_MS + (old.length - 1) * FLIP_STEP_MS);
}

/** New headlines from the app: the page shown changes only if its own headlines did. */
function take(next) {
  headlines = next.headlines || [];
  empty = next.empty || '';
  const list = $('#rows');
  const first = !list.children.length;
  if (page >= pageCount()) page = 0;
  const shown = $$('#rows .row.story').map((row) => row.dataset.id).join();
  const coming = headlines.slice(page * rowsPer(), (page + 1) * rowsPer()).map((h) => h.id).join();
  if (first || shown !== coming || !headlines.length) showPage(page, !first);
  else drawDots();
  if (!turn.timer) schedule(pageMs());
  measure();
}

// ---- the dots, and turning the pages ----

function drawDots() {
  const dots = $('#dots');
  const count = headlines.length ? pageCount() : 0;
  dots.classList.toggle('hidden', count < 2);
  if (dots.children.length !== count) {
    dots.replaceChildren(...Array.from({ length: count }, (_, i) => {
      const dot = document.createElement('span');
      dot.className = 'dot';
      dot.dataset.page = String(i);
      dot.append(document.createElement('i'));
      return dot;
    }));
  }
  [...dots.children].forEach((dot, i) => {
    dot.classList.toggle('on', i === page);
    if (i !== page) dot.style.removeProperty('--done');
  });
  progress();
}

const turn = { timer: 0, ends: 0, left: 0 };
const turning = () => !hovering && !document.hidden && pageCount() > 1;

/** The next page in `ms`; while held (the pointer on it, out of sight), the time left is kept for later. */
function schedule(ms) {
  clearTimeout(turn.timer);
  turn.timer = 0;
  turn.left = ms;
  progress();
  if (!turning()) return;
  turn.ends = Date.now() + ms;
  turn.timer = setTimeout(() => { turn.timer = 0; showPage(page + 1); schedule(pageMs()); }, ms);
}

function hold() {
  if (!turn.timer) return;
  clearTimeout(turn.timer);
  turn.timer = 0;
  turn.left = Math.max(0, turn.ends - Date.now());
}

// The bar in the page's dot fills in steps, once a second: a smooth fill would repaint the widget all the time.
function progress() {
  const dot = $('#dots .dot.on');
  if (!dot) return;
  const left = turn.timer ? turn.ends - Date.now() : turn.left;
  const done = Math.min(1, Math.max(0, 1 - left / pageMs()));
  dot.style.setProperty('--done', done.toFixed(2));
}
setInterval(() => { if (turn.timer && !document.hidden) progress(); }, 1000);

function turnTo(index) {
  if (pageCount() < 2) return;
  showPage(index);
  schedule(pageMs());
}

// ---- its look ----

function applyStyle() {
  const scale = (0.6 + 0.8 * (style.size ?? 0.5)) * (style.fit || 1);
  document.documentElement.style.setProperty('--s', scale.toFixed(3));
  $('#time').classList.toggle('hidden', style.showClock === false);
  $('#date').classList.toggle('hidden', style.showDate === false);
  $('#when').classList.toggle('hidden', style.showClock === false && style.showDate === false);
  tint();
}

/** The dots' bar, the topics and the "just in" marks take the playing song's color, kept light enough to read. */
function tint() {
  let rgb = [255, 255, 255];
  if (style?.useArtworkColor !== false && now.playing && colors) {
    const { hue, saturation, brightness } = colors.primary;
    rgb = hsbToRgb({ hue, saturation: Math.min(saturation, 0.65), brightness: Math.max(brightness, 0.9) }).map((v) => Math.round(v * 255));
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

/** The window takes the widget's size, with room for its shadow. */
function measure() {
  requestAnimationFrame(() => {
    const box = $('#news').getBoundingClientRect();
    api.send('news-size', { width: Math.ceil(box.width + 48), height: Math.ceil(box.height + 38) });
  });
}

// ---- the pointer ----

let gliding = null;
function unglide() {
  if (!gliding) return;
  gliding.classList.remove('gliding');
  gliding = null;
}

document.addEventListener('pointerover', (event) => {
  if (!hovering) { hovering = true; hold(); }
  const row = event.target.closest?.('.row.story');
  if (row === gliding || press?.dragging) return;
  unglide();
  if (!row) return;
  const title = row.querySelector('.title');
  const over = title.scrollWidth - title.clientWidth;
  if (over <= 4) return;
  const words = row.querySelector('.words');
  words.style.setProperty('--shift', `${-(over + 18)}px`);
  words.style.setProperty('--glide', `${Math.max(2.5, (over + 18) / 50).toFixed(2)}s`);
  row.classList.add('gliding');
  gliding = row;
});

document.documentElement.addEventListener('mouseleave', () => {
  hovering = false;
  unglide();
  if (pending) { const next = pending; pending = null; take(next); }
  schedule(turn.left || pageMs());
});

// Pressing a headline opens it; pressing a dot turns to its page; dragging from anywhere moves the widget.
let press = null;
document.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  press = { x: event.screenX, y: event.screenY, grab: { x: event.clientX, y: event.clientY }, dragging: false, target: event.target };
  document.body.setPointerCapture(event.pointerId);
});
document.addEventListener('pointermove', (event) => {
  if (!press || press.dragging || Math.hypot(event.screenX - press.x, event.screenY - press.y) <= 4) return;
  press.dragging = true;
  unglide();
  api.send('news-drag', 'start', press.grab);
});
document.addEventListener('pointerup', () => {
  const done = press;
  press = null;
  if (!done) return;
  if (done.dragging) { api.send('news-drag', 'end'); return; }
  const dot = done.target.closest?.('.dot');
  if (dot) { turnTo(Number(dot.dataset.page)); return; }
  const row = done.target.closest?.('.row.story');
  if (row) {
    row.animate([{ opacity: 1 }, { opacity: 0.45 }, { opacity: 1 }], { duration: 320 });
    api.send('news-open', row.dataset.id);
  }
});
const endDrag = () => { if (press?.dragging) api.send('news-drag', 'end'); press = null; };
document.addEventListener('pointercancel', endDrag);
window.addEventListener('blur', endDrag);

let wheelAt = 0;
document.addEventListener('wheel', (event) => {
  if (Math.abs(event.deltaY) < 4 || Date.now() - wheelAt < 450) return;
  wheelAt = Date.now();
  turnTo(page + (event.deltaY > 0 ? 1 : -1));
}, { passive: true });

document.addEventListener('contextmenu', (event) => { event.preventDefault(); api.send('news-menu'); });

document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hold(); return; }
  everyMinute();
  schedule(turn.left || pageMs());
});

// ---- from the app ----

api.listen('news-headlines', (next) => { if (hovering) pending = next; else take(next); });
api.listen('news-style', (next) => {
  const reflow = !style || next.rows !== style.rows || next.pages !== style.pages;
  style = next;
  applyStyle();
  if (reflow) showPage(Math.min(page, pageCount() - 1), false); else drawDots();
  measure();
});
api.onNow((next) => {
  const changed = next.playing !== now.playing;
  now = next;
  readColors(next.artwork);
  if (changed) tint();
});
api.invoke('news-hello').then((hello) => {
  if (!hello) return;
  style = hello.style;
  now = hello.now || now;
  applyStyle();
  readColors(now.artwork);
  drawWhen();
  document.fonts.ready.then(() => { take(hello); everyMinute(); });
});
