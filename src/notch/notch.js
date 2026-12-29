// The notch's page (main/notch.js). Its shape springs between sizes, taken up from wherever it is when the pointer
// changes its mind; what is in it fades across. Closed, it is measured from what it shows.
import { Spring, loop } from '../desktop/spring.js';
import { icons } from '../desktop/icons.js';
import { paletteFromPixels, hsbToRgb } from '../light/engine.js';
import { follow } from '../cornerlyrics/follow.js';
import { skyIcon, skyOf } from '../widgets/sky.js';
import { wordsOf } from './words.js';

const api = window.ibaila;
const $ = (selector) => document.querySelector(selector);
const act = (action, value) => api.send('notch-do', action, value);
const CLOSED = 28;
const PEEK_MS = 3500;
const NEWS_MS = { ready: 12000, updated: 7000, answered: 7000, done: 7000, asks: 12000 };
const line = (body) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const SEND = line('<path d="M12 19V5M5.5 11.5 12 5l6.5 6.5"/>');
const SPARK = line('<path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6 5.6 18.4"/>');
const CROSS = line('<path d="M5 5l14 14M19 5 5 19" stroke-width="3"/>');
const TABS = [
  ['home', 'Now', icons.note, [676, 186]],
  ['shelf', 'Shelf', line('<path d="M4 13v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5M4 13l2.5-8h11L20 13M4 13h5a3 3 0 0 0 6 0h5"/>'), [600, 172]],
  ['notes', 'Notes', line('<path d="M4 6.5 5.5 8 8.5 5M4 13.5 5.5 15l3-3M12 7h8M12 14h8M12 20h8M4 20h3"/>'), [640, 260]],
  ['sound', 'Sound', icons.sliders, [660, 256]],
  ['claude', 'Claude', SPARK, [600, 372]],
];

let model = null;
let now = { track: null, playing: false, clock: null };
let isOpen = false;
let tab = 'home';
let hasLyrics = false;
let peek = null;           // { until, timer }
let seeking = null;
let louding = 0;           // the volume held till then: what the mixer says of it is older
let songId;
let update = null;         // a newer version, as main/updates.js tells it
const UPDATE_ROOM = 48;

// ---- the shape ----

const width = new Spring(120), height = new Spring(CLOSED), radius = new Spring(12);
let wipes = 0;
/** The window is see-through, and what a shape leaves behind there is cleared only where Chromium thinks something changed:
 *  an edge between two pixels left a line. So its edges stand on whole pixels, and each frame touches the whole window
 *  (#wipe, too faint to see). */
function wipe() { $('#wipe').style.opacity = ++wipes % 2 ? '0.001' : '0.002'; }
function paint() {
  const shape = $('#shape');
  const dot = 1 / ((model?.style.scale || 1) * devicePixelRatio);   // one of the screen's pixels, in the stage's
  const half = Math.round(width.value / 2 / dot) * dot;
  shape.style.width = `${2 * half}px`;
  shape.style.marginLeft = `${-half}px`;
  shape.style.height = `${Math.round(height.value / dot) * dot}px`;
  wipe();
  shape.style.borderRadius = document.body.classList.contains('pill') ? `${radius.value}px` : `0 0 ${radius.value}px ${radius.value}px`;
}
loop.add({
  tick(dt) {
    const moved = [width, height, radius].map((spring) => spring.step(dt)).some(Boolean);
    if (moved) paint();
    if (moved && ![width, height, radius].some((spring) => spring.moving)) for (const ms of [30, 150]) setTimeout(wipe, ms);
    return moved;
  },
});
/** What the pointer meets is where the shape is going, not where it is on the way. */
function sayShape(w, h) {
  const scale = model?.style.scale || 1;
  const top = document.body.classList.contains('pill') ? 6 * scale : 0;
  api.send('notch-shape', { x: innerWidth / 2 - (w * scale) / 2, y: 0, width: w * scale, height: h * scale + top });
}
function measure() {
  let w, h, r;
  if (isOpen) {
    [w, h] = TABS.find(([id]) => id === tab)[3];
    r = 26;
    const rows = tab === 'claude' ? 0 : tab === 'sound' ? 1 + (model?.sound?.apps.length ?? 4) : 0;
    if (rows) h = Math.min(h, 38 + 10 + 20 + rows * 31);
    if (tab === 'claude') h = Math.min(h, 38 + 10 + 18 + 36 + 10 + Math.max(model?.claude?.length || 0, 1) * 48);
    if (tab === 'claude' && isChatting) {
      const { firstElementChild: first, lastElementChild: last } = $('#talk');
      h = Math.min(Math.max(150 + (first ? last.offsetTop + last.offsetHeight - first.offsetTop : 0), 230), 486);   // it grows with the talk
    }
    if (update) h = Math.min(h + UPDATE_ROOM, 486);
  } else {
    const parts = [$('#left'), $('#right')].map((el) => el.getBoundingClientRect().width / (model?.style.scale || 1));
    const side = Math.max(...parts);
    w = side ? 2 * side + 150 : 120;
    h = CLOSED;
    r = 12;
    if (peek || (hasLyrics && $('#lyric').textContent)) {
      const under = $('#under');
      w = Math.max(w, under.offsetWidth);
      h = CLOSED + under.offsetHeight + 9;
      r = 18;
    }
  }
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const feel = calm ? null : { duration: isOpen ? 0.42 : 0.36, bounce: isOpen ? 0.14 : 0 };
  width.to(w, feel); height.to(h, feel); radius.to(r, feel && { duration: 0.36, bounce: 0 });
  if (calm) paint();
  sayShape(w, h);
}

