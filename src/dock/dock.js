// The dock's page (main/dock.js). Icons grow around the pointer: each is laid out from the dock at rest, and the row is
// kept so that the point under the pointer stays under it, so nothing slides away from a click.
import { Spring, loop } from '../desktop/spring.js';
import { showIcon } from './icon.js';

const api = window.ibaila;
const $ = (selector) => document.querySelector(selector);
const act = (action, value) => api.send('dock-do', action, value);
const GAP = 7, PAD = 10, FOOT = 6, BELOW = 11;   // between icons, the plate's sides, under the plate, under the icons
const LINE = 15;
const REACH = 2.6;            // icons to each side that grow
const TRAIL = { duration: 0.06, bounce: 0 };   // the row follows the pointer this closely: fast, but never in jumps
const PREVIEW_MS = 380;
const DRAG_PX = 10;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const CROSS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round"><path d="M4 4l16 16M20 4 4 20"/></svg>';
const COLORS = ['#ff6b6b', '#ffb84d', '#ffe066', '#69db7c', '#4dabf7', '#9775fa', '#f783ac', '#63e6be', '#e9ecef'];
const LAUNCHPAD = `<svg viewBox="0 0 64 64"><rect x="3" y="3" width="58" height="58" rx="14" fill="#4a4d5c"/>${COLORS.map((c, i) => `<rect x="${13 + (i % 3) * 14}" y="${13 + Math.floor(i / 3) * 14}" width="10" height="10" rx="3" fill="${c}"/>`).join('')}</svg>`;
const trash = (isFull) => `<svg viewBox="0 0 64 64"><path d="M14 18h36l-4 38a4 4 0 0 1-4 3.6H22a4 4 0 0 1-4-3.6z" fill="rgba(225,230,240,.42)" stroke="rgba(255,255,255,.75)" stroke-width="1.6"/><path d="M26 25l1.5 27M38 25l-1.5 27M32 25v27" stroke="rgba(255,255,255,.5)" stroke-width="1.6"/><ellipse cx="32" cy="17" rx="19.5" ry="4.6" fill="rgba(90,95,110,.9)" stroke="rgba(255,255,255,.85)" stroke-width="1.8"/>${isFull ? '<path d="M18 16l5-9 7 4 6-7 5 8 6-2 1 7c-7 4-23 4-30-1z" fill="#f1f3f5" stroke="#adb5bd"/>' : ''}</svg>`;

let model = null;
let parts = [];               // in order: { key, el, kind: 'app'|'launchpad'|'trash'|'line' }
const elements = new Map();
const zoom = new Spring(0);   // 0 at rest, 1 with the pointer on it
const tuck = new Spring(0);   // how far it is put away
const eased = new Spring(0);  // the pointer's x, followed
let isOver = false;           // by the app's word (main/dock.js)
let pointer = null;           // x in the window
let hovered = null;
let held = null;              // the icon being dragged: { key, startX, startY, x, y, isDragging, isOff, order }
let previewTimer = null, previewFor = null;

const width = () => innerWidth;
/** How large an icon gets at most: each is drawn that large once, and only ever scaled down, by the graphics card. */
const most = () => (calm || !(model.style.magnify > 0) ? 1 : 1 + growth());
const growth = () => 0.25 + 0.95 * model.style.magnify;
const plateHeight = () => model.style.size + BELOW + PAD - 1;

/** Each part's place at rest, then as the pointer grows it. */
function layout() {
  const { size, magnify } = model.style;
  const order = held?.isDragging && !held.isOff ? held.order : parts.map((p) => p.key);
  const row = order.map((key) => parts.find((p) => p.key === key)).filter((p) => p && !(held?.isOff && p.key === held.key));
  let total = 0;
  const rest = row.map((p, i) => { const w = p.kind === 'line' ? LINE : size; const at = total; total += w + (i < row.length - 1 ? GAP : 0); return { part: p, at, w }; });
  const left = (width() - total) / 2;
  const grown = magnify > 0 && !calm ? zoom.value * growth() : 0;
  const x = pointer == null ? null : Math.min(Math.max(eased.value - left, 0), total);
  const reach = REACH * (size + GAP);
  let sum = 0, under = null;
  const placed = rest.map((r, i) => {
    const near = x == null || r.part.kind === 'line' ? 0 : Math.max(0, 1 - Math.abs(x - (r.at + r.w / 2)) / reach);
    const w = r.w * (1 + grown * 0.5 * (1 - Math.cos(Math.PI * near)));
    const gap = i < rest.length - 1 ? GAP : 0;
    // Where the point under the pointer comes to lie in the grown row.
    if (x != null && under == null && x <= r.at + r.w + gap) under = sum + (x <= r.at + r.w ? ((x - r.at) / r.w) * w : w + (x - r.at - r.w));
    const at = sum;
    sum += w + gap;
    return { part: r.part, at, w };
  });
  const from = x == null || under == null ? left - (sum - total) / 2 : left + x - under;
  return { placed, from, sum, left, total };
}

