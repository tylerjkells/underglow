// The launchpad's page (main/launchpad.js): the favorites, every installed app, and a search through both.
import { showIcon } from '../dock/icon.js';

const api = window.ibaila;
const find = document.querySelector('#find');
const grid = document.querySelector('#apps');
const PLUS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
let model = { favorites: [], apps: [] };
let tab = 'favorites';
let shown = [];
let on = -1;          // the one the arrows are on
let dragged = null;   // a favorite being moved: its key

/** Names that start with it first, then those with a word that does, then those that hold it. */
function match(name, text) {
  const n = name.toLowerCase();
  if (n.startsWith(text)) return 3;
  if (n.split(/[\s\-_.]+/).some((w) => w.startsWith(text))) return 2;
  return n.includes(text) ? 1 : 0;
}
const seen = new IntersectionObserver((entries) => {
  for (const { isIntersecting, target } of entries) if (isIntersecting) { seen.unobserve(target); drawIcon(target); }
}, { rootMargin: '300px' });
/** One with no icon to be had (its drive away, say) stands with its first letter. */
async function drawIcon(tile) {
  const img = tile.querySelector('img');
  await showIcon(img, tile.icon);
  if (!img.src) img.replaceWith(make('i', { className: 'letter', textContent: tile.title.trim()[0]?.toUpperCase() || '?' }));
}
const tiles = new Map();
const make = (tag, props, ...inside) => { const e = Object.assign(document.createElement(tag), props); e.append(...inside); return e; };

function tileOf(item) {
  let e = tiles.get(item.key);
  if (!e) {
    e = make('div', { className: 'app', icon: item.id ? { id: item.id } : { path: item.path } }, make('img', { alt: '', style: 'visibility: hidden', draggable: false }), make('span', {}));
    e.dataset.key = item.key;
    e.setAttribute('role', 'button');
    seen.observe(e);
    tiles.set(item.key, e);
  }
  if (!e.querySelector('input')) e.querySelector('span').textContent = item.name;
  e.title = item.path && !item.id ? `${item.name}\n${item.path}` : item.name;
  e.draggable = tab === 'favorites' && !find.value.trim();
  return e;
}
const addTile = make('div', { className: 'app add', title: 'Add a game, app, file or folder' }, make('i', { innerHTML: PLUS }), make('span', { textContent: 'Add' }));
addTile.setAttribute('role', 'button');

function draw() {
  const text = find.value.trim().toLowerCase();
  const { favorites, apps } = model;
  document.body.classList.toggle('finding', Boolean(text));
  for (const b of document.querySelectorAll('#tabs button')) b.setAttribute('aria-selected', String(!text && b.dataset.tab === tab));
  if (text) {
    const all = [...favorites, ...apps.filter((a) => !favorites.some((f) => f.key === a.key))];
    shown = all.map((a) => [match(a.name, text), a]).filter(([m]) => m).sort((a, b) => b[0] - a[0]).map(([, a]) => a);
  } else {
    // A favorite goes by its own name on its own page only.
    shown = tab === 'favorites' ? favorites : apps;
  }
  on = text && shown.length ? 0 : -1;
  const parts = shown.map(tileOf);
  if (text && !shown.length) parts.push(make('div', { className: 'none', textContent: 'Nothing by that name' }));
  if (!text && tab === 'favorites') {
    parts.push(addTile);
    if (!favorites.length) parts.push(make('div', { className: 'none', innerHTML: '<b>Keep what you want close at hand here</b><br>Add any game, app, file or folder, from any drive. Or right-click something in All Apps, or drop it on the launchpad’s icon in the dock.' }));
  }
  grid.classList.toggle('empty', !text && tab === 'favorites' && !favorites.length);
  grid.replaceChildren(...parts);
  mark();
}
function mark() {
  for (const [key, e] of tiles) e.classList.toggle('on', shown[on]?.key === key);
  if (on >= 0) tiles.get(shown[on]?.key)?.scrollIntoView({ block: 'nearest' });
}
function show(next) { tab = next; find.value = ''; grid.scrollTop = 0; draw(); find.focus(); }