// ---- closed ----

const lyrics = follow({ line: $('#lyric'), onLine: () => measure() });
function look(text, soft, ms, kind) {
  clearTimeout(peek?.timer);
  $('#peek b').textContent = text;
  $('#peek span').textContent = soft;
  peek = { kind, timer: setTimeout(() => { peek = null; document.body.classList.remove('peeking'); measure(); }, ms) };
  document.body.classList.add('peeking');
  measure();
}

let beat = 0;
const SHARES = [0.55, 0.85, 1, 0.75, 0.5];
api.onMeter((meter) => {
  if (isOpen || !now.playing || !model) return;
  beat++;
  const level = Math.min(Math.max((Number(meter?.decibels ?? -60) + 52) / 40, 0), 1);
  [...$('#bars').children].forEach((bar, i) => { bar.style.transform = `scaleY(${(0.16 + 0.84 * level * SHARES[i] * (0.6 + 0.4 * Math.sin(beat * 0.93 + i * 1.9))).toFixed(2)})`; });
});

// ---- the song ----

const clockOf = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
function place() {
  const { clock, track } = now;
  if (!clock) return 0;
  return Math.min(Math.max(clock.seconds + (clock.running ? Date.now() / 1000 - clock.at : 0), 0), track?.duration || Infinity);
}
function drawPlace() {
  const all = now.track?.duration || 0;
  const at = seeking ?? place();
  $('#seek i').style.width = all ? `${(100 * at) / all}%` : '0';
  $('#times').children[0].textContent = all ? clockOf(at) : '';
  $('#times').children[1].textContent = all ? `−${clockOf(all - at)}` : '';
}
let colorsFor;
function readColors(url) {
  if (url === colorsFor) return;
  colorsFor = url;
  const set = (rgb) => document.documentElement.style.setProperty('--tint', rgb.join(', '));
  if (!url) { set([255, 255, 255]); return; }
  const image = new Image();
  image.onload = () => {
    if (colorsFor !== url) return;
    const canvas = Object.assign(document.createElement('canvas'), { width: 32, height: 32 });
    const g = canvas.getContext('2d', { willReadFrequently: true });
    g.drawImage(image, 0, 0, 32, 32);
    const c = paletteFromPixels(g.getImageData(0, 0, 32, 32).data)?.primary;   // none in a gray cover
    set(!c ? [255, 255, 255] : hsbToRgb({ hue: c.hue, saturation: Math.min(c.saturation, 0.6), brightness: 1 }).map((v) => Math.round(v * 255)));
  };
  image.src = url;
}
function heard(next) {
  const changed = next.track?.id !== songId;
  const first = songId === undefined;
  songId = next.track?.id;
  now = next;
  document.body.classList.toggle('song', Boolean(now.track));
  document.body.classList.toggle('playing', Boolean(now.playing));
  for (const img of [$('#mini'), $('#cover')]) if (now.artwork) { if (img.src !== now.artwork) img.src = now.artwork; } else img.removeAttribute('src');
  $('#title').textContent = now.track?.title || 'Nothing playing';
  $('#by').textContent = now.track ? [now.track.artist, now.track.album].filter(Boolean).join(' · ') : 'Play something and it shows here';
  $('[data-song="toggle"]').innerHTML = now.playing ? icons.pause : icons.play;
  readColors(now.artwork);
  drawPlace();
  lyrics.heard(now);
  if (changed && !first && now.track && now.playing && model?.style.tellSongs && !hasLyrics) look(now.track.title, now.track.artist, PEEK_MS, 'song');
  else measure();
}

