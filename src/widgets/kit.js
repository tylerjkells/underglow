// What every one of Underglow's own widgets does the same way (main/underglowwidget.js is the other side): it asks for its
// style, the song and its data; it takes the widget's size (--s) and the playing song's colors (--tint, --tint-2);
// it says its size whenever it changes; dragging anywhere moves it, a press on [data-do] is sent to the app, and a
// right-click asks for its menu. Out of sight, `onShow(false)`: a widget then stops whatever it keeps doing.
import { paletteFromPixels, hsbToRgb } from '../light/engine.js';
import { lang } from '../shared/i18n.js';

export const api = window.ibaila;
export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
export const locale = lang === 'en' ? 'en-US' : lang;

/** An element with its class and its words (as text: never as HTML). */
export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

export const twelveHours = () => new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12;

/** "9:05 PM" or "21:05", optionally in another place's time zone. */
export function clockOf(at, timeZone) {
  return new Date(at).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit', hour12: twelveHours(), ...(timeZone ? { timeZone } : {}) });
}

/** "2h 14m", "38m", "0m". */
export function spanOf(seconds) {
  const minutes = Math.round((seconds || 0) / 60);
  const h = Math.floor(minutes / 60);
  return h ? `${h}h ${minutes % 60}m` : `${minutes}m`;
}

export function mount(part, { root = '#widget', onStyle, onData, onNow, onShow } = {}) {
  const state = { style: null, now: { playing: false, artwork: null }, data: null, colors: null, colorsFor: null };
  const host = $(root);

  function tint() {
    let first = [255, 255, 255];
    let second = [235, 235, 240];
    if (state.style?.useArtworkColor !== false && state.now.playing && state.colors) {
      const light = (c) => hsbToRgb({ hue: c.hue, saturation: Math.min(c.saturation, 0.65), brightness: Math.max(c.brightness, 0.9) }).map((v) => Math.round(v * 255));
      first = light(state.colors.primary);
      second = light(state.colors.secondary);
    }
    document.documentElement.style.setProperty('--tint', first.join(', '));
    document.documentElement.style.setProperty('--tint-2', second.join(', '));
  }

  function readColors(url) {
    if (url === state.colorsFor) return;
    state.colorsFor = url;
    if (!url) { state.colors = null; tint(); return; }
    const image = new Image();
    image.onload = () => {
      if (state.colorsFor !== url) return;
      const canvas = document.createElement('canvas');
      canvas.width = 32; canvas.height = 32;
      const g = canvas.getContext('2d', { willReadFrequently: true });
      g.drawImage(image, 0, 0, 32, 32);
      state.colors = paletteFromPixels(g.getImageData(0, 0, 32, 32).data);
      tint();
    };
    image.src = url;
  }

  function applyStyle() {
    const s = state.style;
    const scale = (0.6 + 0.8 * (s.size ?? 0.5)) * (s.fit || 1);
    document.documentElement.style.setProperty('--s', scale.toFixed(3));
    host.classList.toggle('backdrop', Boolean(s.backdrop));
    tint();
  }

  // The window takes the widget's size, with room around it for its shadow.
  let told = '';
  new ResizeObserver(() => {
    const box = host.getBoundingClientRect();
    const size = { width: Math.ceil(box.width + 48), height: Math.ceil(box.height + 40) };
    const text = `${size.width}x${size.height}`;
    if (text !== told) { told = text; api.send(`${part}-size`, size); }
  }).observe(host);

  // Dragging from anywhere moves it; a press without moving presses what is under it.
  let press = null;
  document.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    press = { x: event.screenX, y: event.screenY, grab: { x: event.clientX, y: event.clientY }, dragging: false, target: event.target };
    document.body.setPointerCapture(event.pointerId);
  });
  document.addEventListener('pointermove', (event) => {
    if (!press || press.dragging || Math.hypot(event.screenX - press.x, event.screenY - press.y) <= 4) return;
    press.dragging = true;
    api.send(`${part}-drag`, 'start', press.grab);
  });
  document.addEventListener('pointerup', () => {
    const done = press;
    press = null;
    if (!done) return;
    if (done.dragging) { api.send(`${part}-drag`, 'end'); return; }
    const button = done.target.closest?.('[data-do]');
    if (!button) return;
    button.animate([{ transform: 'scale(1)' }, { transform: 'scale(0.9)', offset: 0.35 }, { transform: 'scale(1)' }], { duration: 260 });
    api.send(`${part}-do`, button.dataset.do, button.dataset.value ?? null);
  });
  const endDrag = () => { if (press?.dragging) api.send(`${part}-drag`, 'end'); press = null; };
  document.addEventListener('pointercancel', endDrag);
  window.addEventListener('blur', endDrag);
  document.addEventListener('contextmenu', (event) => { event.preventDefault(); api.send(`${part}-menu`); });
  document.addEventListener('visibilitychange', () => onShow?.(!document.hidden));

  api.listen(`${part}-style`, (style) => { state.style = style; applyStyle(); onStyle?.(style); });
  api.listen(`${part}-data`, (data) => { state.data = data; onData?.(data); });
  api.onNow((now) => {
    const changed = now.playing !== state.now.playing;
    state.now = now;
    readColors(now.artwork);
    if (changed) tint();
    onNow?.(now);
  });
  api.invoke(`${part}-hello`).then((hello) => {
    if (!hello) return;
    state.style = hello.style;
    state.now = hello.now || state.now;
    state.data = hello.data;
    applyStyle();
    readColors(state.now.artwork);
    document.fonts.ready.then(() => { onStyle?.(state.style); onNow?.(state.now); onData?.(state.data); });
  });

  return { state, send: (action, value) => api.send(`${part}-do`, action, value ?? null) };
}
