// The scores widget's page (Underglow's own; main/scores.js reads ESPN's scoreboards).
import { mount, $, el, locale, clockOf } from './kit.js';

let data = null;

const midnight = (at) => { const d = new Date(at); d.setHours(0, 0, 0, 0); return d.getTime(); };
function whenOf(at) {
  const days = Math.round((midnight(at) - midnight(Date.now())) / 86400000);
  const time = clockOf(at);
  if (days === 0) return new Date(at).getHours() >= 17 ? `Tonight ${time}` : `Today ${time}`;
  if (days === 1) return `Tomorrow ${time}`;
  if (days < 7) return `${new Date(at).toLocaleDateString(locale, { weekday: 'short' })} ${time}`;
  return new Date(at).toLocaleDateString(locale, { month: 'short', day: 'numeric' });
}
const versus = (g) => `${g.home ? 'vs' : 'at'} ${g.against}`;
const result = (g) => (g.won === true ? 'W' : g.won === false ? 'L' : 'D');

function gamePart(row) {
  const box = el('div', 'game');
  const g = row.game;
  if (!g) { box.append(el('div', 'sub', 'No games soon')); return box; }
  const main = el('div', 'main');
  if (g.state === 'in') {
    main.append(el('span', 'live', 'LIVE'), document.createTextNode(`${g.ours ?? 0}–${g.theirs ?? 0}`));
    box.append(main, el('div', 'sub', `${versus(g)} · ${g.detail}`));
  } else if (g.state === 'post') {
    const mark = el('span', g.won ? 'won' : '', result(g));
    main.append(mark, document.createTextNode(` ${g.ours}–${g.theirs}`));
    box.append(main, el('div', 'sub', `${versus(g)} · Final`));
  } else {
    main.textContent = whenOf(g.at);
    const last = row.last ? `  ·  Last ${result(row.last)} ${row.last.ours}–${row.last.theirs}` : '';
    box.append(main, el('div', 'sub', `${versus(g)}${last}`));
  }
  return box;
}

function draw() {
  if (!data) return;
  const setup = $('#setup');
  setup.classList.toggle('hidden', !data.setup && !data.error);
  setup.textContent = data.setup || data.error || '';
  $('#rows').replaceChildren(...(data.rows || []).map((row) => {
    const line = el('div', 'team');
    let mark;
    if (row.logo) { mark = el('img', 'logo'); mark.src = row.logo; mark.alt = ''; } else {
      mark = el('div', 'badge', row.abbr || '');
      if (row.color) mark.style.background = row.color;
    }
    const who = el('div', 'who');
    who.append(el('div', 'name', row.name), el('div', 'rec', [row.record, row.league].filter(Boolean).join('  ·  ')));
    line.append(mark, who, gamePart(row));
    return line;
  }));
}

mount('scores', { onData: (next) => { data = next; draw(); }, onShow: (shown) => { if (shown) draw(); } });
setInterval(() => { if (!document.hidden) draw(); }, 60000);
