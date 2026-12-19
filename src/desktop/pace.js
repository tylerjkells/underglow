// One clock for what moves on its own, without end: the aura's breath and sparks and its flares on the beat, the card
// floating beside the lyrics, a title too long for the bar running along, the bars on the playing song's glass, the note
// through a break in the singing. The Mac moves these at 10 to 30 frames a second, never at the display's full rate
// (their preferredFrameRateRange in PlayingAura.swift, CardStack.swift, Hover.swift, PlayingGlass.swift); here each is
// drawn on that pace as held steps that the compositor shows as they are, and every step falls on one grid of 30 a
// second — so they all change on the same frames, and nothing is drawn between them. Measured on a 120 Hz screen, the
// aura's 26 sparks took the compositor 120 frames a second; on this pace, 30.
//
// While the player can't be seen — covered by other windows, or the page hidden — all of it rests where it is, and goes
// on from there when it can be seen again.

const GRID = 1000 / 30;

const alive = new Set();      // the paced animations, until they finish or are called off
const held = new WeakSet();   // paused by their owner (the song paused), whatever the rest
const reasons = new Set();    // why everything rests: 'covered', 'hidden'
let resting = false;

const now = () => document.timeline.currentTime ?? performance.now();
const onGrid = (time) => Math.round(time / GRID) * GRID;

/**
 * Moves `el` through `at(u)` — u from 0 to 1 over `duration` ms, giving one keyframe ({ transform, opacity, ... }) —
 * `rate` times a second (30, 15, 10 or 6: whole steps of the grid). Each step holds what `at` gives for its middle, or for
 * its start with `sample: 'start'` (a title running along then stands on whole pixels). Repeated (`iterations`), its
 * length is rounded to whole steps, at most half a step off. `delay` waits first, rounded to the grid; `fill` as for
 * Element.animate. Answers the Animation.
 */
export function pace(el, at, { duration, rate = 30, iterations = 1, delay = 0, fill = 'none', sample = 'middle' }) {
  const step = 1000 / rate;
  const repeats = iterations !== 1;
  const count = Math.max(1, repeats ? Math.round(duration / step) : Math.ceil(duration / step - 1e-6));
  const shift = sample === 'start' ? 0 : 0.5;
  const progress = (index) => (repeats ? (index + shift) / count : Math.min(((index + shift) * step) / duration, 1));
  const frames = [];
  for (let index = 0; index < count; index++) frames.push({ ...at(progress(index)), offset: index / count, easing: 'step-end' });
  frames.push({ ...(repeats ? at(progress(count - 1)) : at(1)), offset: 1 });
  const animation = el.animate(frames, { duration: count * step, iterations, fill });
  // On the grid, so its steps land with everyone else's; started a moment back rather than a moment ahead, so its first
  // step shows at once.
  animation.startTime = Math.floor(now() / GRID) * GRID + onGrid(delay);
  alive.add(animation);
  const gone = () => alive.delete(animation);
  animation.addEventListener('finish', gone);
  animation.addEventListener('cancel', gone);
  if (resting) settle(animation);
  return animation;
}

/**
 * A move of its own, as Element.animate gives it, but held on the grid: `frames` run straight through once, seen in steps of
 * 30 a second that land with everyone else's. A move left to run smoothly has the compositor drawing all it shows at the
 * display's full rate (120 a second in the VM) for as long as it lasts, and words come in one after another. `delay` waits
 * first; `easing` is the move's own, inside the steps.
 */
export function stepped(el, frames, { duration, delay = 0, easing, fill = 'none' }) {
  const count = Math.max(1, Math.ceil(duration / GRID - 1e-6));
  const eased = easing ? frames.map((one, i) => (i < frames.length - 1 ? { easing, ...one } : one)) : frames;
  const animation = el.animate(eased, { duration: count * GRID, fill, easing: `steps(${count}, end)` });
  animation.startTime = Math.floor(now() / GRID) * GRID + onGrid(delay);
  return animation;
}

/** Holds any animation still for its owner (a song paused) or lets it go on; a paced one goes on on the grid. */
export function hold(animation, stop) {
  if (stop) held.add(animation); else held.delete(animation);
  settle(animation);
}

/** Everything paced rests (covered, hidden) or goes on, for `reason`; it moves again once no reason is left. */
export function rest(reason, on) {
  if (on) reasons.add(reason); else reasons.delete(reason);
  if (resting === reasons.size > 0) return;
  resting = reasons.size > 0;
  for (const animation of alive) settle(animation);
}

export const isResting = () => resting;

function settle(animation) {
  const paced = alive.has(animation);
  const stop = held.has(animation) || (resting && paced);
  if (stop) { if (animation.playState === 'running') animation.pause(); return; }
  if (animation.playState !== 'paused') return;
  // Back where it stopped, its start put on the grid again (at most half a step off, while nothing could see it).
  if (paced) animation.startTime = onGrid(now() - (animation.currentTime ?? 0));
  else animation.play();
}

document.addEventListener('visibilitychange', () => rest('hidden', document.hidden));
if (document.hidden) rest('hidden', true);

// ---- easing, as CSS draws it ----

/** CSS's cubic-bezier(x1, y1, x2, y2) as a function of progress, solved as the browser solves it. */
export function bezier(x1, y1, x2, y2) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const x = (t) => ((ax * t + bx) * t + cx) * t;
  const y = (t) => ((ay * t + by) * t + cy) * t;
  const slope = (t) => (3 * ax * t + 2 * bx) * t + cx;
  return (progress) => {
    if (progress <= 0 || progress >= 1) return progress <= 0 ? 0 : 1;
    let t = progress;
    for (let i = 0; i < 8; i++) {
      const error = x(t) - progress;
      if (Math.abs(error) < 1e-7) return y(t);
      const d = slope(t);
      if (Math.abs(d) < 1e-6) break;
      t -= error / d;
    }
    let low = 0, high = 1;
    t = progress;
    while (low < high) {
      const value = x(t);
      if (Math.abs(value - progress) < 1e-7) break;
      if (progress > value) low = t; else high = t;
      if (high - low < 1e-9) break;
      t = (low + high) / 2;
    }
    return y(t);
  };
}

export const EASE_IN_OUT = bezier(0.42, 0, 0.58, 1);
export const EASE_OUT = bezier(0, 0, 0.58, 1);

/** Back and forth (direction: alternate) as one loop of twice the length: u 0…1 → 0…1…0. */
export const there = (u) => (u < 0.5 ? u * 2 : 2 - u * 2);
