// What every lyric style but the fisheye shares (LyricScene.swift): it follows the song line by line and word by word,
// and wakes only as a line or a word is due — everything that moves is handed to the browser's own animations (Web
// Animations on opacity and transforms, which run off the page's thread), never redrawn by us frame by frame. A style
// says what a line looks like (present) and how a word comes in (sing); this does the rest: which line is sung now,
// catching up after a jump, holding still while the song is paused, and the song's name before the first line and
// through long breaks.
import { faceCSS, metricsOf, matchedSize } from './wordblock.js';
import { hsbToRgb } from '../light/engine.js';
import { InterludeMark } from './interlude.js';
import { stepped } from './pace.js';

export const LEAD = 0.1;     // words start coming in this much before they're sung
export const AHEAD = 0.25;   // how long before its moment a word is handed to the browser's animations
const SLACK = 1.5;           // a step back this small is the clock being corrected, not a jump
const TITLE_TIME = 3;        // how long the song's name stands at the start before the note takes its place

export const cssColor = (rgb, a = 1) => `rgba(${rgb.map((v) => Math.round(v * 255)).join(', ')}, ${a})`;

/** A number 0..<1 that's always the same for `seed`. */
export function chance(seed) {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/** The easing of a spring (SwiftUI's .spring(response, dampingFraction)) sampled into a CSS linear(), and how long
 *  it takes to settle. */
export function spring(response = 0.6, damping = 0.86) {
  const w = (2 * Math.PI) / response, z = damping, wd = w * Math.sqrt(1 - z * z);
  const at = (t) => 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + (z * w / wd) * Math.sin(wd * t));
  let settle = 0.1;
  while (settle < 3 && Math.abs(1 - at(settle)) > 0.001) settle += 0.02;
  const points = Array.from({ length: 41 }, (_, i) => at((i / 40) * settle).toFixed(4));
  return { easing: `linear(${points.join(', ')})`, duration: settle };
}

// ---- setting type ----

const pen = document.createElement('canvas').getContext('2d');

export function width(text, font, kern = 0) {
  pen.font = font;
  pen.letterSpacing = `${kern}px`;
  return pen.measureText(text).width;
}

/** Words drawn once into a canvas, with any glow baked in, so nothing is blurred or shadowed while it moves. `font`
 *  is a CSS font; sizes in CSS pixels. Returns the canvas, its size and the margin round the letters. */
export function ink(text, font, color, { stroke = 0, glows = [], blur = 0, kern = 0, margin, detail = 1 } = {}) {
  pen.font = font;
  pen.letterSpacing = `${kern}px`;
  const m = pen.measureText(text);
  const ascent = m.fontBoundingBoxAscent, descent = m.fontBoundingBoxDescent;
  const size = parseFloat(font.match(/([\d.]+)px/)?.[1] || '20');
  const reach = Math.max(0, ...glows.map((g) => g.radius), blur) * 1.6 + stroke;
  const pad = Math.ceil(margin ?? Math.max(reach, 0.12 * size));
  const w = Math.ceil(m.width + 2 * pad), h = Math.ceil(ascent + descent + 2 * pad);
  const scale = Math.min(window.devicePixelRatio || 1, 2) * detail;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(w * scale)); canvas.height = Math.max(1, Math.ceil(h * scale));
  canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
  const g = canvas.getContext('2d');
  g.scale(scale, scale);
  g.font = font;
  g.letterSpacing = `${kern}px`;
  g.textBaseline = 'alphabetic';
  const x = pad, y = pad + ascent;
  const away = w * 4;
  const letters = (dx, paint) => {
    if (stroke > 0) { g.lineWidth = stroke; g.lineJoin = 'round'; g.strokeStyle = paint; g.strokeText(text, x + dx, y); }
    else { g.fillStyle = paint; g.fillText(text, x + dx, y); }
  };
  // Each glow is the shadow of letters set far off the canvas, so only the glow lands on it. Shadows are in pixels.
  for (const glow of glows) {
    g.save();
    g.shadowColor = glow.color; g.shadowBlur = glow.radius * scale; g.shadowOffsetX = -away * scale;
    letters(away, glow.color);
    g.restore();
  }
  if (blur > 0) {
    g.shadowColor = color; g.shadowBlur = blur * scale; g.shadowOffsetX = -away * scale;
    letters(away, color);
  } else letters(0, color);
  return { el: canvas, w, h, pad };
}