// ---- the parts ----

function el(tag, className, text) { const e = document.createElement(tag); if (className) e.className = className; if (text != null) e.textContent = text; return e; }
function drawing(tag, className, svg, label) { const e = el(tag, className); e.innerHTML = svg; if (label) e.setAttribute('aria-label', label); return e; }

function drawDay() {
  const rows = [];
  const { weather, calendar, focus, style } = model;
  if (style.weather && weather?.now) {
    const row = el('div'), today = weather.days?.[0];
    row.append(skyIcon(weather.now.code, weather.now.day, 26));
    const words = el('div', 'words');
    words.append(el('b', '', `${Math.round(weather.now.temp)}°  ${skyOf(weather.now.code)[1]}`), el('small', '', today ? `${Math.round(today.hi)}° / ${Math.round(today.lo)}°  ${weather.city}` : weather.city));
    row.append(words); rows.push(row);
  }
  const next = style.calendar && calendar?.items?.[0];
  if (next) {
    const row = el('div'), dot = el('i', 'dot'), words = el('div', 'words');
    dot.style.background = next.color;
    const at = new Date(next.start), isToday = at.toDateString() === new Date().toDateString();
    const day = isToday ? '' : `${at.toLocaleDateString([], { weekday: 'short' })} `;
    words.append(el('b', '', next.title || next.name || 'Busy'), el('small', '', next.allDay ? `${isToday ? 'Today' : day.trim()}, all day` : `${day}${at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`));
    row.append(dot, words); rows.push(row);
  }
  if (style.focus && focus) {
    const row = el('div'), words = el('div', 'words');
    const go = drawing('button', '', focus.running ? icons.pause : icons.play, focus.running ? 'Pause the timer' : 'Start the timer');
    go.dataset.do = 'focus'; go.dataset.value = 'toggle';
    const left = el('b', '', timeLeft()); left.id = 'left-time';
    words.append(left, el('small', '', `${focus.label}, round ${focus.round} of ${focus.rounds}`));
    row.append(go, words);
    if (!focus.running && focus.leftMs !== focus.totalMs) { const again = drawing('button', '', icons.repeat, 'Start over'); again.dataset.do = 'focus'; again.dataset.value = 'reset'; row.append(again); }
    rows.push(row);
  }
  $('#day').replaceChildren(...rows);
}
function timeLeft() {
  const { focus } = model;
  const ms = focus.running ? Math.max(0, focus.endsAt - Date.now()) : focus.leftMs;
  return clockOf(Math.ceil(ms / 1000));
}

function drawShelf() {
  const files = model.shelf.map(({ file, name, picture, isGone }) => {
    const e = el('div', `file${isGone ? ' gone' : ''}`);
    e.draggable = !isGone;
    e.title = isGone ? `${name} is no longer there` : name;
    const img = el('img'); if (picture) img.src = picture; img.draggable = false; img.alt = '';
    const off = drawing('button', 'cross', CROSS, 'Take off the shelf');
    off.addEventListener('click', (event) => { event.stopPropagation(); act('shelf-drop', file); });
    e.append(img, el('span', '', name), off);
    e.addEventListener('dblclick', () => act('shelf-open', file));
    e.addEventListener('contextmenu', () => act('shelf-show', file));
    e.addEventListener('dragstart', (event) => { event.preventDefault(); api.send('notch-drag', file); });
    return e;
  });
  if (!files.length) {
    const empty = el('div', 'empty', 'Drop files here to keep them at hand, or ');
    const choose = el('button', '', 'choose some'); choose.dataset.do = 'shelf-choose'; empty.append(choose);
    files.push(empty);
  }
  $('#files').replaceChildren(...files);
}

