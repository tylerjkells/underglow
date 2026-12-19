// Life around the card of the song playing (PlayingAura.swift): a soft glow of the artwork's color breathing
// behind it, and small sparks drifting off its edges, rising and fading like embers. On every beat the glow
// flares and the sparks swell. As on the Mac, the glow is a picture drawn once with its blur baked in — a live
// blur(14px) filter was worked out again on every frame, and its layers drawn again on every flare — and all that moves
// is the compositor's, on the Mac's pace (pace.js): the breath 15 steps a second, the sparks and the flares 30. The page
// only listens for beats, 20 times a second, and only while the aura shows and can be seen.
import { BeatFollower, hsbToRgb } from '../light/engine.js';
import { pace, EASE_IN_OUT, there } from './pace.js';

export const MARGIN = 44;
const SPARKS = 26;
// How far round the glow's box its shadow and blur reach: the shadow's spread, and three times each blur's deviation.
const REACH = 12 + 3 * 22 + 3 * 14;
const css = (rgb, alpha = 1) => `rgba(${Math.round(rgb[0] * 255)}, ${Math.round(rgb[1] * 255)}, ${Math.round(rgb[2] * 255)}, ${alpha})`;
const random = (a, b) => a + Math.random() * (b - a);

export class Aura {
  active = false;
  resting = false;
  key = '';
  beat = new BeatFollower();
  wasKicking = false;
  timer = 0;
  runs = [];        // the breath and every spark's drift
  flaring = [];     // the flare on the latest beat
  dots = [];

  constructor(host, { meter, style }) {
    this.host = host;
    this.meter = meter;   // () => latest { punch }
    this.style = style;   // () => the light's settings
    host.innerHTML = '<div class="aura-stage"><div class="aura-glow"><canvas class="aura-breath"></canvas><canvas class="aura-flare"></canvas></div><div class="aura-sparks"></div></div>';
    this.stage = host.querySelector('.aura-stage');
    this.glow = host.querySelector('.aura-glow');
    this.breath = host.querySelector('.aura-breath');
    this.flareLayer = host.querySelector('.aura-flare');
    this.sparks = host.querySelector('.aura-sparks');
    this.stage.style.opacity = '0';
    // The GPU's pictures lost (its process started again): the glow drawn again.
    for (const canvas of [this.breath, this.flareLayer]) canvas.addEventListener('contextrestored', () => this.drawGlow());
  }

  /** colors: two HSB; card: { width, height, radius } in page pixels. */
  update(colors, active, card) {
    const key = JSON.stringify([colors, card, devicePixelRatio]);
    if (key !== this.key) { this.key = key; this.build(colors, card); if (this.active) this.animate(); }
    if (active !== this.active) { this.active = active; active ? this.start() : this.stop(); }
  }

  build(colors, card) {
    const [first, second] = colors.map(hsbToRgb);
    const w = card.width + 2 * MARGIN, h = card.height + 2 * MARGIN;
    Object.assign(this.host.style, { width: `${w}px`, height: `${h}px` });
    this.glowShape = { color: first, width: card.width - 20, height: card.height - 20, radius: card.radius };
    this.drawGlow();
    const white = [first[0] * 0.55 + 0.45, first[1] * 0.55 + 0.45, first[2] * 0.55 + 0.45];
    const tints = [first, second, white];
    this.calm();
    this.sparks.innerHTML = '';
    this.dots = [];
    for (let i = 0; i < SPARKS; i++) {
      const dot = document.createElement('div');
      const side = random(2.2, 4.6) * 2.4;
      const tint = tints[i % tints.length];
      Object.assign(dot.style, { width: `${side}px`, height: `${side}px`, marginLeft: `${-side / 2}px`, marginTop: `${-side / 2}px`,
        background: `radial-gradient(circle, #fff 0%, ${css(tint, 0.85)} 30%, ${css(tint, 0)} 70%)` });
      dot.className = 'spark';
      this.sparks.appendChild(dot);
      this.dots.push(dot);
    }
    this.card = { x: MARGIN, y: MARGIN, width: card.width, height: card.height, radius: card.radius };
  }

