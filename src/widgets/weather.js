// The weather widget's page (Underglow's own; main/weather.js reads the forecast).
import { mount, $, el, locale } from './kit.js';
import { skyOf, skyIcon } from './sky.js';

const DAYS = 5;
const deg = (v) => (v == null || Number.isNaN(v) ? '–' : `${Math.round(v)}°`);

let data = null;
let scale = 1;

function draw() {
  if (!data) return;
  const setup = $('#setup');
  const main = $('#main');
  if (data.setup || (!data.now && !data.waiting)) {
    setup.textContent = data.setup || data.error || 'Set your city in Settings';
    $('#setup-part').classList.remove('hidden');
    main.classList.add('hidden');
    return;
  }
  if (!data.now) { setup.textContent = `Looking at the sky over ${data.city}…`; $('#setup-part').classList.remove('hidden'); main.classList.add('hidden'); return; }
  $('#setup-part').classList.add('hidden');
  main.classList.remove('hidden');
  const { now, zone } = data;
  const [, words] = skyOf(now.code);
  $('#sky').replaceChildren(skyIcon(now.code, now.day, 64 * scale));
  $('#temp').textContent = deg(now.temp);
  $('#city').textContent = data.city;
  $('#what').textContent = words;
  const today = data.days[0];
  $('#hilo').textContent = today ? `H ${deg(today.hi)}   L ${deg(today.lo)}` : '';
  const wind = data.units === 'f' ? 'mph' : 'km/h';
  $('#more').textContent = [`Feels like ${deg(now.feels)}`, `Wind ${Math.round(now.wind ?? 0)} ${wind}`, `Humidity ${Math.round(now.humidity ?? 0)}%`].join('  ·  ');

  $('#hours-part').classList.toggle('hidden', !data.show?.hours);
  const hours = data.hours.slice(0, 6).map((h, i) => {
    const cell = el('div', 'hour');
    const label = i === 0 ? 'Now' : new Date(h.at).toLocaleTimeString(locale, { hour: 'numeric', ...(zone ? { timeZone: zone } : {}) }).replace(':00', '');
    cell.append(el('div', 'caps', label), skyIcon(h.code, h.day, 24 * scale), el('div', 't', deg(h.temp)), el('div', 'rain', h.rain >= 20 ? `${h.rain}%` : ''));
    return cell;
  });
  $('#hours').replaceChildren(...hours);

  $('#days-part').classList.toggle('hidden', !data.show?.days);
  const days = data.days.slice(0, DAYS);
  const low = Math.min(...days.map((d) => d.lo));
  const high = Math.max(...days.map((d) => d.hi));
  const span = Math.max(1, high - low);
  $('#days').replaceChildren(...days.map((d, i) => {
    const row = el('div', 'day');
    const name = i === 0 ? 'Today' : new Date(d.at + 12 * 3600 * 1000).toLocaleDateString(locale, { weekday: 'short', ...(zone ? { timeZone: zone } : {}) });
    const range = el('div', 'range');
    const fill = el('i');
    fill.style.left = `${((d.lo - low) / span) * 100}%`;
    fill.style.right = `${((high - d.hi) / span) * 100}%`;
    range.append(fill);
    row.append(el('div', '', name), skyIcon(d.code, true, 20 * scale), el('div', 'rain', d.rain >= 20 ? `${d.rain}%` : ''), el('div', 'lo', deg(d.lo)), range, el('div', 'hi', deg(d.hi)));
    return row;
  }));
}

mount('weather', {
  onStyle: (style) => { scale = (0.6 + 0.8 * (style.size ?? 0.5)) * (style.fit || 1); draw(); },
  onData: (next) => { data = next; draw(); },
});
