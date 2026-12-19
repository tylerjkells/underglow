// Underglow's own lyric styles, written for Underglow on LyricScene (lyricscene.js) like the others: Split-Flap, Orbit and Dot
// Matrix. Each wakes only as a line or a word is due, and every move is the browser's own animation.
import { LyricScene, ink, wrap, width, cssColor, chance } from './lyricscene.js';

const toward = (rgb, white) => rgb.map((v) => v + (1 - v) * white);

// ---- Split-Flap ----------------------------------------------------------------------------------------------------

const FLAP_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

/** A departures board: the line laid out in dark tiles, a letter a tile, a gap between words. As each word is sung its
 *  tiles flap through a few letters and land on its own, one after the other. The next line clears the board. */
export class SplitFlapScene extends LyricScene {
  board = null; boardLine = null; words = [];

  restyle() { this.board?.remove(); this.board = null; this.boardLine = null; }

  /** The tiles' size and how the line's words fill rows of them, the face made smaller until it takes 3 rows. */
  layout(line) {
    const room = Math.min(this.width - 24 * this.s, 470 * this.s);
    let size = 30 * this.s;
    for (;;) {
      const cell = { w: Math.round(size * 0.78), h: Math.round(size * 1.3), gap: Math.max(2, Math.round(size * 0.1)) };
      const columns = Math.max(4, Math.floor((room + cell.gap) / (cell.w + cell.gap)));
      const rows = [[]];
      let used = 0;
      const texts = line.words.map((w) => [...w.text.toUpperCase()].slice(0, columns));
      texts.forEach((letters, i) => {
        const need = used ? used + 1 + letters.length : letters.length;
        if (used && need > columns) { rows.push([]); used = 0; }
        rows[rows.length - 1].push({ index: i, at: used ? used + 1 : 0, letters });
        used = used ? used + 1 + letters.length : letters.length;
      });
      if (rows.length <= 3 || size <= 11 * this.s) return { size, cell, columns, rows };
      size *= 0.88;
    }
  }

  present(line, animated) {
    if (this.board) {
      const old = this.board;
      if (animated) {
        this.animate(old, [{ opacity: 1, transform: 'translateY(0)' }, { opacity: 0, transform: `translateY(${8 * this.s}px)` }], { duration: 0.22, easing: 'ease-in' })
          .finished.then(() => old.remove(), () => old.remove());
      } else old.remove();
    }
    this.board = null; this.boardLine = line; this.words = [];
    if (!line?.words.length) return;
    const { size, cell, rows } = this.layout(line);
    const widest = Math.max(...rows.map((r) => { const last = r[r.length - 1]; return last ? last.at + last.letters.length : 0; }));
    const w = widest * (cell.w + cell.gap) - cell.gap;
    const h = rows.length * (cell.h + cell.gap * 2) - cell.gap * 2;
    const board = this.block(w, h, this.width / 2, this.height * 0.5);
    const font = this.font(size);
    const letterColor = cssColor(toward(this.glow, 0.82));
    rows.forEach((row, r) => {
      const used = row.length ? row[row.length - 1].at + row[row.length - 1].letters.length : 0;
      const shift = ((widest - used) * (cell.w + cell.gap)) / 2;
      for (const word of row) {
        const tiles = word.letters.map((letter, k) => {
          const tile = document.createElement('div');
          Object.assign(tile.style, {
            position: 'absolute', left: `${shift + (word.at + k) * (cell.w + cell.gap)}px`, top: `${r * (cell.h + cell.gap * 2)}px`,
            width: `${cell.w}px`, height: `${cell.h}px`, overflow: 'hidden', borderRadius: `${Math.max(2, 3 * this.s)}px`,
            background: 'linear-gradient(180deg, #26262c 0 49.5%, #1b1b20 50.5% 100%)',
            boxShadow: `0 ${1.5 * this.s}px ${3 * this.s}px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,255,255,0.06)`,
          });
          // The letters it flaps through, top to bottom: blank, a few others, then its own.
          const seed = line.index * 101 + word.index * 13 + k * 7;
          const passes = 3 + Math.floor(chance(seed) * 4);
          const sequence = [' ', ...Array.from({ length: passes }, (_, j) => FLAP_LETTERS[Math.floor(chance(seed + j * 3.1) * FLAP_LETTERS.length)]), letter];
          const strip = document.createElement('div');
          Object.assign(strip.style, { position: 'absolute', left: '0', top: '0', width: '100%' });
          for (const c of sequence) {
            const face = document.createElement('div');
            face.textContent = c;
            Object.assign(face.style, { height: `${cell.h}px`, lineHeight: `${cell.h}px`, textAlign: 'center', font, color: letterColor, whiteSpace: 'pre' });
            strip.appendChild(face);
          }
          const hinge = document.createElement('div');
          Object.assign(hinge.style, { position: 'absolute', left: '0', right: '0', top: `${cell.h / 2 - 0.5}px`, height: '1px', background: 'rgba(0,0,0,0.7)' });
          tile.append(strip, hinge);
          board.appendChild(tile);
          return { tile, strip, steps: sequence.length - 1, h: cell.h };
        });
        this.words[word.index] = tiles;
      }
    });
    this.board = board;
    if (animated) this.animate(board, [{ opacity: 0 }, { opacity: 1 }], { duration: 0.16, delay: 0.08 });
  }

