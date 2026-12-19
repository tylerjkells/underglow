// The stickers on one part of iBaila — the player, the clock, the playlist — drawn over its page (StickerOverlay.swift on
// the Mac). Only a sticker itself takes the pointer, where its picture is solid; everything around it works as before.
// Right on the desktop (his ask, 2026-10-23): a sticker dragged moves, out of its part and onto another one too (main
// stickers.js carries it over the desktop); clicked, it shows its corner dot, which turns and resizes it; the wheel over it
// resizes it (Alt turns it); right-click for Bring to Front, Delete and Add.
const api = window.ibaila;
const DOT = 14;
const SMALLEST = 0.03, BIGGEST = 0.9;

export function mountStickers(spot) {
  const layer = document.createElement('div');
  layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483000;overflow:visible';
  document.body.appendChild(layer);
  const ring = document.createElement('div');
  ring.style.cssText = 'position:absolute;border:1.5px dashed var(--sticker-accent,#4cc2ff);border-radius:8px;display:none;pointer-events:none';
  const dot = document.createElement('div');
  dot.style.cssText = `position:absolute;width:${DOT}px;height:${DOT}px;margin:${-DOT / 2}px 0 0 ${-DOT / 2}px;border-radius:50%;background:#fff;
    box-shadow:0 0 0 2.5px var(--sticker-accent,#4cc2ff),0 1px 3px rgba(0,0,0,.4);display:none;pointer-events:none`;
  layer.append(ring, dot);

  let items = [], selected = null;
  const shown = new Map(); // id → { img, alpha: Uint8Array(40*40) }
  let grab = null;         // what the pointer holds: { kind: 'move'|'turn', start, ... }
  let away = null;         // carried out of this window

  const W = () => window.innerWidth, H = () => window.innerHeight;
  const mine = () => items.filter((s) => s.spot === spot);
  const extent = (s) => { const long = s.size * W(); return s.aspect >= 1 ? [long, long / s.aspect] : [long * s.aspect, long]; };
  const middle = (s) => [s.x * W(), s.y * H()];

  /** Where the picture is solid, on a 40×40 grid, to tell what a click lands on. */
  function alphaOf(img) {
    const c = document.createElement('canvas');
    c.width = c.height = 40;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, 40, 40);
    const data = ctx.getImageData(0, 0, 40, 40).data;
    const alpha = new Uint8Array(1600);
    for (let i = 0; i < 1600; i++) alpha[i] = data[i * 4 + 3];
    return alpha;
  }

  function draw() {
    const now = mine();
    const ids = new Set(now.map((s) => s.id));
    for (const [id, entry] of shown) if (!ids.has(id)) { entry.img.remove(); shown.delete(id); }
    now.forEach((s, order) => {
      let entry = shown.get(s.id);
      if (!entry) {
        const img = new Image();
        img.draggable = false;
        img.style.cssText = 'position:absolute;pointer-events:none;transform-origin:50% 50%;filter:drop-shadow(0 0 0 transparent)';
        entry = { img, alpha: null };
        img.onload = () => { entry.alpha = alphaOf(img); };
        img.src = `ibaila://app/sticker/${encodeURIComponent(s.file)}`;
        shown.set(s.id, entry);
        layer.insertBefore(img, ring);
      }
      const [w, h] = extent(s), [x, y] = middle(s);
      Object.assign(entry.img.style, { left: `${x - w / 2}px`, top: `${y - h / 2}px`, width: `${w}px`, height: `${h}px`,
        transform: `rotate(${s.angle}rad)`, zIndex: String(order), display: s.id === away ? 'none' : '' });
    });
    const picked = now.find((s) => s.id === selected && s.id !== away);
    if (picked) {
      const [w, h] = extent(picked), [x, y] = middle(picked);
      Object.assign(ring.style, { display: '', left: `${x - w / 2 - 5}px`, top: `${y - h / 2 - 5}px`, width: `${w + 10}px`, height: `${h + 10}px`,
        transform: `rotate(${picked.angle}rad)`, zIndex: String(now.length + 1) });
      const [hx, hy] = handle(picked);
      Object.assign(dot.style, { display: '', left: `${hx}px`, top: `${hy}px`, zIndex: String(now.length + 2) });
    } else { ring.style.display = 'none'; dot.style.display = 'none'; }
  }

  /** The bottom-right corner's dot, turned with the sticker. */
  function handle(s) {
    const [w, h] = extent(s), [x, y] = middle(s);
    const dx = w / 2 + 3, dy = h / 2 + 3;
    return [x + dx * Math.cos(s.angle) - dy * Math.sin(s.angle), y + dx * Math.sin(s.angle) + dy * Math.cos(s.angle)];
  }

  const onDot = (px, py) => {
    const s = mine().find((i) => i.id === selected);
    if (!s) return false;
    const [hx, hy] = handle(s);
    return Math.hypot(px - hx, py - hy) <= DOT;
  };

  /** The topmost sticker solid at (`px`, `py`). */
  function stickerAt(px, py) {
    const list = mine();
    for (let i = list.length - 1; i >= 0; i--) {
      const s = list[i], alpha = shown.get(s.id)?.alpha;
      if (!alpha || s.id === away) continue;
      const [w, h] = extent(s), [x, y] = middle(s);
      const dx = px - x, dy = py - y, a = -s.angle;
      const lx = dx * Math.cos(a) - dy * Math.sin(a), ly = dx * Math.sin(a) + dy * Math.cos(a);
      const u = lx / w + 0.5, v = ly / h + 0.5;
      if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
      const cx = Math.floor(u * 40), cy = Math.floor(v * 40);
      for (let yy = Math.max(0, cy - 1); yy <= Math.min(39, cy + 1); yy++)
        for (let xx = Math.max(0, cx - 1); xx <= Math.min(39, cx + 1); xx++) if (alpha[yy * 40 + xx] > 40) return s;
    }
    return null;
  }

  const update = (s) => {
    const index = items.findIndex((i) => i.id === s.id);
    if (index >= 0) items[index] = s;
    draw();
  };
  let sending = null;
  const send = (s) => { clearTimeout(sending); sending = setTimeout(() => api.send('stickers-update', s), 120); };

  // Before the page's own handlers (the clock's and the player's drags): a press on a sticker is the sticker's.
  window.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    const px = event.clientX, py = event.clientY;
    const turning = onDot(px, py);
    const s = turning ? mine().find((i) => i.id === selected) : stickerAt(px, py);
    if (!s) { if (selected) api.send('stickers-select', null); return; }
    event.preventDefault();
    event.stopImmediatePropagation();
    document.documentElement.setPointerCapture?.(event.pointerId);
    if (turning) {
      const [w, h] = extent(s), [x, y] = middle(s), [hx, hy] = handle(s);
      grab = { kind: 'turn', start: { ...s }, distance: Math.hypot(hx - x, hy - y), corner: Math.atan2(h / 2 + 3, w / 2 + 3) };
    } else {
      grab = { kind: 'move', start: { ...s }, from: [px, py] };
      if (selected !== s.id) { selected = s.id; api.send('stickers-select', s.id); }
    }
    draw();
  }, true);

  window.addEventListener('pointermove', (event) => {
    if (!grab) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const px = event.clientX, py = event.clientY;
    const s = { ...grab.start };
    if (grab.kind === 'turn') {
      const [x, y] = middle(s);
      const distance = Math.hypot(px - x, py - y);
      if (grab.distance < 1 || distance < 4) return;
      s.angle = Math.atan2(py - y, px - x) - grab.corner;
      s.size = Math.min(BIGGEST, Math.max(SMALLEST, grab.start.size * distance / grab.distance));
      update(s);
      return;
    }
    s.x = grab.start.x + (px - grab.from[0]) / W();
    s.y = grab.start.y + (py - grab.from[1]) / H();
    const outside = px < 0 || py < 0 || px > W() || py > H();
    if (outside) {
      // Off this part: carried over the desktop by a window of its own.
      away = s.id;
      const [w, h] = extent(grab.start);
      const [mx, my] = middle(s);
      api.send('stickers-carry', { id: s.id, x: window.screenX + mx, y: window.screenY + my, width: w, height: h, angle: s.angle });
      grab.carried = { x: window.screenX + mx, y: window.screenY + my, width: w };
    } else if (away) {
      away = null;
      grab.carried = null;
      api.send('stickers-drop', { id: null });
    }
    update(s);
  }, true);

  window.addEventListener('pointerup', async (event) => {
    if (!grab) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const held = grab;
    grab = null;
    const now = items.find((i) => i.id === held.start.id);
    if (held.carried) {
      const stuck = await api.invoke('stickers-drop', { id: held.start.id, ...held.carried });
      away = null;
      if (!stuck) update(held.start);
      return;
    }
    if (now) api.send('stickers-update', now);
  }, true);

  window.addEventListener('contextmenu', (event) => {
    const s = stickerAt(event.clientX, event.clientY);
    if (!s) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    api.send('stickers-select', s.id);
    api.send('stickers-menu', s.id);
  }, true);

  window.addEventListener('wheel', (event) => {
    const s = stickerAt(event.clientX, event.clientY) || (onDot(event.clientX, event.clientY) && mine().find((i) => i.id === selected));
    if (!s) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const next = { ...s };
    if (event.altKey) next.angle += event.deltaY * 0.004;
    else next.size = Math.min(BIGGEST, Math.max(SMALLEST, s.size * Math.exp(-event.deltaY * 0.0015)));
    update(next);
    send(next);
  }, { capture: true, passive: false });

  window.addEventListener('resize', draw);
  api.listen('stickers', (state) => { items = state.items || []; selected = state.selected ?? null; if (!grab) draw(); });
  api.invoke('stickers-get').then((state) => { items = state.items || []; selected = state.selected ?? null; draw(); });

  return {
    /** Whether a sticker, or the picked one's dot, is under (`x`, `y`): the part's window must take the click there. */
    at: (x, y) => Boolean(grab) || onDot(x, y) || Boolean(stickerAt(x, y)),
  };
}
