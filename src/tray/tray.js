// The tray menu's page (main/traymenu.js): an app's icon does here what it does in Windows' tray.
const api = window.ibaila;
const card = document.querySelector('#card');
const tiles = new Map();

function click(tile, button) {
  const r = tile.querySelector('img').getBoundingClientRect();
  api.send('tray-click', { key: tile.dataset.key, button, x: r.left + r.width / 2, y: r.top + r.height / 2 });
}
/** One drawn in black alone, made for a light taskbar, would be lost on the dark menu: it is turned white. */
function isBlack(img) {
  const side = 16, g = Object.assign(document.createElement('canvas'), { width: side, height: side }).getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, side, side);
  const { data } = g.getImageData(0, 0, side, side);
  let filled = 0, bright = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 60) { filled++; bright += Math.max(data[i], data[i + 1], data[i + 2]); }
  return filled > 0 && bright / filled < 40;
}
function tileOf({ key }) {
  if (tiles.has(key)) return tiles.get(key);
  const b = document.createElement('button');
  b.dataset.key = key;
  b.setAttribute('role', 'menuitem');
  const img = Object.assign(document.createElement('img'), { alt: '', draggable: false });
  img.addEventListener('load', () => { img.classList.toggle('large', img.naturalWidth > 20); img.classList.toggle('black', isBlack(img)); });   // a small one stays sharp at its own size
  b.append(img, document.createElement('span'));
  b.addEventListener('click', () => click(b, 'left'));
  b.addEventListener('contextmenu', () => click(b, 'right'));
  tiles.set(key, b);
  return b;
}
function draw(icons) {
  if (!icons.length) { card.replaceChildren(Object.assign(document.createElement('p'), { textContent: 'No tray icons right now' })); return; }
  const parts = icons.map((icon) => {
    const b = tileOf(icon), img = b.querySelector('img'), url = `data:image/png;base64,${icon.png}`;
    if (img.src !== url) img.src = url;
    b.querySelector('span').textContent = icon.name.replace(/\./g, '.\u200b');
    b.title = icon.tip || icon.name;
    return b;
  });
  // Put in anew only when they changed: a press on one would be lost.
  if (parts.length !== card.children.length || parts.some((b, i) => card.children[i] !== b)) card.replaceChildren(...parts);
}
document.addEventListener('contextmenu', (event) => event.preventDefault());
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') { api.send('tray-close'); return; }
  const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 4, ArrowUp: -4 }[event.key];
  if (!step) return;
  event.preventDefault();
  const at = [...card.children].indexOf(document.activeElement);
  card.children[at < 0 ? 0 : Math.min(Math.max(at + step, 0), card.children.length - 1)]?.focus();
});
document.addEventListener('pointerdown', (event) => { if (!event.target.closest('#card')) api.send('tray-close'); });
api.listen('tray-icons', draw);
api.listen('tray-leave', () => document.body.classList.add('leaving'));
api.invoke('tray-hello').then((icons) => { if (icons?.length) draw(icons); });