  sing(index, line, delay, animated) {
    if (line !== this.boardLine || !this.words[index]) return;
    this.words[index].forEach((t, k) => {
      const end = `translateY(${-t.steps * t.h}px)`;
      if (!animated) { t.strip.getAnimations().forEach((a) => a.cancel()); t.strip.style.transform = end; return; }
      // A flap a step: each letter shows a moment, then the next drops in.
      const frames = Array.from({ length: t.steps + 1 }, (_, j) => ({ transform: `translateY(${-j * t.h}px)`, offset: j / t.steps, easing: 'step-end' }));
      this.animate(t.strip, frames, { duration: 0.05 * t.steps + 0.02, delay: delay + k * 0.035 });
      // The tile nods as it lands.
      this.animate(t.tile, [{ transform: 'scaleY(1)' }, { transform: 'scaleY(0.94)', offset: 0.5 }, { transform: 'scaleY(1)' }],
        { duration: 0.12, delay: delay + k * 0.035 + 0.05 * t.steps, hold: false });
    });
  }
}

// ---- Orbit ---------------------------------------------------------------------------------------------------------

/** Points along the top of an ellipse (left to right, over the top), with the distance along it to each. */
function arcTable(cx, cy, rx, ry, from, to, steps = 120) {
  const table = [];
  let length = 0, last = null;
  for (let i = 0; i <= steps; i++) {
    const t = from + ((to - from) * i) / steps;
    const p = { x: cx + rx * Math.cos(t), y: cy + ry * Math.sin(t) };
    if (last) length += Math.hypot(p.x - last.x, p.y - last.y);
    table.push({ ...p, along: length });
    last = p;
  }
  return { table, length };
}
/** Where `along` falls on the arc, and the way it runs there (degrees). */
function onArc({ table }, along) {
  let i = 1;
  while (i < table.length - 1 && table[i].along < along) i++;
  const a = table[i - 1], b = table[i];
  const u = b.along > a.along ? Math.min(Math.max((along - a.along) / (b.along - a.along), 0), 1) : 0;
  return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI };
}

/** A ring round a small glowing world, seen from just above, and the line riding the top of it: each word swings
 *  into place along the ring as it's sung and the world brightens a moment. A long line takes two orbits. */
export class OrbitScene extends LyricScene {
  system = null; systemLine = null; words = []; world = null;

  restyle() { this.system?.remove(); this.system = null; this.systemLine = null; }