  /** The glow as the breath's layer drew it with box-shadow and filter: a rounded box of the color, its shadow spread
   *  12 points round it and blurred 44, all of it then blurred 14 — drawn once, at half the screen's pixels: the blur
   *  leaves no detail that more pixels would show (measured against the live filter: 2 levels of 255 at most). The
   *  flare is the same picture. */
  drawGlow() {
    const shape = this.glowShape;
    if (!shape) return;
    const { color, width: w, height: h, radius } = shape;
    const k = devicePixelRatio / 2;
    const box = { width: w + 2 * REACH, height: h + 2 * REACH };
    const pixels = { width: Math.ceil(box.width * k), height: Math.ceil(box.height * k) };
    const roundRect = (g, x, y, rw, rh, r) => { g.beginPath(); g.roundRect(x, y, rw, rh, r); };
    // The box and its shadow: the shadow alone first — cast by the spread box set far off the picture — then cleared
    // under the box, as a box-shadow is, and the box's own color laid there.
    const flat = document.createElement('canvas');
    Object.assign(flat, pixels);
    const g = flat.getContext('2d');
    g.setTransform(k, 0, 0, k, 0, 0);
    const far = box.width + 100;
    g.save();
    g.shadowColor = css(color, 0.95);
    g.shadowBlur = 44 * k;
    g.shadowOffsetX = far * k;
    g.fillStyle = '#000';
    roundRect(g, REACH - 12 - far, REACH - 12, w + 24, h + 24, radius + 12);
    g.fill();
    g.restore();
    g.globalCompositeOperation = 'destination-out';
    roundRect(g, REACH, REACH, w, h, radius);
    g.fill();
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = css(color, 0.9);
    roundRect(g, REACH, REACH, w, h, radius);
    g.fill();
    for (const canvas of [this.breath, this.flareLayer]) {
      Object.assign(canvas, pixels);
      Object.assign(canvas.style, { left: `${MARGIN + 10 - REACH}px`, top: `${MARGIN + 10 - REACH}px`, width: `${box.width}px`, height: `${box.height}px` });
      const blurred = canvas.getContext('2d');
      blurred.filter = `blur(${14 * k}px)`;
      blurred.drawImage(flat, 0, 0);
    }
  }

  start() {
    this.animate();
    this.fade(1, 800);
    this.listen();
  }

  /** Quick, so the glow is gone before the card in front of it steps away. */
  stop() {
    this.hush();
    this.beat = new BeatFollower();
    this.fade(0, 250).then(() => { if (!this.active) this.calm(); });
  }

  /** Covered or hidden: the beats aren't listened for; what moves rests where it is (pace.js), and goes on after. */
  rest(on) {
    this.resting = on;
    if (on) this.hush(); else if (this.active) this.listen();
  }

  /** Follows the music's kicks 20 times a second; a new kick flares the glow and swells the sparks once. */
  listen() {
    clearInterval(this.timer);
    this.timer = 0;
    if (this.resting) return;
    let last = performance.now();
    this.timer = setInterval(() => {
      const now = performance.now();
      const style = this.style();
      this.beat.follow(this.meter().punch || 0, style, Math.min((now - last) / 1000, 0.3));
      last = now;
      const kicking = this.beat.kick > 0.45;
      if (kicking && !this.wasKicking) this.flare(Math.min(this.beat.kick, 1) * (style.reaction ?? 0.6));
      this.wasKicking = kicking;
    }, 50);
  }

  hush() { clearInterval(this.timer); this.timer = 0; }

  /** Nothing endless left running: the breath and the drifts called off. A flare ends by itself. */
  calm() {
    for (const run of this.runs) run.cancel();
    this.runs = [];
  }

  fade(opacity, duration) {
    const from = getComputedStyle(this.stage).opacity;
    this.stage.style.opacity = String(opacity);
    return this.stage.animate([{ opacity: from }, { opacity }], { duration, easing: opacity > 0 ? 'ease-out' : 'ease-in' }).finished.catch(() => {});
  }

