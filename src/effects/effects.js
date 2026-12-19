// The sound effects' panel (EffectsPanel.swift): seven effects as tiles, two to a row; the reverb's room and how much of
// it is heard; the pitch; a ten-band equalizer with its presets. Every change is heard at once (main effects.js).
import { t as tr } from '../shared/i18n.js';

const api = window.ibaila;
const $ = (s) => document.querySelector(s);

const svg = (body, { fill = 'currentColor', stroke = 'none', width = 0 } = {}) =>
  `<svg viewBox="0 0 24 24" fill="${fill}" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const line = (body, width = 2) => svg(body, { fill: 'none', stroke: 'currentColor', width });

// After the SF Symbols the Mac's tiles show.
const SIGNS = {
  sparkles: svg('<path d="M10 2.5l1.9 5.6 5.6 1.9-5.6 1.9L10 17.5l-1.9-5.6L2.5 10l5.6-1.9z"/><path d="M18.2 13.6l.9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9z"/>'),
  tortoise: svg('<path d="M2.8 15.6C3.3 10.9 6.8 7.4 11 7.4s7.7 3.5 8.2 8.2z"/><circle cx="20.6" cy="13.4" r="2"/><rect x="4.6" y="15" width="3.2" height="4" rx="1.3"/><rect x="13.6" y="15" width="3.2" height="4" rx="1.3"/>'),
  headphones: svg('<path d="M4.5 14.5v-2.2a7.5 7.5 0 0 1 15 0v2.2" fill="none" stroke="currentColor" stroke-width="2"/><rect x="2.8" y="13" width="5.2" height="8" rx="2"/><rect x="16" y="13" width="5.2" height="8" rx="2"/>'),
  speaker: svg('<path d="M2.5 9.2h3.2L10.3 5c.6-.5 1.5-.1 1.5.7v12.6c0 .8-.9 1.2-1.5.7l-4.6-4.2H2.5c-.6 0-1-.4-1-1V10.2c0-.6.4-1 1-1z"/><path d="M14.6 9.3a4 4 0 0 1 0 5.4M17.2 6.8a7.6 7.6 0 0 1 0 10.4M19.8 4.3a11.2 11.2 0 0 1 0 15.4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>'),
  door: svg('<path fill-rule="evenodd" d="M7 2.8h10a1.6 1.6 0 0 1 1.6 1.6v15.8H5.4V4.4A1.6 1.6 0 0 1 7 2.8zm2.6 10.6a1.25 1.25 0 1 0 0-2.5 1.25 1.25 0 0 0 0 2.5z"/><path d="M3 21h18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>'),
  waves: line('<path d="M7.5 9.3a4 4 0 0 1 0 5.4M11.2 6.3a8.2 8.2 0 0 1 0 11.4M14.9 3.4a12.4 12.4 0 0 1 0 17.2"/><circle cx="4" cy="12" r="1.2" fill="currentColor" stroke="none"/>', 2),
  arrows: line('<path d="M3.5 12h17M7.5 8l-4 4 4 4M16.5 8l4 4-4 4"/>', 2),
};
const DROP = '<path d="M12 3.5s-6 6.6-6 10.9a6 6 0 0 0 12 0C18 10.1 12 3.5 12 3.5z"/>';
$('.drop').innerHTML = line(DROP, 1.8);
$('.drop.full').innerHTML = svg(DROP);
$('#pitch-undo').innerHTML = line('<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 3.8v4h4"/>', 2.2);

const TILES = [
  { key: 'nightcore', name: tr('Nightcore'), note: tr('Higher and brighter'), sign: 'sparkles' },
  { key: 'slowed', name: tr('Slowed + Reverb'), note: tr('Lower, in a big room'), sign: 'tortoise' },
  { key: 'eightD', name: tr('8D Audio'), note: tr('Circles your head'), sign: 'headphones' },
  { key: 'bassBoost', name: tr('Bass Boost'), note: tr('Deeper low end'), sign: 'speaker' },
  { key: 'nextRoom', name: tr('Next Room'), note: tr('A party behind the wall'), sign: 'door' },
  { key: 'echo', name: tr('Echo'), note: tr('Every sound comes back'), sign: 'waves' },
  { key: 'wide', name: tr('Wide Stereo'), note: tr('Spreads it out'), sign: 'arrows' },
];

// The equalizer's presets, a gain for each band (SoundEffectsStyle.presets).
const PRESETS = [
  ['Flat', [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], tr('Flat')],
  ['Bass', [6, 5, 4, 2, 0, 0, 0, 0, 0, 0], tr('Bass')],
  ['Hip-Hop', [5, 4, 2, 1, -1, -1, 1, 1, 2, 3], tr('Hip-Hop')],
  ['Vocal', [-2, -2, -1, 1, 3, 4, 4, 2, 0, -1], tr('Vocal')],
  ['Treble', [0, 0, 0, 0, 0, 1, 2, 4, 5, 6], tr('Treble')],
  ['Pop', [-1, 1, 3, 4, 3, 0, -1, -1, 1, 2], tr('Pop')],
  ['Rock', [4, 3, 2, 0, -1, -1, 1, 3, 4, 4], tr('Rock')],
  ['Electronic', [5, 4, 1, 0, -2, 1, 0, 2, 4, 5], tr('Electronic')],
  ['Acoustic', [3, 3, 2, 1, 1, 1, 2, 2, 2, 1], tr('Acoustic')],
  ['Late Night', [3, 2, 1, 0, -1, -1, -2, -3, -4, -5], tr('Late Night')],
];
const HZ = ['32', '64', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'];

let model = null;
const style = () => model.style;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** A change, shown at once and heard a moment later (a dragged slider sends ~60 a second: one in 60 ms). */
let pending = {}, sending = null;
function change(patch) {
  model.style = { ...model.style, ...patch };
  Object.assign(pending, patch);
  draw();
  if (sending) return;
  sending = setTimeout(() => { api.send('effects-change', pending); pending = {}; sending = null; }, 60);
}

// ---- the tiles ----

$('#tiles').innerHTML = TILES.map((t) => `<button class="tile" data-key="${t.key}"><span class="sign">${SIGNS[t.sign]}</span>
  <span class="name">${t.name}</span><span class="note">${t.note}</span></button>`).join('');
$('#tiles').addEventListener('click', (event) => {
  const key = event.target.closest('.tile')?.dataset.key;
  if (!key) return;
  const patch = { [key]: !style()[key] };
  // Nightcore and Slowed pull the pitch opposite ways: one at a time.
  if (key === 'nightcore' && patch.nightcore) patch.slowed = false;
  if (key === 'slowed' && patch.slowed) patch.nightcore = false;
  change(patch);
});

// ---- the switches, the room, the sliders ----

document.querySelectorAll('.switch').forEach((sw) => sw.addEventListener('click', () => change({ [sw.dataset.key]: !style()[sw.dataset.key] })));
document.querySelectorAll('[data-room]').forEach((b) => b.addEventListener('click', () => change({ room: b.dataset.room })));
$('#amount').addEventListener('input', (event) => change({ reverbAmount: Number(event.target.value) }));
$('#pitch-slider').addEventListener('input', (event) => change({ pitch: Number(event.target.value) }));
$('#pitch-undo').addEventListener('click', () => change({ pitch: 0 }));
$('#reset').addEventListener('click', () => { if (!model) return; model.style = { ...model.defaults }; draw(); api.send('effects-reset'); });

// ---- the equalizer's presets ----

const menu = $('#presets');
menu.innerHTML = PRESETS.map(([name, , shown]) => `<button data-preset="${name}"><i></i>${shown}</button>`).join('');
$('#preset').addEventListener('click', (event) => { event.stopPropagation(); menu.hidden = !menu.hidden; });
menu.addEventListener('click', (event) => {
  const name = event.target.closest('[data-preset]')?.dataset.preset;
  if (!name) return;
  menu.hidden = true;
  change({ gains: [...PRESETS.find(([n]) => n === name)[1]], preset: name });
});
window.addEventListener('pointerdown', (event) => { if (!menu.hidden && !event.target.closest('.preset')) menu.hidden = true; });

// ---- the bands ----

const RANGE = 12;
$('#bands').innerHTML = HZ.map((hz, i) => `<div class="band" data-band="${i}"><div class="track"><div class="rail"></div><div class="zero"></div>
  <div class="fill"></div><div class="knob"></div></div><div class="hz">${hz}</div></div>`).join('');

function setBand(band, value) {
  const gains = [...style().gains];
  if (gains[band] === value) return;
  gains[band] = value;
  const preset = PRESETS.find(([, g]) => same(g, gains))?.[0] || 'Custom';
  change({ gains, preset });
}

document.querySelectorAll('.band').forEach((el) => {
  const band = Number(el.dataset.band), track = el.querySelector('.track');
  const at = (event) => {
    const r = track.getBoundingClientRect();
    const fraction = 1 - Math.min(Math.max((event.clientY - r.top) / r.height, 0), 1);
    return Math.round(-RANGE + fraction * 2 * RANGE);
  };
  track.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    track.setPointerCapture(event.pointerId);
    el.classList.add('dragged');
    setBand(band, at(event));
  });
  track.addEventListener('pointermove', (event) => { if (track.hasPointerCapture(event.pointerId)) setBand(band, at(event)); });
  const done = () => el.classList.remove('dragged');
  track.addEventListener('pointerup', done);
  track.addEventListener('pointercancel', done);
  track.addEventListener('dblclick', () => setBand(band, 0));
});

// ---- drawn from the model ----

function draw() {
  if (!model) return;
  const s = style();
  document.querySelectorAll('.tile').forEach((t) => t.classList.toggle('on', Boolean(s[t.dataset.key])));
  document.querySelectorAll('.switch').forEach((sw) => sw.classList.toggle('on', Boolean(s[sw.dataset.key])));
  $('#reverb').classList.toggle('off', !s.reverb);
  $('#equalizer').classList.toggle('off', !s.equalizer);
  document.querySelectorAll('[data-room]').forEach((b) => b.classList.toggle('on', b.dataset.room === s.room));
  const amount = $('#amount');
  if (document.activeElement !== amount || !amount.matches(':active')) amount.value = String(s.reverbAmount);
  amount.style.setProperty('--fill', `${((s.reverbAmount - 0.05) / 0.95) * 100}%`);
  const pitch = $('#pitch-slider');
  pitch.value = String(s.pitch);
  // Filled from the middle out, to where it stands.
  const where = ((s.pitch + 6) / 12) * 100;
  pitch.style.setProperty('--from', `${Math.min(50, where)}%`);
  pitch.style.setProperty('--to', `${Math.max(50, where)}%`);
  $('#pitch-value').textContent = s.pitch === 0 ? tr('Original') : `${s.pitch > 0 ? '+' : '−'}${Math.abs(s.pitch)}`;
  $('#pitch-undo').classList.toggle('shown', s.pitch !== 0);
  $('#preset span').textContent = PRESETS.find(([name]) => name === s.preset)?.[2] || (s.preset === 'Custom' ? tr('Custom') : s.preset);
  menu.querySelectorAll('[data-preset]').forEach((b) => b.classList.toggle('on', b.dataset.preset === s.preset));
  document.querySelectorAll('.band').forEach((el) => {
    const gain = s.gains[Number(el.dataset.band)] || 0;
    const y = (1 - (gain + RANGE) / (2 * RANGE)) * 120;
    el.querySelector('.knob').style.top = `${y}px`;
    const fill = el.querySelector('.fill');
    fill.style.top = `${Math.min(y, 60)}px`;
    fill.style.height = `${Math.abs(y - 60)}px`;
    el.title = tr('{band} Hz: {gain} dB', { band: HZ[Number(el.dataset.band)], gain: `${gain > 0 ? '+' : ''}${gain}` });
  });
  $('#reset').disabled = same(s, model.defaults);
}

// ---- the glass: the wallpaper behind it, blurred, as on the playlist panel ----

function placeFrost() {
  const frost = $('.glass .frost');
  const url = model?.frost, display = model?.display;
  $('.glass').classList.toggle('frosted', Boolean(url && display));
  if (!url || !display) { frost.style.backgroundImage = ''; return; }
  if (frost.dataset.url !== url) { frost.dataset.url = url; frost.style.backgroundImage = `url("${url}")`; }
  const box = frost.getBoundingClientRect();
  const x = display.x - (window.screenX + box.left), y = display.y - (window.screenY + box.top);
  const key = `${display.width}x${display.height}@${Math.round(x)},${Math.round(y)}`;
  if (frost.dataset.key === key) return;
  frost.dataset.key = key;
  Object.assign(frost.style, { backgroundSize: `${display.width}px ${display.height}px`, backgroundPosition: `${x}px ${y}px`,
    filter: `blur(${((6 + 10 * (model.frostAmount ?? 0.35)) * display.width / 640).toFixed(1)}px) saturate(1.1)` });
}
// Carried by its glass: the frost keeps to what lies behind it.
setInterval(placeFrost, 300);

function take(next) {
  const first = !model;
  model = next;
  // The panel's own changes not yet sent stand over what the app says now.
  if (Object.keys(pending).length) model.style = { ...model.style, ...pending };
  document.body.style.setProperty('--accent', model.accent || '#0a84ff');
  const hex = (model.accent || '#0a84ff').replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) || 0);
  document.body.style.setProperty('--accent-ink', 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#0b0b0c' : '#ffffff');
  draw();
  placeFrost();
  if (first) {
    // Its height told, it shows, rising a little into place.
    requestAnimationFrame(() => {
      api.send('effects-fit', Math.ceil($('.content').scrollHeight));
      requestAnimationFrame(() => $('#panel').classList.add('shown'));
    });
  }
}

api.listen('effects-model', take);
api.listen('effects-close', () => { $('#panel').classList.remove('shown'); $('#panel').classList.add('going'); });
api.invoke('effects-model').then(take);
window.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (!menu.hidden) { menu.hidden = true; return; }
  api.send('effects-close');
});