  present(line, animated) {
    if (this.system) {
      const old = this.system;
      if (animated) {
        this.animate(old, [{ opacity: 1, transform: 'rotate(0deg)' }, { opacity: 0, transform: 'rotate(-7deg)' }], { duration: 0.32, easing: 'ease-in' })
          .finished.then(() => old.remove(), () => old.remove());
      } else old.remove();
    }
    this.system = null; this.systemLine = line; this.words = []; this.world = null;
    if (!line?.words.length) return;
    const W = this.width, H = this.height, s = this.s;
    const cx = W / 2, cy = H * 0.64;
    const rx = Math.min(W * 0.38, 250 * s), ry = rx * 0.28;
    // The words' orbits: outside the ring, the first row the outer one. Only the top of each, where words stand
    // nearly upright, is used.
    const span = [Math.PI + 0.62, 2 * Math.PI - 0.62];
    let size = 30 * s, rows, css, metrics, rowGap, arcs;
    for (;;) {
      css = this.font(size);
      metrics = this.metrics(size);
      rowGap = (metrics.ascent + metrics.descent) * 1.05;
      const inner = arcTable(cx, cy, rx + rowGap * 0.75, ry + rowGap * 0.75, ...span);
      const set = wrap(line.words.map((w) => w.text), css, inner.length * 0.96);
      rows = set;
      if (set.rows.length <= 2 || size <= 10 * s) break;
      size *= 0.88;
    }
    const count = rows.rows.length;
    arcs = Array.from({ length: count }, (_, r) => {
      const out = rowGap * (0.75 + (count - 1 - r));
      return arcTable(cx, cy, rx + out, ry + out, ...span);
    });
    const system = this.block(W, H, W / 2, H / 2);
    system.style.transformOrigin = `${cx}px ${cy}px`;
    const color = line.index % 2 === 0 ? this.glow : this.secondGlow;
    // The ring and the world.
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('width', W); svg.setAttribute('height', H);
    Object.assign(svg.style, { position: 'absolute', left: '0', top: '0', overflow: 'visible' });
    const ring = document.createElementNS(ns, 'ellipse');
    for (const [k, v] of [['cx', cx], ['cy', cy], ['rx', rx], ['ry', ry], ['fill', 'none'], ['stroke', cssColor(color, 0.7)], ['stroke-width', 1.4 * s]]) ring.setAttribute(k, v);
    ring.style.filter = `drop-shadow(0 0 ${4 * s}px ${cssColor(color, 0.9)})`;
    const faint = ring.cloneNode();
    faint.setAttribute('rx', rx * 1.18); faint.setAttribute('ry', ry * 1.18);
    faint.setAttribute('stroke', cssColor(color, 0.16)); faint.setAttribute('stroke-dasharray', `${2 * s} ${6 * s}`);
    faint.style.filter = '';
    svg.append(faint, ring);
    system.appendChild(svg);
    const world = document.createElement('div');
    const r0 = Math.max(6, 11 * s);
    Object.assign(world.style, { position: 'absolute', left: `${cx - r0}px`, top: `${cy - r0}px`, width: `${r0 * 2}px`, height: `${r0 * 2}px`, borderRadius: '50%',
      background: `radial-gradient(circle at 35% 30%, #fff, ${cssColor(toward(color, 0.3))} 45%, ${cssColor(color, 0.6)})`,
      boxShadow: `0 0 ${14 * s}px ${cssColor(color, 0.8)}, 0 0 ${40 * s}px ${cssColor(color, 0.35)}` });
    system.appendChild(world);
    this.world = world;
    // The words, each where it rides.
    const fill = cssColor(toward(color, 0.75));
    const glows = [{ color: cssColor(color, 0.6), radius: 8 * s }];
    const used = rows.rows;
    line.words.forEach((word, i) => {
      const place = rows.places[i];
      const arc = arcs[place.row];
      const start = (arc.length - used[place.row]) / 2;
      const middle = start + place.x + place.width / 2;
      const picture = ink(word.text, css, fill, { glows });
      const el = picture.el;
      el.style.position = 'absolute'; el.style.left = '0'; el.style.top = '0'; el.style.transformOrigin = '50% 50%';
      const at = (along) => { const p = onArc(arc, along); return `translate(${p.x - picture.w / 2}px, ${p.y - picture.h / 2}px) rotate(${p.angle}deg)`; };
      el.style.transform = at(middle);
      el.style.opacity = '0';
      system.appendChild(el);
      this.words[i] = { el, at, middle, from: Math.min(middle + 90 * s, arc.length + 40 * s) };
    });
    this.system = system;
    if (animated) this.animate(system, [{ opacity: 0, transform: 'rotate(6deg)' }, { opacity: 1, transform: 'rotate(0deg)' }], { duration: 0.4, delay: 0.1, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
  }

  sing(index, line, delay, animated) {
    const word = line === this.systemLine && this.words[index];
    if (!word) return;
    const { el, at, middle, from } = word;
    if (!animated) { el.getAnimations().forEach((a) => a.cancel()); el.style.opacity = '1'; el.style.transform = at(middle); return; }
    // Along the ring, not across it: a few points on the way.
    const frames = [0, 0.25, 0.5, 0.75, 1].map((u) => ({ transform: at(from + (middle - from) * u), opacity: Math.min(1, u * 2.2), offset: u }));
    this.animate(el, frames, { duration: 0.5, delay, easing: 'cubic-bezier(0.15, 0.7, 0.25, 1)' });
    if (this.world) this.animate(this.world, [{ transform: 'scale(1)' }, { transform: 'scale(1.35)', offset: 0.3 }, { transform: 'scale(1)' }], { duration: 0.45, delay: delay + 0.2, hold: false });
  }
}

// ---- Dot Matrix ----------------------------------------------------------------------------------------------------

const scratch = document.createElement('canvas');
const scratchPen = scratch.getContext('2d', { willReadFrequently: true });

/** A word's letters as a grid of lit cells: drawn small, a lamp a pixel, a lamp's gap between letters, then read
 *  back. `baseline`: how far down the grid the letters stand. */
function cellsOf(text, font, rows, baseline) {
  const spaced = (pen) => { pen.font = font; pen.letterSpacing = '1px'; pen.textBaseline = 'alphabetic'; };
  spaced(scratchPen);
  const columns = Math.max(1, Math.ceil(scratchPen.measureText(text).width) + 1);
  scratch.width = columns; scratch.height = rows;
  spaced(scratchPen);
  scratchPen.fillStyle = '#fff';
  scratchPen.fillText(text, 0, baseline);
  const data = scratchPen.getImageData(0, 0, columns, rows).data;
  const lit = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < columns; x++) if (data[(y * columns + x) * 4 + 3] > 110) lit.push([x, y]);
  return { columns, lit };
}

/** Dots drawn into a canvas `columns` × `rows` cells, `pitch` apart. */
function dots(columns, rows, pitch, cells, paint, glow) {
  const scale = Math.min(window.devicePixelRatio || 1, 2);
  const reach = glow ? Math.ceil(pitch * 1.5) : 0;
  const w = columns * pitch + reach * 2, h = rows * pitch + reach * 2;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(w * scale); canvas.height = Math.ceil(h * scale);
  canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
  const g = canvas.getContext('2d');
  g.scale(scale, scale);
  g.fillStyle = paint;
  if (glow) { g.shadowColor = glow; g.shadowBlur = pitch * 1.6 * scale; }
  const r = pitch * 0.36;
  g.beginPath();
  for (const [x, y] of cells) { g.moveTo(reach + (x + 0.5) * pitch + r, reach + (y + 0.5) * pitch); g.arc(reach + (x + 0.5) * pitch, reach + (y + 0.5) * pitch, r, 0, Math.PI * 2); }
  g.fill();
  return { el: canvas, reach, w, h };
}

/** A sign of little lamps: the line set out on a dark panel of dots, each word's lamps lighting column by column as
 *  it's sung, in the song's color. The next line rolls up from below. */
export class DotMatrixScene extends LyricScene {
  sign = null; signLine = null; words = [];