function drawNotes() {
  $('.list').replaceChildren(...model.todos.map((t) => {
    const e = el('div', `todo${t.done ? ' done' : ''}`);
    const box = drawing('button', 'box', icons.tick, t.done ? 'Not done' : 'Done'), off = drawing('button', 'cross', CROSS, 'Remove');
    box.addEventListener('click', () => act('todo-toggle', t.id));
    off.addEventListener('click', () => act('todo-remove', t.id));
    e.append(box, el('span', '', t.text), off);
    return e;
  }));
  if (document.activeElement !== $('#note')) $('#note').value = model.note;
}

function slide(input, value) { input.value = String(value); input.style.setProperty('--fill', `${value * 100}%`); }
let mixerFor = '';
function drawSound() {
  const { sound } = model;
  if (!sound || Date.now() < louding) return;
  if (sound.song != null) slide($('#loud input'), sound.song);
  $('#outputs').replaceChildren(...sound.outputs.map((o) => {
    const e = el('button', `output${o.isUsed ? ' on' : ''}`); e.append(drawing('i', '', icons.tick), el('span', '', o.name)); e.title = o.name;
    e.addEventListener('click', () => { if (!o.isUsed) act('output', o.id); });
    return e;
  }));
  const rows = [{ app: '', title: 'Everything', volume: sound.master ?? 0 }, ...sound.apps];
  const key = rows.map((r) => r.app).join('|');
  if (key !== mixerFor) {
    mixerFor = key;
    $('#mixer').replaceChildren(...rows.map((row) => {
      const e = el('label', `app${row.app ? '' : ' master'}`), input = el('input');
      Object.assign(input, { type: 'range', min: 0, max: 1, step: 0.01 });
      input.addEventListener('input', () => {
        louding = Date.now() + 1500;
        slide(input, input.value);
        soon(row.app || 'master', () => (row.app ? act('app-volume', { app: row.app, volume: Number(input.value) }) : act('master', Number(input.value))));
      });
      e.append(el('span', '', row.title), input);
      return e;
    }));
  }
  [...$('#mixer').children].forEach((e, i) => slide(e.querySelector('input'), rows[i].volume));
}
/** At most every 50 ms, and always the last. */
const pending = new Map();
function soon(key, work) { const had = pending.has(key); pending.set(key, work); if (!had) setTimeout(() => { const last = pending.get(key); pending.delete(key); last(); }, 50); }