let last = null;
function paint() {
  if (!model) return;
  last = layout();
  const { placed, from, sum } = last;
  const { size } = model.style;
  const foot = FOOT + BELOW, full = most();
  for (const { part, at, w } of placed) {
    const { el } = part;
    if (part.kind === 'line') { el.style.height = `${size * 0.72}px`; el.style.transform = `translate(${(from + at + LINE / 2).toFixed(2)}px, ${-(foot + size * 0.14)}px)`; continue; }
    el.style.width = el.style.height = `${size * full}px`;
    part.dot.style.transform = `translate(${(from + at + w / 2 - 2).toFixed(2)}px, ${-(FOOT + 4)}px)`;
    if (held?.isDragging && part.key === held.key) continue;
    el.style.transform = `translate(${(from + at).toFixed(2)}px, ${-foot}px) scale(${(w / size / full).toFixed(5)})`;
  }
  const dragged = held?.isDragging && elements.get(held.key);
  if (dragged) dragged.el.style.transform = `translate(${held.x - size / 2}px, ${held.y - innerHeight + size / 2}px) scale(${1 / full})`;
  const plate = $('#plate');
  plate.style.width = `${(sum + 2 * PAD).toFixed(2)}px`;
  plate.style.height = `${plateHeight()}px`;
  plate.style.transform = `translateX(${(from - PAD).toFixed(2)}px)`;
  $('#all').style.transform = `translateY(${(tuck.value * (plateHeight() + FOOT + 12 + zoom.value * size)).toFixed(2)}px)`;
  $('#all').style.visibility = tuck.value > 0.995 ? 'hidden' : '';
  const at = hovered && placed.find((p) => p.part.key === hovered);
  const tip = $('#tip');
  if (at) {
    const middle = from + at.at + at.w / 2;
    const top = foot + at.w + 12;
    tip.style.transform = `translate(calc(${middle.toFixed(1)}px - 50%), ${-top}px)`;
    if (previewFor === hovered) place(middle, top);
  }
  sayShape();
}
function place(middle, top) {
  const box = $('#previews');
  const w = box.offsetWidth;
  box.style.left = `${Math.min(Math.max(middle - w / 2, 8), width() - w - 8)}px`;
  box.style.bottom = `${top}px`;
}
let said = '';
/** The places that take the pointer: the dock with the room its icons grow into, the same all the while it is used, and
 *  the previews with the way up to them. */
function sayShape() {
  const { left, total } = last;
  const { size, magnify } = model.style;
  const spare = isOver && magnify > 0 && !calm ? size * growth() : 0;
  let shapes = [{ x: left - PAD - spare, y: innerHeight - FOOT - plateHeight() - spare * 0.8, width: total + 2 * (PAD + spare) }];
  if (previewFor) {
    const box = $('#previews');
    const x = parseFloat(box.style.left), below = parseFloat(box.style.bottom), height = box.offsetHeight;
    shapes.push({ x, y: innerHeight - below - height, width: box.offsetWidth, height: height + below });
  }
  if (held?.isDragging) shapes = [{ x: -1e4, y: -1e4, width: 3e4 }];   // wherever it is taken
  shapes = shapes.map((s) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, Math.round(v)])));
  const text = JSON.stringify(shapes);
  if (text !== said) { said = text; api.send('dock-shape', shapes); }
}
loop.add({ tick(dt) { const moved = [zoom, tuck, eased].map((s) => s.step(dt)).some(Boolean); if (moved) paint(); return moved; } });

function enter(on) { zoom.to(on ? 1 : 0, calm ? null : { duration: on ? 0.22 : 0.32, bounce: 0 }); paint(); }

