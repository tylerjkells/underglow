// The visualizer strip's page (Underglow's own). The meter says only how loud the music is and how hard the bass hits
// ({ decibels, punch }, about 60 times a second), so the strip shows the last few seconds of those: the newest in the
// middle, older ones spreading out to both sides. Drawn at most 30 times a second, and only while there is something
// to draw and the strip can be seen.
import { mount, api, $, el } from './kit.js';

const FPS = 30;
const KEEP = 72;              // readings kept: under two and a half seconds, each side
const RANGE_DB = 34;          // how far under the loudest of late the quietest shown is

const canvas = $('#strip');
const g = canvas.getContext('2d');
const history = new Array(KEEP).fill(0);
let look = 'ribbon';
let showSong = true;
let playing = false;
let latest = { decibels: -120, punch: 0 };
let loudest = -20;            // follows the music's level, so quiet songs fill the strip too
let level = 0;
let kick = 0;
let running = false;
let lastFrame = 0;
let tint = [255, 255, 255];
let tint2 = [235, 235, 240];

function readTint() {
  const read = (name, fallback) => {
    const parts = getComputedStyle(document.documentElement).getPropertyValue(name).split(',').map((v) => Number(v.trim()));
    return parts.length === 3 && parts.every(Number.isFinite) ? parts : fallback;
  };
  tint = read('--tint', tint);
  tint2 = read('--tint-2', tint2);
}

/** One step: the newest reading into the history, the loudness made 0…1 against the music's own level. */
function step() {
  const db = playing ? latest.decibels : -120;
  if (db > loudest) loudest += (db - loudest) * 0.3;
  else loudest += (Math.max(db, -45) - loudest) * 0.004;
  loudest = Math.min(Math.max(loudest, -45), 0);
  const target = Math.min(Math.max((db - (loudest - RANGE_DB)) / RANGE_DB, 0), 1) ** 1.6;
  level += (target - level) * (target > level ? 0.55 : 0.18);
  const hit = Math.min(Math.max(((latest.punch || 0) - 1.1) / 0.8, 0), 1);
  kick = playing ? Math.max(kick * 0.82, hit) : kick * 0.82;
  history.shift();
  history.push(Math.min(1, level * (0.82 + 0.3 * kick)));
}

function size() {
  const ratio = devicePixelRatio || 1;
  const w = Math.round(canvas.clientWidth * ratio), h = Math.round(canvas.clientHeight * ratio);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  return [w, h, ratio];
}

const rgba = (c, a) => `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${a})`;

/** Across the strip, middle bright, ends fading out. */
function across(w, alpha) {
  const fill = g.createLinearGradient(0, 0, w, 0);
  fill.addColorStop(0, rgba(tint2, 0));
  fill.addColorStop(0.22, rgba(tint2, alpha * 0.7));
  fill.addColorStop(0.5, rgba(tint, alpha));
  fill.addColorStop(0.78, rgba(tint2, alpha * 0.7));
  fill.addColorStop(1, rgba(tint2, 0));
  return fill;
}

/** The history from the middle out: the value at a distance 0…1 from the middle. */
function at(d) {
  const i = (KEEP - 1) * (1 - d);
  const a = Math.floor(i), b = Math.min(KEEP - 1, a + 1);
  return history[a] + (history[b] - history[a]) * (i - a);
}

function drawRibbon(w, h, ratio) {
  const cy = h / 2;
  const half = w / 2;
  const reach = h / 2 - 3 * ratio;
  const n = 64;
  const top = [];
  for (let k = -n; k <= n; k++) {
    const d = Math.abs(k) / n;
    const fade = 1 - d * d * 0.55;
    top.push([half + (k / n) * half, cy - Math.max(0.8 * ratio, at(d) * reach * fade)]);
  }
  g.beginPath();
  g.moveTo(top[0][0], cy);
  for (const [x, y] of top) g.lineTo(x, y);
  for (let i = top.length - 1; i >= 0; i--) g.lineTo(top[i][0], 2 * cy - top[i][1]);
  g.closePath();
  g.fillStyle = across(w, 0.5);
  g.fill();
  g.beginPath();
  top.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.lineWidth = 1.5 * ratio;
  g.strokeStyle = across(w, 0.95);
  g.stroke();
  g.beginPath();
  top.forEach(([x, y], i) => (i ? g.lineTo(x, 2 * cy - y) : g.moveTo(x, 2 * cy - y)));
  g.stroke();
}