const span = (ms) => { const m = Math.round(ms / 60000); return m < 1 ? 'under a minute' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`; };
const ago = (at) => (Date.now() - at < 60000 ? 'just now' : `${span(Date.now() - at)} ago`);
const saysOf = (s) => ({ working: `${s.step || 'Thinking'} · ${span(Date.now() - s.since)}`, asks: 'Needs your answer', done: `Finished ${ago(s.since)}`, idle: `Quiet since ${ago(s.at)}`.replace('since just now', 'now').replace(/since (.*) ago/, 'for $1') })[s.state];
function rowOf(s) {
  const e = el('button', `session ${s.state}`), words = el('span', 'words');
  words.append(el('b', '', s.title), el('small', '', [s.folder, s.folder && s.branch, s.pr?.number && `PR ${s.pr.number}`].filter(Boolean).join(' · ') || 'No folder'));
  const right = el('span', 'right'), says = el('small', 'says', saysOf(s));
  says.dataset.id = s.id;
  right.append(says);
  if (s.plan) { const bar = el('span', 'plan'); bar.append(el('i')); bar.firstChild.style.transform = `scaleX(${s.plan.done / s.plan.all})`; const line = el('span', 'steps', `${s.plan.done} of ${s.plan.all}`); line.prepend(bar); right.append(line); }
  e.append(el('i'), words, right);
  e.title = [s.title, s.cwd, s.tokens && `${Math.round(s.tokens / 1000)}k tokens in its context`].filter(Boolean).join('\n');
  e.addEventListener('click', () => act('claude-show', s.id));
  e.addEventListener('contextmenu', (event) => act('claude-menu', { id: s.id, x: event.clientX, y: event.clientY }));
  return e;
}
let isChatting = false;    // the chat shown in place of the sessions
let chat = { messages: [], busy: false, doing: null, problem: null };
const PROBLEMS = {
  signin: ['Claude Code needs you to sign in once. A window opens and takes you to the browser; then ask again.', 'Sign In', 'chat-signin'],
  missing: ['The chat here runs on Claude Code, which isn’t on this PC. App and Code still open the Claude app.'],
  limit: ['Your plan’s limit is reached for now.'],
  failed: ['Claude didn’t answer.'],
};
function drawChat(next) {
  const talk = $('#talk');
  const isAtEnd = talk.scrollHeight - talk.scrollTop - talk.clientHeight < 40;
  const isLonger = next.messages.length > chat.messages.length;
  const old = chat.messages;
  chat = next;
  chat.messages.forEach((m, i) => {
    let e = talk.children[i];
    if (e && !e.classList.contains(m.role)) { e.remove(); e = null; }
    if (!e) { e = el('div', m.role); talk.insertBefore(e, talk.children[i] || null); } else if (old[i]?.text === m.text && e.childNodes.length) return;
    if (m.role === 'user') e.textContent = m.text; else e.replaceChildren(...wordsOf(m.text));
  });
  while (talk.children.length > chat.messages.length) talk.lastChild.remove();
  if (chat.busy && chat.doing) talk.append(el('div', 'doing', chat.doing));
  const problem = PROBLEMS[chat.problem];
  if (problem) {
    const [text, button, action] = problem, e = el('div', 'problem'), row = el('div', 'row');
    if (button) { const b = el('button', '', button); b.type = 'button'; b.dataset.do = action; row.append(b); }
    if (chat.problem !== 'missing') { const b = el('button', '', 'Try Again'); b.type = 'button'; b.dataset.do = 'chat-again'; row.append(b); }
    e.append(el('p', '', text), row);
    talk.append(e);
  }
  if (isOpen && isChatting) measure();
  if (isAtEnd || isLonger) talk.scrollTop = talk.scrollHeight;
  $('#ask-go').innerHTML = chat.busy && askKind === 'here' ? '<svg viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor"/></svg>' : SEND;
  $('#ask-go').title = chat.busy && askKind === 'here' ? 'Stop' : 'Send';
  $('#claude-mark').classList.toggle('on', chat.busy || (model?.claude || []).some((s) => s.state === 'working' || s.state === 'asks'));
  drawAsk();
}
function chatting(on) { isChatting = on; $('#chat').hidden = !on; $('#sessions').hidden = on; drawAsk(); measure(); if (on) $('#talk').scrollTop = $('#talk').scrollHeight; }
let askKind = 'here';
function drawAsk() {
  $('[data-tab="claude"]').classList.toggle('chatting', isChatting);
  $('#ask input').placeholder = isChatting && chat.messages.length ? 'Reply to Claude' : 'Ask Claude';
  $('#ask-kind').hidden = isChatting;
  $('#ask-back').hidden = isChatting || !chat.messages.length;
  for (const b of document.querySelectorAll('#ask-kind button')) b.setAttribute('aria-checked', String(b.dataset.kind === askKind));
  const chip = $('#ask-folder');
  chip.hidden = askKind !== 'code';
  chip.textContent = model.folder?.name || 'No folder';
  chip.title = model.folder?.path || 'Where the session starts';
}
function drawClaude() {
  const sessions = model.claude || [];
  const { scrollTop } = $('#sessions');
  $('#sessions').replaceChildren(...(sessions.length ? sessions.map(rowOf) : [el('div', 'empty', 'Claude Code sessions from today show here')]));
  $('#sessions').scrollTop = scrollTop;
  drawAsk();
  const busy = sessions.find((s) => s.state === 'working' && s.plan);
  const step = busy ? `${Math.min(busy.plan.done + 1, busy.plan.all)}/${busy.plan.all}` : '';
  $('#claude-step').textContent = step;
  const mark = $('#claude-mark');
  mark.classList.toggle('on', chat.busy || sessions.some((s) => s.state === 'working' || s.state === 'asks'));
  mark.classList.toggle('asks', sessions.some((s) => s.state === 'asks'));
}
function drawTabs() {
  const tabs = TABS.filter(([id]) => id === 'home' || model.style[id]);
  if (!tabs.some(([id]) => id === tab)) tab = 'home';
  const settings = drawing('button', '', icons.gear, 'Notch settings'); settings.dataset.do = 'settings';
  $('#tabs').replaceChildren(...tabs.map(([id, name, icon]) => {
    const e = drawing('button', id === tab ? 'on' : '', icon, name); e.title = name;
    e.addEventListener('click', () => show(id));
    return e;
  }), el('span', 'name', TABS.find(([id]) => id === tab)[1]), el('span', 'space'), settings);
  document.querySelectorAll('section').forEach((s) => s.classList.toggle('on', s.dataset.tab === tab));
}
function show(id) { tab = id; drawTabs(); measure(); }

function tick() {
  if (!model) return;
  const { focus } = model;
  const count = $('#count');
  const text = focus?.running ? timeLeft() : '';
  if (count.textContent !== text) { const wider = count.textContent.length !== text.length; count.textContent = text; if (wider) measure(); }
  count.classList.toggle('break', Boolean(focus) && focus.phase !== 'focus');
  if (!isOpen) return;
  drawPlace();
  if (tab === 'claude') for (const says of document.querySelectorAll('.says')) { const s = model.claude?.find((o) => o.id === says.dataset.id); if (s && says.textContent !== saysOf(s)) says.textContent = saysOf(s); }
  const left = $('#left-time'); if (left) left.textContent = timeLeft();
}
setInterval(tick, 500);

function draw(next) {
  model = next;
  document.body.classList.toggle('pill', model.style.shape === 'pill');
  $('#stage').style.transform = `scale(${model.style.scale})`;
  drawTabs(); drawDay(); drawShelf(); drawNotes(); drawSound(); drawClaude(); tick(); measure();
}

// ---- hands ----

for (const [action, icon] of [['previous', icons.backward], ['toggle', icons.play], ['next', icons.forward]]) {
  const button = $(`[data-song="${action}"]`);
  button.innerHTML = icon;
  button.addEventListener('click', () => api.send('desk-control', action));
}
$('#loud span').innerHTML = icons.speaker1;
$('#loud input').addEventListener('input', (event) => { louding = Date.now() + 1500; slide(event.target, event.target.value); soon('song', () => act('song', Number(event.target.value))); });
const seekAt = (event) => { const r = $('#seek').getBoundingClientRect(); return Math.min(Math.max((event.clientX - r.left) / r.width, 0), 1); };
$('#seek').addEventListener('pointerdown', (event) => { if (!now.track?.duration) return; $('#seek').setPointerCapture(event.pointerId); seeking = seekAt(event) * now.track.duration; drawPlace(); });
$('#seek').addEventListener('pointermove', (event) => { if (seeking != null) { seeking = seekAt(event) * now.track.duration; drawPlace(); } });
$('#seek').addEventListener('pointerup', (event) => { if (seeking == null) return; api.send('desk-control', 'seek', seekAt(event)); setTimeout(() => { seeking = null; }, 600); });
$('#seek').addEventListener('pointercancel', () => { seeking = null; });
$('#closed').addEventListener('click', () => { if (peek?.kind === 'claude' && model.style.claude) show('claude'); act('open'); });
document.addEventListener('click', (event) => { const b = event.target.closest('[data-do]'); if (b) act(b.dataset.do, b.dataset.value); });
document.addEventListener('contextmenu', (event) => event.preventDefault());

for (const field of [$('#todos input'), $('#note'), $('#ask input')]) {
  // The window takes the keyboard first; then the field can.
  field.addEventListener('pointerdown', () => { api.send('notch-keys', true); setTimeout(() => field.focus(), 60); });
  field.addEventListener('keydown', (event) => { if (event.key === 'Escape') { field.blur(); api.send('notch-keys', false); act('close'); } });
}
$('#todos form').addEventListener('submit', (event) => { event.preventDefault(); const input = $('#todos input'); act('todo-add', input.value); input.value = ''; });
$('#ask-go').innerHTML = SEND;
$('#chat-back').innerHTML = `${line('<path d="m14.5 6-6 6 6 6"/>')}Sessions`;
$('#chat-back').addEventListener('click', () => chatting(false));
$('#ask-back').addEventListener('click', () => chatting(true));
let atEnd = true;
$('#talk').addEventListener('scroll', () => { const t = $('#talk'); atEnd = t.scrollHeight - t.scrollTop - t.clientHeight < 40; });
new ResizeObserver(() => { if (atEnd) $('#talk').scrollTop = $('#talk').scrollHeight; }).observe($('#talk'));
$('#talk').addEventListener('click', (event) => { const a = event.target.closest('a'); if (a) { event.preventDefault(); act('chat-link', a.dataset.to); } });
// Words picked out there can be copied: the window takes the keyboard for that too.
$('#talk').addEventListener('pointerdown', () => api.send('notch-keys', true));
$('#ask').addEventListener('submit', (event) => {
  event.preventDefault();
  const input = $('#ask input');
  if (askKind === 'here') {
    if (chat.busy) { act('chat-stop'); return; }
    if (!input.value.trim()) { if (chat.messages.length) chatting(true); return; }
    if (!isChatting) chatting(true);
    act('chat-ask', input.value);
    input.value = '';
    return;
  }
  act('claude-ask', { kind: askKind, text: input.value });
  input.value = '';
});
$('#ask-kind').addEventListener('click', (event) => { const { kind } = event.target.dataset; if (kind) { askKind = kind; drawChat(chat); } });
$('#ask-folder').addEventListener('click', () => { const r = $('#ask-folder').getBoundingClientRect(); act('claude-folder', { x: r.left, y: r.bottom + 4 }); });
api.listen('notch-ask', () => setTimeout(() => $('#ask input').focus(), 60));
$('#note').addEventListener('input', () => soon('note', () => act('note', $('#note').value)));

let dragDepth = 0;
document.addEventListener('dragenter', (event) => { event.preventDefault(); dragDepth++; if (model?.style.shelf) { act('open'); show('shelf'); $('#files').classList.add('over'); } });
document.addEventListener('dragover', (event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'link'; });
document.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('#files').classList.remove('over'); } });
document.addEventListener('drop', (event) => {
  event.preventDefault();
  dragDepth = 0;
  $('#files').classList.remove('over');
  const files = [...event.dataTransfer.files].map((f) => api.pathOf(f)).filter(Boolean);
  if (files.length && model?.style.shelf) act('shelf-add', files);
});

// ---- what the app says ----

api.onNow(heard);
api.listen('notch-model', draw);
api.listen('notch-open', (on) => {
  isOpen = on;
  document.body.classList.toggle('open', on);
  $('#open').inert = !on;
  if (!on) document.activeElement?.blur();
  tick();
  measure();
});
api.listen('notch-typing', () => document.activeElement?.blur());
api.listen('notch-lyrics', (on) => { hasLyrics = on; document.body.classList.toggle('lyrics', on); lyrics.show(on); measure(); });
api.listen('notch-tab', show);
api.listen('notch-news', ({ kind, state, title }) => { if (!isOpen) look(title, { asks: 'needs your answer', answered: '', ready: 'is ready to install', updated: 'is installed' }[state] ?? 'has finished', NEWS_MS[state], kind); });
api.listen('notch-update', drawUpdate);
function drawUpdate(next) {
  update = next;
  $('#update').hidden = !update;
  document.body.classList.toggle('updating', Boolean(update));
  if (update) {
    const { kind, version, percent } = update;
    $('#update-text').textContent = { ready: `Underglow ${version} is ready`, getting: `Getting Underglow ${version}`, failed: 'The download didn’t finish', installing: 'Installing. Back in a moment' }[kind];
    for (const id of ['news', 'later', 'get']) $(`#update-${id}`).hidden = !['ready', 'failed'].includes(kind) || (kind === 'failed' && id === 'news');
    $('#update-get').textContent = kind === 'failed' ? 'Try Again' : 'Update';
    $('#update > i').style.transform = `scaleX(${{ getting: percent / 100, installing: 1 }[kind] || 0})`;
  }
  measure();
}
api.listen('notch-chat', drawChat);
api.listen('brightness', (value) => document.documentElement.style.setProperty('--lit', String(Math.max(value, 0))));
document.fonts.ready.then(() => { if (model) measure(); });

api.invoke('notch-hello').then((hello) => {
  if (!hello) return;
  hasLyrics = hello.lyrics;
  document.body.classList.toggle('lyrics', hasLyrics);
  heard(hello.now);
  lyrics.show(hasLyrics);
  draw(hello.model);
  if (hello.chat) drawChat(hello.chat);
  drawUpdate(hello.update);
  paint();
});
