// The playlist switcher's page (main/switcher.js): the lists, narrowed as the user types, one of them chosen.
const api = window.ibaila;
const $ = (selector) => document.querySelector(selector);
// The same warm colors the player gives a list with no picture (desktop/lists.js).
const WARM = [['#f2b33d', '#e8566c'], ['#f59e52', '#d9465f'], ['#e8c46b', '#f59061'], ['#f28482', '#f6bd60'], ['#e87051', '#f5a766']];
const HEART = '<svg viewBox="0 0 24 24"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" fill="#fff" stroke="none"/></svg>';

let model = { lists: [], folders: [], reading: false, error: null, busy: null };
let rows = [];
let chosen = 0;

const plain = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
/** Every word typed is somewhere in the name or who it is by; names beginning with what was typed come first. */
function matching(entries, typed) {
  const words = plain(typed).split(/\s+/).filter(Boolean);
  if (!words.length) return entries;
  const hits = entries.filter((e) => words.every((w) => plain(`${e.title} ${e.line}`).includes(w)));
  const first = (e) => (plain(e.title).startsWith(words[0]) ? 0 : 1);
  return hits.sort((a, b) => first(a) - first(b));
}

function tileOf(entry) {
  const tile = document.createElement('div');
  tile.className = 'tile';
  const [from, to] = WARM[[...entry.title].reduce((sum, c) => (sum * 31 + c.codePointAt(0)) & 0xffff, 0) % WARM.length];
  tile.style.background = `linear-gradient(135deg, ${from}, ${to})`;
  if (entry.heart) tile.innerHTML = HEART;
  else tile.textContent = (entry.title.match(/[\p{L}\p{N}]/u)?.[0] || '♪').toUpperCase();
  return tile;
}

function rowOf(entry, index) {
  const row = document.createElement('div');
  row.className = 'row';
  row.setAttribute('role', 'option');
  const words = document.createElement('div');
  words.className = 'words';
  const title = document.createElement('div');
  title.textContent = entry.title;
  const line = document.createElement('div');
  line.className = 'line';
  line.textContent = entry.pinned ? `Pinned · ${entry.line}` : entry.line;
  words.append(title, line);
  row.append(tileOf(entry), words);
  row.addEventListener('pointermove', () => choose(index, false));
  row.addEventListener('click', () => api.send('switcher-pick', entry.id));
  return row;
}

function draw() {
  const typed = $('#find').value;
  const sections = [['Spotify', matching(model.lists, typed)], ['Your Music', matching(model.folders, typed)]].filter(([, entries]) => entries.length);
  rows = [];
  const nodes = [];
  for (const [title, entries] of sections) {
    const head = document.createElement('h2');
    head.textContent = title;
    nodes.push(head);
    for (const entry of entries) { const row = rowOf(entry, rows.length); rows.push({ entry, row }); nodes.push(row); }
  }
  if (!rows.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = typed.trim() ? `Nothing called “${typed.trim()}”` : model.reading ? 'Reading your playlists from Spotify…' : model.error || 'No playlists yet';
    nodes.push(empty);
  }
  $('#list').replaceChildren(...nodes);
  choose(Math.min(chosen, Math.max(rows.length - 1, 0)));
  $('#again').classList.toggle('busy', model.reading);
  const status = $('#status');
  status.classList.toggle('failed', Boolean(model.busy?.failed));
  status.textContent = model.busy ? (model.busy.failed ? `Couldn’t start ${model.busy.name}` : `Starting ${model.busy.name}…`)
    : model.reading && rows.length ? 'Checking Spotify…' : model.error && rows.length ? model.error : '';
}

function choose(index, reveal = true) {
  chosen = index;
  rows.forEach(({ row }, i) => { row.classList.toggle('on', i === index); row.setAttribute('aria-selected', String(i === index)); });
  if (reveal) rows[index]?.row.scrollIntoView({ block: 'nearest' });
}

$('#find').addEventListener('input', () => { chosen = 0; draw(); });
$('#again').addEventListener('click', () => { api.send('switcher-refresh'); $('#find').focus(); });
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') api.send('switcher-close');
  else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    if (rows.length) choose((chosen + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length);
  } else if (event.key === 'Enter' && document.activeElement !== $('#again') && rows[chosen]) api.send('switcher-pick', rows[chosen].entry.id);
});
api.listen('switcher', (next) => { model = next; draw(); });
api.invoke('switcher-hello').then((first) => { if (first) model = first; draw(); $('#find').focus(); });