  /** The breath and every spark's endless drift, each on its own path and pace. */
  animate() {
    this.calm();
    // From 0.3 to 0.55 and back over 3.2 seconds each way, eased in and out.
    this.runs.push(pace(this.breath, (u) => ({ opacity: 0.3 + 0.25 * EASE_IN_OUT(there(u)) }), { duration: 6400, rate: 15, iterations: Infinity }));
    for (const dot of this.dots || []) {
      const [start, out] = this.edgePoint();
      const distance = random(14, 34), rise = random(4, 16), sway = random(-6, 6);
      // y grows downward here: rising is negative.
      const end = { x: start.x + out.x * distance + sway, y: start.y + out.y * distance - rise };
      const mid = { x: (start.x + end.x) / 2 - out.y * sway, y: (start.y + end.y) / 2 + out.x * sway };
      const at = (t) => ({ x: (1 - t) ** 2 * start.x + 2 * (1 - t) * t * mid.x + t * t * end.x, y: (1 - t) ** 2 * start.y + 2 * (1 - t) * t * mid.y + t * t * end.y });
      // Five points along its path; between them it moves, grows and fades evenly.
      const points = [0, 0.15, 0.2, 0.6, 1].map((t) => {
        const p = at(t);
        const scale = t < 0.2 ? 0.5 + (t / 0.2) * 0.5 : 1 - ((t - 0.2) / 0.8) * 0.65;
        const opacity = t < 0.15 ? (t / 0.15) * 0.95 : t < 0.6 ? 0.95 - ((t - 0.15) / 0.45) * 0.25 : 0.7 - ((t - 0.6) / 0.4) * 0.7;
        return { t, x: p.x, y: p.y, scale, opacity };
      });
      const along = (u) => {
        let i = 0;
        while (i < points.length - 2 && u >= points[i + 1].t) i++;
        const a = points[i], b = points[i + 1], f = (u - a.t) / (b.t - a.t);
        const mix = (key) => a[key] + (b[key] - a[key]) * f;
        return { transform: `translate(${mix('x')}px, ${mix('y')}px) scale(${mix('scale')})`, opacity: mix('opacity') };
      };
      const duration = random(1900, 3200), delay = random(0, 3000);
      this.runs.push(pace(dot, along, { duration, delay, iterations: Infinity }));
    }
  }

  /** A random point along the rounded card's edge and the outward direction there. */
  edgePoint() {
    const c = this.card, r = c.radius;
    const sx = c.width - 2 * r, sy = c.height - 2 * r, corner = r * Math.PI / 2;
    let s = Math.random() * (2 * sx + 2 * sy + 4 * corner);
    if (s < sx) return [{ x: c.x + r + s, y: c.y }, { x: 0, y: -1 }];
    s -= sx;
    if (s < sx) return [{ x: c.x + r + s, y: c.y + c.height }, { x: 0, y: 1 }];
    s -= sx;
    if (s < sy) return [{ x: c.x, y: c.y + r + s }, { x: -1, y: 0 }];
    s -= sy;
    if (s < sy) return [{ x: c.x + c.width, y: c.y + r + s }, { x: 1, y: 0 }];
    s -= sy;
    const index = Math.floor(s / corner) % 4;
    const angle = ((s % corner) / corner) * Math.PI / 2;
    const centers = [{ x: c.x + c.width - r, y: c.y + r }, { x: c.x + r, y: c.y + r }, { x: c.x + r, y: c.y + c.height - r }, { x: c.x + c.width - r, y: c.y + c.height - r }];
    const base = index * Math.PI / 2;
    const d = { x: Math.cos(base + angle), y: -Math.sin(base + angle) };
    const center = centers[index];
    return [{ x: center.x + d.x * r, y: center.y + d.y * r }, d];
  }

  /** The glow grows and brightens and the sparks swell, and settle again. A newer flare takes the place of one still
   *  going, as it did on screen anyway: two at once on one layer had the browser move them on the page's own thread. */
  flare(strength) {
    if (strength <= 0.05) return;
    for (const run of this.flaring) run.cancel();
    const peak = (top, at) => (u) => (u < at ? (top * u) / at : top * (1 - (u - at) / (1 - at)));
    const grow = peak(0.035 * strength, 0.25), brighten = peak(0.4 * strength, 0.2), swell = peak(0.05 * strength, 0.25);
    this.flaring = [
      pace(this.glow, (u) => ({ transform: `scale(${1 + grow(u)})` }), { duration: 450 }),
      pace(this.flareLayer, (u) => ({ opacity: brighten(u) }), { duration: 450 }),
      pace(this.sparks, (u) => ({ transform: `scale(${1 + swell(u)})` }), { duration: 500 }),
    ];
  }
}