  restyle() { this.sign?.remove(); this.sign = null; this.signLine = null; }

  present(line, animated) {
    if (this.sign) {
      const old = this.sign;
      if (animated) {
        const lift = -12 * this.s;
        this.animate(old, [{ opacity: 1, transform: 'translateY(0)' }, { opacity: 0, transform: `translateY(${lift}px)` }], { duration: 0.2, easing: 'steps(4, end)' })
          .finished.then(() => old.remove(), () => old.remove());
      } else old.remove();
    }
    this.sign = null; this.signLine = line; this.words = [];
    if (!line?.words.length) return;
    const room = Math.min(this.width - 24 * this.s, 470 * this.s);
    // Capitals about 8 lamps tall, a lamp a pixel, as a sign's are. The lamps come closer only when the line needs
    // more than 3 rows.
    const font = this.font(11);
    scratchPen.font = font;
    const capitals = Math.round(scratchPen.measureText('H').actualBoundingBoxAscent);
    const rowsTall = capitals + 2;
    const texts = line.words.map((w) => w.text.toUpperCase());
    let pitch = 3.9 * this.s, set;
    for (;;) {
      set = wrap(texts, font, room / pitch, 1, Math.ceil(width(' ', font)) + 2);
      if (set.rows.length <= 3 || pitch <= 1.6 * this.s) break;
      pitch *= 0.9;
    }
    const lineRows = rowsTall + 3;
    const widest = Math.ceil(Math.max(...set.rows)) + 4;
    const columns = Math.max(widest, Math.min(Math.floor(room / pitch), widest + 24));
    const rows = set.rows.length * lineRows + 2;
    const panelW = columns * pitch, panelH = rows * pitch;
    const sign = this.block(panelW, panelH, this.width / 2, this.height * 0.5);
    // The panel: every lamp, dark.
    const all = [];
    for (let y = 0; y < rows; y++) for (let x = 0; x < columns; x++) all.push([x, y]);
    const panel = dots(columns, rows, pitch, all, 'rgba(255,255,255,0.07)');
    Object.assign(panel.el.style, { position: 'absolute', left: '0', top: '0' });
    sign.appendChild(panel.el);
    const color = line.index % 2 === 0 ? this.glow : this.secondGlow;
    const lamp = cssColor(toward(color, 0.45)), halo = cssColor(color, 0.85);
    line.words.forEach((word, i) => {
      const place = set.places[i];
      const rowWidth = Math.ceil(set.rows[place.row]);
      const left = Math.floor((columns - rowWidth) / 2 + place.x);
      const top = 1 + place.row * lineRows + 1;
      const shape = cellsOf(texts[i], font, rowsTall, capitals + 1);
      const lit = dots(shape.columns, rowsTall, pitch, shape.lit, lamp, halo);
      Object.assign(lit.el.style, { position: 'absolute', left: `${left * pitch - lit.reach}px`, top: `${top * pitch - lit.reach}px`, opacity: '0' });
      sign.appendChild(lit.el);
      this.words[i] = { el: lit.el, columns: shape.columns };
    });
    this.sign = sign;
    if (animated) this.animate(sign, [{ opacity: 0, transform: `translateY(${12 * this.s}px)` }, { opacity: 1, transform: 'translateY(0)' }], { duration: 0.2, delay: 0.1, easing: 'steps(4, end)' });
  }

  sing(index, line, delay, animated) {
    const word = line === this.signLine && this.words[index];
    if (!word) return;
    const { el, columns } = word;
    if (!animated) { el.getAnimations().forEach((a) => a.cancel()); el.style.opacity = '1'; el.style.clipPath = 'none'; return; }
    // Column by column, left to right.
    this.animate(el, [{ opacity: 1, clipPath: 'inset(0 100% 0 0)' }, { opacity: 1, clipPath: 'inset(0 0% 0 0)' }],
      { duration: Math.min(0.06 + columns * 0.006, 0.3), delay, easing: `steps(${Math.max(2, Math.min(columns, 24))}, end)` });
  }
}

export const UNDERGLOW_SCENES = { 'split-flap': SplitFlapScene, orbit: OrbitScene, 'dot-matrix': DotMatrixScene };