function drawBars(w, h, ratio) {
  const count = 41;
  const gap = w / count;
  const width = Math.max(2 * ratio, gap * 0.42);
  const reach = h / 2 - 2 * ratio;
  g.fillStyle = across(w, 0.95);
  for (let k = 0; k < count; k++) {
    const offset = (k - (count - 1) / 2) / ((count - 1) / 2);
    const d = Math.abs(offset);
    const half = Math.max(width / 2, at(d) * reach * (1 - d * d * 0.5));
    const x = w / 2 + offset * (w / 2 - gap / 2) - width / 2;
    g.beginPath();
    g.roundRect(x, h / 2 - half, width, half * 2, width / 2);
    g.fill();
  }
}

function drawLine(w, h, ratio) {
  const cy = h / 2;
  const reach = h / 2 - 3 * ratio;
  const n = 96;
  g.beginPath();
  for (let k = -n; k <= n; k++) {
    const d = Math.abs(k) / n;
    // A soft wave whose height is the history: it seems to ripple out from the middle.
    const wave = Math.sin(d * 26 - performance.now() / 160) * at(d) * reach * (1 - d * d * 0.6);
    const x = w / 2 + (k / n) * (w / 2);
    if (k === -n) g.moveTo(x, cy + wave); else g.lineTo(x, cy + wave);
  }
  g.lineWidth = 1.8 * ratio;
  g.strokeStyle = across(w, 0.95);
  g.stroke();
}

function draw() {
  const [w, h, ratio] = size();
  g.clearRect(0, 0, w, h);
  g.shadowColor = 'rgba(0, 0, 0, 0.3)';
  g.shadowBlur = 4 * ratio;
  g.shadowOffsetY = 1 * ratio;
  if (look === 'bars') drawBars(w, h, ratio);
  else if (look === 'line') drawLine(w, h, ratio);
  else drawRibbon(w, h, ratio);
}

function frame(time) {
  if (!running) return;
  if (time - lastFrame >= 1000 / FPS - 2) {
    lastFrame = time;
    step();
    draw();
    // At rest, with nothing left moving, the strip stops until the music plays again.
    if (!playing && history.every((v) => v < 0.002)) { running = false; draw(); return; }
  }
  requestAnimationFrame(frame);
}

function wake() {
  if (running || document.hidden) return;
  if (!playing && history.every((v) => v < 0.002)) { draw(); return; }
  running = true;
  lastFrame = 0;
  requestAnimationFrame(frame);
}

function showNow(now) {
  playing = Boolean(now.playing);
  const song = $('#song');
  const title = now.track?.title || '';
  song.replaceChildren();
  if (title) {
    song.append(document.createTextNode(title));
    if (now.track.artist) song.append(el('em', '', `  ·  ${now.track.artist}`));
  }
  song.classList.toggle('quiet', !showSong || !title || !playing);
  song.classList.toggle('hidden', !showSong);
  setTimeout(readTint, 1300);
  wake();
}

let now = { playing: false };
mount('visualizer', {
  onStyle: (style) => { look = style.look || 'ribbon'; showSong = style.showSong !== false; readTint(); showNow(now); draw(); },
  onNow: (next) => { now = next; showNow(next); },
  onShow: (shown) => { if (shown) wake(); else running = false; },
});
api.onMeter((value) => { latest = value || latest; if (playing) wake(); });