function partOf(key, kind, make) {
  let { el, dot } = elements.get(key) || {};
  if (!el) {
    el = document.createElement(kind === 'line' ? 'div' : 'button');
    el.className = kind === 'line' ? 'line' : 'item';
    if (kind !== 'line') { el.dataset.key = key; el.innerHTML = '<div class="face"></div>'; dot = document.createElement('i'); dot.className = 'dot'; $('#items').append(dot); }
    elements.set(key, { el, dot });
    $('#items').append(el);
    make?.(el);
  }
  return { key, el, dot, kind };
}
function draw(next) {
  const before = model;
  model = next;
  document.documentElement.classList.toggle('black', model.style.look === 'black');
  const { style } = model;
  parts = [];
  if (style.launchpad) parts.push(partOf('launchpad', 'launchpad', (el) => { el.querySelector('.face').innerHTML = LAUNCHPAD; el.dataset.name = 'Launchpad'; }));
  const add = (item) => {
    const part = partOf(item.key, 'app', (el) => {
      const img = document.createElement('img');
      img.alt = '';
      el.querySelector('.face').append(img);
      showIcon(img, item.icon);
    });
    part.item = item;
    part.el.dataset.name = item.name;
    part.el.setAttribute('aria-label', item.name);
    part.dot.classList.toggle('on', item.windows.length > 0);
    part.el.classList.toggle('launching', item.isLaunching);
    parts.push(part);
  };
  model.items.filter((i) => i.isKept).forEach(add);
  const loose = model.items.filter((i) => !i.isKept);
  if (loose.length) { parts.push(partOf('line-open', 'line')); loose.forEach(add); }
  if (style.trash) {
    parts.push(partOf('line-end', 'line'), partOf('trash', 'trash', (el) => { el.dataset.name = 'Trash'; }));
    if (!before || before.trashFull !== model.trashFull || !elements.get('trash').el.querySelector('svg')) elements.get('trash').el.querySelector('.face').innerHTML = trash(model.trashFull);
  }
  for (const [key, { el, dot }] of elements) if (!parts.some((p) => p.key === key)) { el.remove(); dot?.remove(); elements.delete(key); }
  tuck.to(model.isOut ? 0 : 1, before && !calm ? { duration: 0.3, bounce: 0 } : null);
  if (!model.isOut) leave();
  if (previewFor && !parts.some((p) => p.key === previewFor && p.item?.windows.length)) hidePreviews();
  paint();
}

// ---- hands ----

function hover(key) {
  if (key === hovered) return;
  hovered = key;
  clearTimeout(previewTimer);
  const part = parts.find((p) => p.key === key);
  $('#tip').textContent = part?.el.dataset.name || '';
  $('#tip').classList.toggle('on', Boolean(part) && previewFor !== key);
  if (previewFor && previewFor !== key) hidePreviews();
  if (part?.item?.windows.length && model.style.previews) previewTimer = setTimeout(() => showPreviews(part), PREVIEW_MS);
  paint();
}
async function showPreviews(part) {
  const windows = part.item.windows.slice(0, 6);
  const shots = await Promise.all(windows.map((w) => (w.min ? null : api.invoke('dock-shot', w.id))));
  if (hovered !== part.key || held) return;
  $('#previews').replaceChildren(...windows.map((w, i) => {
    const e = document.createElement('div');
    e.className = 'window';
    e.innerHTML = `<b></b><button class="cross" aria-label="Close">${CROSS}</button><div class="picture"><img alt=""></div>`;
    e.querySelector('b').textContent = w.title;
    if (shots[i]) e.querySelector('img').src = shots[i].url;
    else { e.querySelector('.picture').classList.add('none'); e.querySelector('img').src = part.el.querySelector('img').src; }
    e.addEventListener('click', () => { act('activate', w.id); hidePreviews(); });
    e.querySelector('.cross').addEventListener('click', (event) => { event.stopPropagation(); act('close', w.id); e.remove(); if (!$('#previews').children.length) hidePreviews(); });
    return e;
  }));
  previewFor = part.key;
  $('#previews').classList.add('on');
  $('#tip').classList.remove('on');
  paint();
}
function hidePreviews() { previewFor = null; $('#previews').classList.remove('on'); if (last) sayShape(); }

/** By where the pointer is in the row, not what it is over: the gaps between icons belong to the nearest. */
function keyAt(x) {
  if (!last) return null;
  const at = x - last.from;
  const hit = last.placed.find((p) => p.part.kind !== 'line' && at >= p.at - GAP / 2 && at < p.at + p.w + GAP / 2);
  return hit?.part.key || null;
}
document.addEventListener('pointermove', (event) => {
  if (held) { drag(event); return; }
  if (!isOver) return;
  if (event.target.closest?.('#previews')) { clearTimeout(previewTimer); return; }
  // On the way up to its previews: the row is left as it is.
  if (previewFor && event.clientY < innerHeight - FOOT - plateHeight()) return;
  point(event.clientX);
});
function point(x) {
  // Where it comes in, the row grows from there; from then on it is followed.
  eased.to(x, zoom.value < 0.02 || calm ? null : TRAIL);
  pointer = x;
  if (zoom.target !== 1) enter(true);
  hover(keyAt(x));
}
function leave() { if (held?.isDragging) return; clearTimeout(previewTimer); hidePreviews(); hover(null); enter(false); }
api.listen('dock-over', (at) => {
  isOver = Boolean(at);
  if (!at) leave(); else if (at.y >= innerHeight - FOOT - plateHeight()) point(at.x);
  if (last) sayShape();
});