/** Where each word goes when the words wrap within `room`: its row, how far across it starts and its width; and
 *  each row's width. */
export function wrap(words, font, room, kern = 0, space = null) {
  const gap = space ?? width(' ', font, kern) + kern;
  const places = [];
  const rows = [0];
  for (const word of words) {
    const length = width(word, font, kern);
    let used = rows[rows.length - 1];
    if (used > 0 && used + gap + length > room) { rows.push(0); used = 0; }
    const x = used > 0 ? used + gap : 0;
    places.push({ row: rows.length - 1, x, width: length });
    rows[rows.length - 1] = x + length;
  }
  return { places, rows };
}

// ---- the scene ----

export class LyricScene {
  lines = [];
  s = 1;
  face = null;
  colors = null;
  song = null;
  clock = null;
  isSeen = true;
  shown = null;     // the line on the stage: an index of lines, -1 for the song's name, null for nothing yet
  sung = -1;        // its words come in so far
  frozen = false;
  alarm = 0;
  paused = false;   // the note is up for a break
  // The adlibs sung round the lines — "(yeah)", "(uh)", kept out of the lines' words — in the order they're sung; each
  // drifts up beside the words as it is, as the fisheye's do (wordblock.js drift). Every style has them (his ask,
  // 2026-11-17: the fisheye threw them, the Lyrical looks didn't).
  adlibs = [];
  nextAdlib = 0;
  adlibSide = 1;     // the side the last adlib rose on: they take turns

  constructor(host) {
    this.host = host;
    host.innerHTML = '';
    this.stage = document.createElement('div');
    this.stage.className = 'scene';
    Object.assign(this.stage.style, { position: 'absolute', inset: '0', overflow: 'hidden', pointerEvents: 'none' });
    host.appendChild(this.stage);
    // Through a break in the singing, in the words' place.
    this.interlude = new InterludeMark(this.stage);
    this.watch = new ResizeObserver(() => {
      const size = `${host.clientWidth}x${host.clientHeight}`;
      if (size === this.seenSize) return;
      this.seenSize = size;
      if (this.song && host.clientWidth > 0) { this.rebuild(); this.schedule(); }
    });
    this.watch.observe(host);
  }

  get width() { return this.host.clientWidth; }
  get height() { return this.host.clientHeight; }

  // ---- for the styles ----

  present(line, animated) {}
  sing(index, line, delay, animated) {}
  restyle() {}

  /** Where the note stands through a break, `size` big ({ w, h }), the stage emptied for it: in the words' middle, as
   *  most styles have it; a style keeping its other lines in sight makes room for it among them. `ahead`: before the
   *  first line. */
  interludeSpot(size, ahead, animated) { return { x: this.width / 2, y: this.height * 0.5 }; }