/** Its name becomes a field: Enter keeps it, Escape leaves it as it was. */
function rename(key) {
  if (tab !== 'favorites' && !find.value) show('favorites');
  const e = tiles.get(key), span = e?.querySelector('span');
  if (!span) return;
  const field = make('input', { value: span.textContent, spellcheck: false, maxLength: 80 });
  field.setAttribute('aria-label', 'Name');
  let isOver = false;
  const end = (keep) => {
    if (isOver) return;
    isOver = true;
    const name = field.value.trim();
    if (keep && name) span.textContent = name;
    field.replaceWith(span);
    e.draggable = true;
    if (keep && name) api.send('launchpad-name', { key, name });
    find.focus();
  };
  e.draggable = false;   // or the mouse in the field would drag the tile
  span.replaceWith(field);
  field.addEventListener('keydown', (event) => { event.stopPropagation(); if (event.key === 'Enter') end(true); else if (event.key === 'Escape') end(false); });
  field.addEventListener('blur', () => end(true));
  field.focus();
  field.select();
}

find.addEventListener('input', draw);
document.addEventListener('keydown', (event) => {
  const across = Math.max(1, getComputedStyle(grid).gridTemplateColumns.split(' ').length);
  const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: across, ArrowUp: -across }[event.key];
  if (event.key === 'Escape') { if (find.value) show(tab); else api.send('launchpad-close'); }
  else if (event.key === 'Tab') { event.preventDefault(); show(tab === 'favorites' ? 'apps' : 'favorites'); }
  else if (event.key === 'Enter' && shown[on]) api.send('launchpad-open', shown[on].key);
  else if (event.key === 'F2' && model.favorites.some((f) => f.key === shown[on]?.key)) rename(shown[on].key);
  else if (step && shown.length) { event.preventDefault(); on = on < 0 ? 0 : Math.min(Math.max(on + step, 0), shown.length - 1); mark(); }
});
document.addEventListener('click', (event) => {
  const { target } = event;
  const button = target.closest('#tabs button'), tile = target.closest('.app');
  if (button) show(button.dataset.tab);
  else if (tile === addTile) api.send('launchpad-add', { x: event.clientX, y: event.clientY });
  else if (tile) { if (!tile.querySelector('input')) api.send('launchpad-open', tile.dataset.key); }
  else if (!target.closest('#find, #tabs, input')) api.send('launchpad-close');
});
document.addEventListener('contextmenu', (event) => {
  if (event.target.closest('input')) return;
  event.preventDefault();
  const key = event.target.closest('.app')?.dataset.key;
  if (key) api.send('launchpad-menu', { key, x: event.clientX, y: event.clientY });
});

// ---- a favorite taken to another place ----

grid.addEventListener('dragstart', (event) => {
  dragged = event.target.closest?.('.app')?.dataset.key || null;
  if (!dragged) return;
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', '');
  requestAnimationFrame(() => tiles.get(dragged)?.classList.add('moving'));
});
grid.addEventListener('dragover', (event) => {
  if (!dragged) return;
  event.preventDefault();
  const over = event.target.closest('.app'), e = tiles.get(dragged);
  if (!over || over === e) return;
  const isAfter = over !== addTile && [...grid.children].indexOf(e) < [...grid.children].indexOf(over);
  over[isAfter ? 'after' : 'before'](e);
});
grid.addEventListener('drop', (event) => event.preventDefault());
grid.addEventListener('dragend', () => {
  if (!dragged) return;
  tiles.get(dragged)?.classList.remove('moving');
  dragged = null;
  api.send('launchpad-order', [...grid.querySelectorAll('.app[data-key]')].map((e) => e.dataset.key));
});

api.listen('launchpad-leave', () => document.body.classList.add('leaving'));
api.listen('launchpad-model', (next) => { model = next; if (!dragged && !grid.querySelector('input')) draw(); });
api.listen('launchpad-rename', rename);
api.invoke('launchpad-apps').then((next) => { if (next) model = next; draw(); find.focus(); });