document.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || event.target.closest('#previews')) return;
  // By the place in the row: between two icons, under one, or at the screen's very edge is a click on it too.
  const el = elements.get(event.target.closest('.item')?.dataset.key || (event.clientY >= innerHeight - FOOT - plateHeight() ? keyAt(event.clientX) : null))?.el;
  if (!el) return;
  el.classList.add('pressed');
  el.setPointerCapture(event.pointerId);
  held = { key: el.dataset.key, el, startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY };
});
function drag(event) {
  held.x = event.clientX;
  held.y = event.clientY;
  const part = parts.find((p) => p.key === held.key);
  if (!held.isDragging) {
    if (Math.hypot(held.x - held.startX, held.y - held.startY) < DRAG_PX || part?.kind !== 'app') return;
    held.isDragging = true;
    held.order = parts.map((p) => p.key);
    held.was = held.order.join();
    held.el.classList.add('dragged');
    hidePreviews(); $('#tip').classList.remove('on');
    zoom.to(0, calm ? null : { duration: 0.25, bounce: 0 });
  }
  held.isOff = held.y < innerHeight - FOOT - plateHeight() - model.style.size * 1.1;
  held.el.classList.toggle('off', held.isOff);
  if (!held.isOff) {
    const others = held.order.filter((k) => k !== held.key);
    const { left } = last;
    const to = Math.max(0, Math.round((held.x - left - model.style.size / 2) / (model.style.size + GAP)));
    // Only among the kept apps: after the launchpad, before the line.
    const kept = parts.filter((p) => p.item?.isKept && p.key !== held.key).length;
    const first = model.style.launchpad ? 1 : 0;
    others.splice(Math.min(Math.max(to, first), first + kept), 0, held.key);
    held.order = others;
  }
  paint();
}
function drop(event) {
  if (!held) return;
  const { key, el, isOff, order, was } = held;
  // Let go where it was taken: a click with an unsteady hand.
  const isDragging = held.isDragging && (isOff || order.join() !== was);
  el.classList.remove('pressed', 'dragged', 'off');
  const wasKept = parts.find((p) => p.key === key)?.item?.isKept;
  held = null;
  if (isDragging) {
    const isKept = (k) => k === key || parts.find((p) => p.key === k)?.item?.isKept;
    if (isOff) { if (wasKept) act('order', order.filter((k) => k !== key && isKept(k))); } else act('order', order.filter(isKept));
    paint();
  } else if (event.type === 'pointerup') {
    clearTimeout(previewTimer);
    hidePreviews();
    if (key === 'launchpad' || key === 'trash') act(key); else act('click', key);
    if (isOver) enter(true); else paint();
  }
}
document.addEventListener('pointerup', (event) => { drop(event); if (!isOver) leave(); });
document.addEventListener('pointercancel', drop);
document.addEventListener('auxclick', (event) => { const key = event.target.closest('.item')?.dataset.key || keyAt(event.clientX); if (event.button === 1 && key && !event.target.closest('#previews')) act('new', key); });
document.addEventListener('contextmenu', (event) => {
  event.preventDefault();
  hidePreviews();
  const key = event.target.closest('.item')?.dataset.key;
  const at = { key, x: event.clientX, y: event.clientY };
  if (key === 'trash') act('trash-menu', at); else if (key && key !== 'launchpad') act('menu', at); else act('dock-menu', at);
});

document.addEventListener('dragover', (event) => { event.preventDefault(); point(event.clientX); event.dataTransfer.dropEffect = hovered === 'trash' ? 'move' : 'link'; $('#tip').textContent = { trash: 'Move to Trash', launchpad: 'Add to Favorites' }[hovered] || 'Keep in Dock'; });
document.addEventListener('dragleave', (event) => { if (!event.relatedTarget) leave(); });
document.addEventListener('drop', (event) => {
  event.preventDefault();
  const files = [...event.dataTransfer.files].map((f) => api.pathOf(f)).filter(Boolean);
  if (files.length) act({ trash: 'trash-files', launchpad: 'favorite-files' }[keyAt(event.clientX)] || 'add-files', files);
  leave();
});

api.listen('dock-model', draw);
addEventListener('resize', paint);
api.invoke('dock-hello').then((m) => { if (m) draw(m); });