  /** Where the words stand on the stage, for an adlib to rise just beside them: their left and right edges and their
   *  middle's height — measured as they're seen now, every piece of a word on the stage that shows (his ask,
   *  2026-11-17: "daha akıllı hesaplamak mümkün değil mi, hepsinde yazılar nerdeymiş"). The note, the adlibs and
   *  anything as big as the stage (a background, a whole frame) don't count. A style drawing its words where no piece
   *  shows them (Rain's, on the GPU) says where they are itself; with none up, null. */
  wordsSpan() {
    const room = this.stage.getBoundingClientRect();
    if (!room.width) return null;
    let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
    const shows = (el) => {
      for (let e = el; e && e !== this.stage; e = e.parentElement) {
        const style = getComputedStyle(e);
        if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) < 0.05) return false;
      }
      return true;
    };
    for (const el of this.stage.querySelectorAll('*')) {
      if (el.children.length || el.dataset.adlib != null || this.interlude.el?.contains(el)) continue;
      const box = el.getBoundingClientRect();
      if (box.width < 2 || box.height < 2 || box.width >= room.width * 0.9 || box.height >= room.height * 0.6) continue;
      if (box.right < room.left || box.left > room.right || box.bottom < room.top || box.top > room.bottom) continue;
      if (!shows(el)) continue;
      left = Math.min(left, Math.max(box.left, room.left)); right = Math.max(right, Math.min(box.right, room.right));
      top = Math.min(top, Math.max(box.top, room.top)); bottom = Math.max(bottom, Math.min(box.bottom, room.bottom));
    }
    if (left === Infinity) return null;
    // Seen on screen, laid out on the stage: the stage may be drawn smaller or larger than it's laid out (a chooser's
    // small screens).
    const k = this.stage.offsetWidth ? room.width / this.stage.offsetWidth : 1;
    return { left: (left - room.left) / k, right: (right - room.left) / k, middle: ((top + bottom) / 2 - room.top) / k };
  }

  /** The style shows the song's name before the singing begins (for its first seconds, then the note). One that
   *  doesn't has the note from the start. */
  get showsTitle() { return true; }

  /** The face at `size`, matched to the standard's capitals, as a CSS font. */
  font(size) { return faceCSS(this.face, matchedSize(this.face, size)); }
  metrics(size) { return metricsOf(this.face, matchedSize(this.face, size)); }

  /** Animates `el` through `frames` from `delay` seconds now, holding the first frame until then (unless `hold` is
   *  false); the element is left at the last frame, so once done, and set with no animation, it simply stands there. */
  animate(el, frames, { duration, delay = 0, easing = 'ease-out', hold = true } = {}) {
    const animation = stepped(el, frames, { duration: duration * 1000, delay: delay * 1000, easing, fill: hold ? 'backwards' : 'none' });
    const last = frames[frames.length - 1];
    for (const key of Object.keys(last)) if (key !== 'offset' && key !== 'easing' && key !== 'composite') el.style[key] = last[key];
    if (this.frozen) animation.pause();
    return animation;
  }

  /** Fades `el` out and takes it off the stage once gone. */
  fadeAway(el, duration, delay = 0) {
    const from = getComputedStyle(el).opacity;
    el.getAnimations().forEach((a) => { if (a.effect?.getKeyframes().some((k) => 'opacity' in k)) a.cancel(); });
    this.animate(el, [{ opacity: from }, { opacity: 0 }], { duration, delay, easing: 'ease-in' }).finished
      .then(() => el.remove(), () => el.remove());
  }

  /** The song's main color made bright enough to glow, and its second; white for grey artwork. */
  get glow() {
    const c = this.colors?.primary;
    return c ? hsbToRgb({ hue: c.hue, saturation: Math.min(c.saturation, 0.85), brightness: 1 }) : [1, 1, 1];
  }
  get secondGlow() {
    const c = this.colors?.secondary;
    return c ? hsbToRgb({ hue: c.hue, saturation: Math.min(Math.max(c.saturation, 0.35), 0.85), brightness: 1 }) : [0.8, 0.8, 0.8];
  }

  /** A line's words set in centered rows `room` wide, the face at `size` made smaller until the line takes `most`
   *  rows at most: where each word's letters stand in the block (their top left), and the block's size. */
  centered(line, room, size, most, { leading = 1.1, kern = 0, font = (z) => this.font(z), metrics = (z) => this.metrics(z) } = {}) {
    let css = font(size), set = wrap(line.words.map((w) => w.text), css, room, kern);
    while (set.rows.length > most && size > 9 * this.s) {
      size *= 0.9;
      css = font(size);
      set = wrap(line.words.map((w) => w.text), css, room, kern);
    }
    const m = metrics(size);
    const row = Math.ceil((m.ascent + m.descent) * leading);
    const spots = set.places.map((p) => ({ x: (room - set.rows[p.row]) / 2 + p.x, y: p.row * row }));
    return { css, size, spots, width: room, height: set.rows.length * row, row, letters: m.ascent + m.descent };
  }

  /** Puts a picture with its letters' top left at `spot`, centered down a row `row` tall. */
  place(picture, spot, row, letters) {
    const el = picture.el;
    el.style.position = 'absolute';
    el.style.left = `${spot.x - picture.pad}px`;
    el.style.top = `${spot.y + ((row ?? letters) - letters) / 2 - picture.pad}px`;
    return el;
  }

  /** A block on the stage, `w` × `h`, its middle at (x, y). */
  block(w, h, x, y) {
    const el = document.createElement('div');
    Object.assign(el.style, { position: 'absolute', width: `${w}px`, height: `${h}px`, left: `${x - w / 2}px`, top: `${y - h / 2}px` });
    this.stage.appendChild(el);
    return el;
  }

  // ---- following the song ----

  show(song, { clock, isSeen, colors, face, scale }) {
    let redo = false;
    const colorsChanged = JSON.stringify(colors) !== JSON.stringify(this.colors);
    if (face !== this.face || colorsChanged || scale !== this.s) {
      this.face = face; this.colors = colors; this.s = scale;
      this.restyle();
      redo = true;
    }
    if (song?.id !== this.song?.id || song?.lyrics !== this.song?.lyrics) {
      this.song = song;
      this.lines = LyricScene.linesOf(song);
      this.adlibs = (song?.lyrics?.lines || []).flatMap((l) => l.adlibs || []).sort((a, b) => a.start - b.start);
      redo = true;
    }
    const clockChanged = JSON.stringify(clock) !== JSON.stringify(this.clock);
    this.clock = clock;
    if (isSeen !== this.isSeen) { this.isSeen = isSeen; redo = redo || isSeen; }
    this.freeze(!clock?.running);
    if (this.width > 0) {
      if (redo) this.rebuild();
      else if (clockChanged) this.catchUp();
    }
    this.schedule();
  }

  /** Nothing to show: the stage emptied, set again by the next show. */
  stop() {
    clearTimeout(this.alarm);
    this.interlude.hide(false);
    this.paused = false;
    this.restyle();
    this.shown = null;
    this.song = null;
  }

  /** An adlib rising beside the words: in the face picked, two fifths of the fisheye's type, in the song's second color,
   *  on the side the last one didn't take (the other when that side has no room), drifting up as it fades in and out —
   *  the fisheye's own (wordblock.js drift). */
  throwAdlib(adlib) {
    const el = document.createElement('div');
    el.textContent = adlib.text;
    el.dataset.adlib = '';
    Object.assign(el.style, { position: 'absolute', whiteSpace: 'nowrap', opacity: '0', zIndex: '20', pointerEvents: 'none',
      font: this.font(25.6 * this.s), color: cssColor(this.secondGlow), textShadow: '0 2px 8px rgba(0, 0, 0, 0.4)' });
    this.stage.appendChild(el);
    // Beside the words where they stand; with none up, a narrow column in the middle, so it stays near the middle.
    const row = this.wordsSpan() || { left: this.width * 0.3, right: this.width * 0.7, middle: this.height * 0.5 };
    const gap = (6 + Math.random() * 10) * this.s;
    const half = el.offsetWidth / 2, margin = 12 * this.s;
    const spot = (side) => (side > 0 ? row.right + gap + half : row.left - gap - half);
    const fits = (x) => x - half >= margin && x + half <= this.width - margin;
    this.adlibSide = -this.adlibSide;
    if (!fits(spot(this.adlibSide)) && fits(spot(-this.adlibSide))) this.adlibSide = -this.adlibSide;
    const x = Math.min(Math.max(spot(this.adlibSide), half + margin), Math.max(this.width - half - margin, half + margin));
    const y = row.middle + (Math.random() - 0.5) * 0.36 * 56 * this.s;
    Object.assign(el.style, { left: `${x - half}px`, top: `${y - el.offsetHeight / 2}px` });
    const life = Math.min(Math.max(adlib.end - adlib.start + 0.8, 1.2), 2);
    this.animate(el, [{ opacity: 0, translate: '0 0' }, { opacity: 0.72, offset: 0.1 }, { opacity: 0.72, offset: 0.6 },
      { opacity: 0, translate: `0 ${-26 * this.s}px` }], { duration: life, easing: 'ease-out' });
    setTimeout(() => el.remove(), life * 1000 + 100);
  }

  /** Another style takes the place. */
  destroy() {
    this.stop();
    this.watch.disconnect();
    this.stage.remove();
  }

  /** The song's timed lines with their words. */
  static linesOf(song) {
    return (song?.lyrics?.lines || []).filter((l) => l.words?.length && l.text?.trim())
      .map((l, index) => ({ index, words: l.words }));
  }

  get titleLine() {
    return { index: -1, words: (this.song?.title || '').split(/\s+/).filter(Boolean).map((text) => ({ text, start: 0, end: 0.3 })) };
  }
  lineFor(index) { return index >= 0 ? this.lines[index] : this.titleLine; }
  static start(line) { return line.words[0]?.start ?? 0; }
  static end(line) { return line.words[line.words.length - 1]?.end ?? LyricScene.start(line); }

  /** The stage's clock stops with the song, so a word on its way stops where it is, and goes on with it. */
  freeze(stop) {
    if (stop === this.frozen) return;
    this.frozen = stop;
    for (const a of this.stage.getAnimations({ subtree: true })) stop ? a.pause() : a.play();
  }

  /** A break: the note in the words' place — once the singing has begun, or before it, after the song's name has
   *  stood a while, with the first line still a way off (his ask, 2026-10-12: "şarkının başında neden müzik iconu
   *  çıkmıyor"). */
  isBreak(target, time) {
    if (target !== -1 || !this.lines.length) return false;
    const first = LyricScene.start(this.lines[0]);
    return time >= first || ((!this.showsTitle || time >= TITLE_TIME) && first - time >= 2.5);
  }

  /** The words gone for a break, and the note up in their place, counting down to the next line. */
  pause(now, animated) {
    this.paused = true;
    this.present(null, animated);
    this.sung = this.titleLine.words.length - 1;
    let last = -1;
    this.lines.forEach((l, i) => { if (LyricScene.start(l) <= now) last = i; });
    const next = last >= 0 ? (this.lines[last + 1] ? LyricScene.start(this.lines[last + 1]) : null)
      : (this.lines[0] ? LyricScene.start(this.lines[0]) : null);
    this.interlude.show({ now, next, size: 46 * this.s, color: 'rgb(250, 242, 230)', glow: cssColor(this.glow),
      animated, began: last >= 0 ? LyricScene.end(this.lines[last]) + 2.5 : null, frozen: this.frozen });
    const spot = this.interludeSpot(this.interlude.size, last < 0, animated);
    this.interlude.at(spot.x, spot.y);
  }

  get now() {
    if (!this.clock) return null;
    const at = performance.timeOrigin / 1000 + performance.now() / 1000;
    return (this.clock.running ? this.clock.seconds + (at - this.clock.at) : this.clock.seconds) + LEAD;
  }
  get isRunning() { return this.isSeen && Boolean(this.clock?.running) && this.width > 0; }

  /** The line being sung at `time`: its index, -1 before the first or through a long break (the song's name then). */
  lineAt(time) {
    let low = 0, high = this.lines.length;
    while (low < high) { const middle = (low + high) >> 1; if (LyricScene.start(this.lines[middle]) <= time) low = middle + 1; else high = middle; }
    const index = low - 1;
    if (index < 0) return -1;
    return this.resting(index, time) ? -1 : index;
  }

  resting(index, time) {
    const next = this.lines[index + 1] ? LyricScene.start(this.lines[index + 1]) : Infinity;
    const quiet = LyricScene.end(this.lines[index]) + 2.5;
    return time >= quiet && next - quiet > 3;
  }

  due(line, time) {
    if (line.index < 0) return line.words.length - 1;
    let last = -1;
    line.words.forEach((w, i) => { if (w.start <= time) last = i; });
    return last;
  }

  rebuild() {
    const now = this.now;
    if (!this.isSeen || now == null || this.width <= 0) return;
    this.nextAdlib = this.adlibs.findIndex((a) => a.start > now);
    if (this.nextAdlib < 0) this.nextAdlib = this.adlibs.length;
    const target = this.lineAt(now);
    this.shown = target;
    this.sung = -1;
    if (this.isBreak(target, now)) { this.pause(now, false); return; }
    this.paused = false;
    this.interlude.hide(false);
    const line = this.lineFor(target);
    this.present(line, false);
    const through = this.due(line, now);
    for (let word = 0; word <= through; word++) this.sing(word, line, 0, false);
    this.sung = through;
  }

  catchUp() {
    const now = this.now;
    if (!this.isSeen || now == null) return;
    if (this.shown == null) { this.rebuild(); return; }
    // Back in the song: the adlibs from there on come again. (Ahead, the ones passed are let go as they're met.)
    if (this.nextAdlib > 0 && this.adlibs[this.nextAdlib - 1]?.start > now + SLACK) {
      this.nextAdlib = this.adlibs.findIndex((a) => a.start > now);
      if (this.nextAdlib < 0) this.nextAdlib = this.adlibs.length;
    }
    const target = this.lineAt(now), shown = this.shown;
    if (target === shown && target === -1 && !this.paused && this.isBreak(target, now)) this.cut(target, now);
    else if (target === shown) {
      const line = this.lineFor(target);
      const through = this.due(line, now);
      if (through > this.sung) {
        if (through - this.sung <= 3) this.singThrough(through, line, now); else this.rebuild();
      } else if (through < this.sung && target >= 0 && line.words[Math.max(this.sung, 0)].start - now > SLACK) this.rebuild();
    } else if (target === shown + 1 || (target === -1 && shown >= 0)
      || (shown === -1 && target >= 0 && now - LyricScene.start(this.lines[target]) < 1)) this.cut(target, now);
    else this.rebuild();
  }

  cut(target, now) {
    this.shown = target;
    this.sung = -1;
    if (this.isBreak(target, now)) { this.pause(now, true); return; }
    this.paused = false;
    this.interlude.hide(true);
    const line = this.lineFor(target);
    this.present(line, true);
    if (target === -1) {
      line.words.forEach((_, word) => this.sing(word, line, 0.25 + word * 0.07, true));
      this.sung = line.words.length - 1;
    } else this.singThrough(this.due(line, now + AHEAD), line, now);
  }

  singThrough(through, line, now) {
    if (through <= this.sung) return;
    for (let word = this.sung + 1; word <= through; word++) this.sing(word, line, Math.max(line.words[word].start - now, 0), true);
    this.sung = through;
  }

  schedule() {
    clearTimeout(this.alarm);
    const now = this.now;
    if (!this.isRunning || now == null || this.shown == null) return;
    const next = [];
    if (this.shown >= 0) {
      const line = this.lines[this.shown];
      if (line.words[this.sung + 1]) next.push(line.words[this.sung + 1].start - AHEAD);
      const after = this.lines[this.shown + 1] ? LyricScene.start(this.lines[this.shown + 1]) : Infinity;
      const quiet = LyricScene.end(line) + 2.5;
      if (after - quiet > 3) next.push(quiet);
    }
    const coming = this.lines.findIndex((l) => LyricScene.start(l) > now);
    if (coming >= 0 && coming > this.shown) next.push(LyricScene.start(this.lines[coming]));
    // The song's name gives way to the note.
    if (this.shown === -1 && !this.paused && now < TITLE_TIME) next.push(TITLE_TIME);
    if (this.adlibs[this.nextAdlib]) next.push(this.adlibs[this.nextAdlib].start);
    if (!next.length) return;
    this.alarm = setTimeout(() => this.tick(), Math.max((Math.min(...next) - now) * 1000, 1));
  }

  tick() {
    const now = this.now;
    if (!this.isRunning || now == null || this.shown == null) return;
    const target = this.lineAt(now);
    // The adlibs due: each as it's sung; one passed by more than a moment (the page asleep, a jump) is let go.
    while (this.adlibs[this.nextAdlib] && this.adlibs[this.nextAdlib].start <= now) {
      if (now - this.adlibs[this.nextAdlib].start < 0.8) this.throwAdlib(this.adlibs[this.nextAdlib]);
      this.nextAdlib++;
    }
    if (target !== this.shown || (target === -1 && !this.paused && this.isBreak(target, now))) this.cut(target, now);
    else if (target >= 0) this.singThrough(this.due(this.lines[target], now + AHEAD), this.lines[target], now);
    this.schedule();
  }
}
