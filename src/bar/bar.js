// The bar's page (main/topbar.js).
import { icons } from '../desktop/icons.js';
import { Spring, loop } from '../desktop/spring.js';
import { skyIcon } from '../widgets/sky.js';

const api = window.ibaila;
const act = (action, value) => api.send('bar-do', action, value);
const line = (body) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const DRAWN = {
  tray: line('<path d="m6 9.5 6 6 6-6"/>'),
  ethernet: line('<rect x="4" y="4" width="16" height="13" rx="2"/><path d="M8 17v3h8v-3M9 8v3M12 8v3M15 8v3"/>'),
  wifi: line('<path d="M2.5 9a14 14 0 0 1 19 0M6 13a9 9 0 0 1 12 0M9.4 16.8a4 4 0 0 1 5.2 0"/><circle cx="12" cy="20" r=".6"/>'),
  none: line('<path d="M2.5 9a14 14 0 0 1 19 0M6 13a9 9 0 0 1 12 0M4 21 20 3"/>'),
  bluetooth: line('<path d="m7 7.5 10 9-5 4.5V3l5 4.5-10 9"/>'),
  search: line('<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/>'),
  control: line('<rect x="3" y="5" width="18" height="6" rx="3"/><circle cx="7" cy="8" r="1"/><rect x="3" y="14" width="18" height="6" rx="3"/><circle cx="17" cy="17" r="1"/>'),
  muted: line('<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5"/>'),
};
const battery = (level, charging) => `<svg viewBox="0 0 28 24" style="width:22px" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2" y="6.5" width="21" height="11" rx="3"/><path d="M25.5 10.5v3" stroke-linecap="round"/><rect x="4.3" y="8.8" width="${(16.4 * level) / 100}" height="6.4" rx="1.4" stroke="none" fill="${charging ? '#7fdc9a' : level <= 15 ? '#ff6b5e' : 'currentColor'}"/></svg>`;

let model = null;
function clockText() {
  const now = new Date();
  const date = now.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).replace(',', '');
  return `${date}  ${now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: model?.style.seconds ? '2-digit' : undefined })}`;
}
function button(action, label, html) {
  const b = document.createElement('button');
  b.innerHTML = html;
  b.title = label;
  b.setAttribute('aria-label', label);
  b.addEventListener('click', () => { const r = b.getBoundingClientRect(); act(action, r.left + r.width / 2); });
  return b;
}
function draw(next) {
  model = next;
  const { style } = model;
  document.documentElement.classList.toggle('black', style.look === 'black');
  const { tint } = model;
  document.documentElement.classList.toggle('matched', Boolean(tint));
  document.documentElement.classList.toggle('light', Boolean(tint?.isLight));
  if (tint) document.documentElement.style.setProperty('--tint', tint.color);
  document.querySelector('#app').textContent = model.app;
  const items = [];
  if (model.weather) {
    const w = button('weather', 'Weather', '');
    w.append(skyIcon(model.weather.now.code, model.weather.now.day, 18), `${Math.round(model.weather.now.temp)}°`);
    items.push(w);
  }
  if (style.tray) items.push(button('tray', 'Tray icons', DRAWN.tray));
  if (style.bluetooth) items.push(button('bluetooth', 'Bluetooth', DRAWN.bluetooth));
  if (style.network) items.push(button('network', { ethernet: 'Ethernet', wifi: 'Wi-Fi' }[model.network] || 'No network', DRAWN[model.network] || DRAWN.none));
  if (style.sound) {
    const level = model.master?.volume ?? 1;
    const sound = button('sound', model.master ? `Sound, ${Math.round(level * 100)}%` : 'Sound', model.master?.muted || level === 0 ? DRAWN.muted : level < 0.5 ? icons.speaker1 : icons.speaker2);
    sound.addEventListener('wheel', (event) => act('louder', -event.deltaY), { passive: true });
    items.push(sound);
  }
  if (model.battery != null) items.push(button('battery', `Battery, ${model.battery}%`, `${battery(model.battery, model.charging)}${model.battery}%`));
  if (style.search) items.push(button('search', 'Search', DRAWN.search));
  items.push(button('control', 'Quick settings', DRAWN.control));
  const clock = button('notices', 'Notifications and calendar', '');
  clock.id = 'clock';
  clock.textContent = clockText();
  items.push(clock);
  document.querySelector('#right').replaceChildren(...items);
  if (under && !under.isConnected) { const again = under.getAttribute('aria-label'); under = null; light([...document.querySelectorAll('#right button')].find((b) => b.getAttribute('aria-label') === again) || null); }
}
setInterval(() => { const clock = document.querySelector('#clock'); const text = clockText(); if (clock && clock.textContent !== text) clock.textContent = text; }, 1000);

for (const b of document.querySelectorAll('[data-menu]')) {
  // As menus do: on the press, right under it.
  b.addEventListener('pointerdown', () => { b.classList.add('on'); act(b.dataset.menu, b.getBoundingClientRect().left); });
}
// The highlight: it slides along the bar and takes each item's width.
const slide = document.querySelector('#slide');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const place = new Spring(0), wide = new Spring(60);
let under = null;
loop.add({ tick(dt) {
  const moved = [place, wide].map((s) => s.step(dt)).some(Boolean);
  if (moved) drawSlide();
  return moved;
} });
function drawSlide() { slide.style.transform = `translateX(${place.value.toFixed(2)}px)`; slide.style.width = `${wide.value.toFixed(2)}px`; }
function light(button) {
  if (button === under) return;
  const isIn = Boolean(under), old = under;
  under = button;
  slide.classList.toggle('on', Boolean(button));
  if (!button) return;
  const r = button.getBoundingClientRect();
  // From one side of the bar to the other it appears there, rather than fly across the screen.
  const near = isIn && old.isConnected && Math.abs(place.value - r.left) < 400;
  const feel = near && !calm ? { duration: 0.24, bounce: 0 } : null;
  place.to(r.left, feel); wide.to(r.width, feel);
  drawSlide();
}
document.addEventListener('pointermove', (event) => light(event.target.closest?.('button') || null));
document.documentElement.addEventListener('pointerleave', () => light(null));
document.addEventListener('contextmenu', (event) => event.preventDefault());
api.listen('bar-closed', () => document.querySelectorAll('.on').forEach((b) => b.classList.remove('on')));
api.listen('bar-model', draw);
api.listen('bar-drift', (x) => document.documentElement.style.setProperty('--drift', `${x}px`));
api.invoke('bar-hello').then((m) => { if (m) draw(m); });
