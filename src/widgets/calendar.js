// The calendar widget's page (Underglow's own; main/calendar.js reads the calendars).
import { mount, $, el, locale, clockOf } from './kit.js';

let data = null;

const midnight = (at) => { const d = new Date(at); d.setHours(0, 0, 0, 0); return d.getTime(); };
function dayName(at) {
  const days = Math.round((midnight(at) - midnight(Date.now())) / 86400000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return new Date(at).toLocaleDateString(locale, { weekday: 'long', month: 'short', day: 'numeric' });
}

/** "in 25 min", "in 3 h", "now", "tomorrow". */
function soonOf(item) {
  const now = Date.now();
  if (item.start <= now) return item.allDay ? 'Today' : `Now · ends ${clockOf(item.end)}`;
  if (item.allDay) return dayName(item.start);
  const minutes = Math.round((item.start - now) / 60000);
  if (minutes < 60) return `In ${Math.max(1, minutes)} min`;
  if (minutes < 12 * 60 && midnight(item.start) === midnight(now)) return `In ${Math.round(minutes / 60)} h`;
  return dayName(item.start);
}

function draw() {
  if (!data) return;
  const setup = $('#setup');
  const main = $('#main');
  if (data.setup || data.error || data.waiting) {
    setup.textContent = data.setup || data.error || 'Reading your calendar…';
    $('#setup-part').classList.remove('hidden');
    main.classList.add('hidden');
    return;
  }
  $('#setup-part').classList.add('hidden');
  main.classList.remove('hidden');
  const [next, ...rest] = data.items;
  if (!next) {
    $('#next-title').textContent = 'Nothing coming up';
    $('#soon').textContent = '';
    $('#next-time').textContent = `in the next ${data.days} days`;
    $('#rest-part').classList.add('hidden');
    return;
  }
  $('#next-title').textContent = next.title;
  $('#soon').textContent = soonOf(next);
  const time = next.allDay ? 'All day' : `${clockOf(next.start)} – ${clockOf(next.end)}`;
  $('#next-time').textContent = `  ·  ${time}${next.location ? `  ·  ${next.location}` : ''}`;
  $('#rest-part').classList.toggle('hidden', !rest.length);
  const rows = [];
  let shownDay = null;
  for (const item of rest) {
    const day = midnight(Math.max(item.start, Date.now()));
    if (day !== shownDay) { shownDay = day; rows.push(el('div', 'caps day', dayName(Math.max(item.start, Date.now())))); }
    const row = el('div', 'event');
    const dot = el('div', 'dot');
    dot.style.background = item.color;
    row.title = [item.title, item.location, item.from].filter(Boolean).join('\n');
    row.append(dot, el('div', 'time', item.allDay ? 'All day' : clockOf(item.start)), el('div', 'what', item.title));
    rows.push(row);
  }
  $('#rest').replaceChildren(...rows);
}

mount('calendar', { onData: (next) => { data = next; draw(); }, onShow: (shown) => { if (shown) draw(); } });
// "In 25 min" counts down between the app's news.
setInterval(() => { if (!document.hidden) draw(); }, 30000);
