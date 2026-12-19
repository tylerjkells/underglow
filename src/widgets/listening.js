// The listening widget's page (Underglow's own; main/listening.js counts what plays).
import { mount, $, el, locale, spanOf } from './kit.js';

let data = null;

function ago(at) {
  const minutes = Math.max(0, Math.round((Date.now() - at) / 60000));
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`;
}

function draw() {
  if (!data) return;
  const today = $('#today');
  today.textContent = spanOf(data.today * 60);
  today.append(el('small', '', 'today'));
  const most = Math.max(1, ...data.week.map((d) => d.minutes));
  $('#week').replaceChildren(...data.week.map((d, i) => {
    const column = el('div', `bar${i === data.week.length - 1 ? ' today' : ''}`);
    const fill = el('i');
    fill.style.height = `${Math.round((d.minutes / most) * 34)}px`;
    fill.style.height = `calc(${((d.minutes / most) * 34).toFixed(1)}px * var(--s))`;
    column.title = `${new Date(d.at).toLocaleDateString(locale, { weekday: 'long' })}: ${spanOf(d.minutes * 60)}`;
    column.append(fill, el('span', '', new Date(d.at).toLocaleDateString(locale, { weekday: 'narrow' })));
    return column;
  }));
  $('#week-total').textContent = `${spanOf(data.weekTotal * 60)} this week`;
  $('#top-part').classList.toggle('hidden', !data.top.length);
  $('#top').replaceChildren(...data.top.map((a, i) => {
    const line = el('div', 'line');
    line.append(el('div', 'n', String(i + 1)), el('div', 'what', a.name), el('div', 'much', spanOf(a.minutes * 60)));
    return line;
  }));
  $('#recent-part').classList.toggle('hidden', !data.recent.length);
  $('#recent').replaceChildren(...data.recent.map((song) => {
    const line = el('div', 'line song');
    const what = el('div', 'what', song.title);
    if (song.artist) what.append(el('em', '', `  ·  ${song.artist}`));
    line.title = `${song.title}${song.artist ? ` · ${song.artist}` : ''}`;
    line.append(what, el('div', 'much', ago(song.at)));
    return line;
  }));
  $('#none').classList.toggle('hidden', Boolean(data.weekTotal || data.recent.length));
}

mount('listening', { onData: (next) => { data = next; draw(); }, onShow: (shown) => { if (shown) draw(); } });
setInterval(() => { if (!document.hidden) draw(); }, 60000);
