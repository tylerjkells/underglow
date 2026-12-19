// One display's light, drawn with WebGL2. In the app it is drawn in pieces: a canvas along each edge of the screen,
// each in a see-through window of its own (main/lights.js), all from this page, so one engine runs the light across the
// seams; this page's own window stays hidden. In a preview this page's own canvas covers its window.
import { RIM_VERTEX, SPARK_VERTEX, SPARK_FRAGMENT, lookFragment } from './shader.js';
import { lookOf, tickerHeight, reachOf, piecesOf } from './looks.js';
import { DEFAULT_STYLE, LightEngine, paletteFromPixels } from './engine.js';
import { startMeter, METER_CHANNEL } from './audio.js';

const params = new URLSearchParams(location.search);
const preview = params.has('preview');
if (preview) document.body.classList.add('preview');

let style = { ...DEFAULT_STYLE, motion: params.get('motion') || DEFAULT_STYLE.motion };
let playing = preview ? params.get('playing') !== '0' : false;
let meter = { decibels: -120, punch: 0 };
const engine = new LightEngine();

// ---- the canvases ------------------------------------------------------------------------------------------------
const ATTRIBUTES = { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' };

// The uniforms every light shares, by the engine's names for them.
const FLOATS = [['uScale', 'scale'], ['uWiggle', 'wiggle'], ['uHeadA', 'headA'], ['uHeadB', 'headB'], ['uSpan', 'span'],
  ['uThickness', 'thickness'], ['uGlow', 'glow'], ['uCorner', 'corner'], ['uBand', 'band'], ['uStill', 'still'],
  ['uPresence', 'presence'], ['uPulse', 'pulse'], ['uSwell', 'swell'], ['uTime', 'time'], ['uSparkle', 'sparkle'],
  ['uTaper', 'taper'], ['uLook', 'look'], ['uDrift', 'drift'], ['uBeat', 'beat'], ['uPlace', 'place']];
const VECTORS = [['uSize', 'size', 2], ['uColorA', 'colorA', 3], ['uColorB', 'colorB', 3], ['uDrops', 'drops', 4],
  ['uDropAt', 'dropAt', 4], ['uStrip', 'strip', 4]];

/** One canvas the light is drawn in, with a GL context of its own: in the app, a piece of the screen's edge; in a
 *  preview, this window's own. (x, y) is its top-left on the whole screen's canvas, in that canvas's pixels. */
class LightCanvas {
  x = 0;
  y = 0;
  originY = 0;   // its bottom-left on the whole canvas, counted from the bottom as GL does
  retired = false;
  looks = new Map();
  sparks = null;
  wordsMade = -1;

  constructor(canvas) {
    this.canvas = canvas;
    this.gl = canvas.getContext('webgl2', ATTRIBUTES);
    if (!this.gl) throw new Error('WebGL2 is unavailable');
    // The graphics driver was reset (a driver update, sleep, a GPU crash): start the light again from scratch.
    canvas.addEventListener('webglcontextlost', (event) => { event.preventDefault(); if (!this.retired) lost(); });
    this.vao = this.gl.createVertexArray(); // no attributes: the vertices come from gl_VertexID
    this.words = null;
  }

  compile(type, source, name) {
    const gl = this.gl;
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader);
      console.error(`Shader ${name} failed:\n${log}`);
      throw new Error(`Shader ${name} failed`);
    }
    return shader;
  }

  program(vertex, fragment, name) {
    const gl = this.gl;
    const p = gl.createProgram();
    gl.attachShader(p, this.compile(gl.VERTEX_SHADER, vertex, `${name} vertex`));
    gl.attachShader(p, this.compile(gl.FRAGMENT_SHADER, fragment, `${name} fragment`));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      console.error(`Program ${name} failed to link:\n${gl.getProgramInfoLog(p)}`);
      throw new Error(`Program ${name} failed`);
    }
    const at = {};
    const count = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(p, i);
      at[info.name] = gl.getUniformLocation(p, info.name);
    }
    // Each uniform is set only when its value changed since the last frame: most hold still for minutes.
    const floats = FLOATS.filter(([name]) => at[name]).map(([name, key]) => ({ at: at[name], key, value: NaN }));
    const vectors = VECTORS.filter(([name]) => at[name]).map(([name, key, size]) => ({ at: at[name], key, size, value: new Array(size).fill(NaN) }));
    const origin = at.uOrigin ? { at: at.uOrigin, x: NaN, y: NaN } : null;
    if (at.uWords) { gl.useProgram(p); gl.uniform1i(at.uWords, 0); }
    return { p, floats, vectors, origin };
  }

  // Each light's program, made the first time it's drawn: lights nobody picks cost nothing.
  lookProgram(fn) {
    let made = this.looks.get(fn);
    if (!made) { made = this.program(RIM_VERTEX, lookFragment(fn), fn); this.looks.set(fn, made); }
    return made;
  }

  uniforms(prog, u) {
    const gl = this.gl;
    for (let i = 0; i < prog.floats.length; i++) {
      const one = prog.floats[i], value = u[one.key];
      if (value !== one.value) { one.value = value; gl.uniform1f(one.at, value); }
    }
    for (let i = 0; i < prog.vectors.length; i++) {
      const one = prog.vectors[i], value = u[one.key], kept = one.value;
      let same = true;
      for (let k = 0; k < one.size; k++) if (value[k] !== kept[k]) { same = false; kept[k] = value[k]; }
      if (same) continue;
      if (one.size === 2) gl.uniform2f(one.at, value[0], value[1]);
      else if (one.size === 3) gl.uniform3f(one.at, value[0], value[1], value[2]);
      else gl.uniform4f(one.at, value[0], value[1], value[2], value[3]);
    }
    const origin = prog.origin;
    if (origin && (origin.x !== this.x || origin.y !== this.originY)) { origin.x = this.x; origin.y = this.originY; gl.uniform2f(origin.at, this.x, this.originY); }
  }

  /** Its part of the whole screen's picture, `width` × `height` pixels. */
  draw(u, width, height, withWords) {
    const gl = this.gl;
    // The whole screen's canvas laid where this one sits in it; GL counts from the bottom.
    this.originY = height - this.y - this.canvas.height;
    gl.viewport(-this.x, -this.originY, width, height);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindVertexArray(this.vao);
    const rim = this.lookProgram(u.fn);
    gl.useProgram(rim.p);
    if (withWords) {
      if (this.wordsMade !== wordsMade) this.takeWords();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.words);
    }
    this.uniforms(rim, u);
    gl.drawArrays(gl.TRIANGLES, 0, 24);
    if (u.sparkle > 0 && u.still < 0.5) {
      this.sparks ||= this.program(SPARK_VERTEX, SPARK_FRAGMENT, 'sparks');
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(this.sparks.p);
      this.uniforms(this.sparks, u);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, sparkInstances(u.size));
    }
  }

  /** The ticker's words, as drawn last (makeWords). */
  takeWords() {
    const gl = this.gl;
    if (!this.words) this.words = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.words);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, paper);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.wordsMade = wordsMade;
  }

  lost() { return this.gl.isContextLost(); }
}

function sparkInstances(size) {
  const bend = Math.min(size[0], size[1]) * 0.2;
  const total = 2 * (size[0] + size[1] - 4 * bend) + 2 * Math.PI * bend;
  return 2 * Math.max(Math.floor(total / 48), 3) + 2;
}

// ---- the ticker's words ----------------------------------------------------------------------
// The line being sung, in white on black, two pixels a point (LightTextures.words on the Mac); its strip's width in
// points, with a gap so a repeated line doesn't run into the next, goes to the engine for the scroll. Drawn once, and
// taken by each canvas as it next draws. Drawn in a page that shows, as it always was: this page, hidden, would draw
// its letters' edges a shade differently.
let tickerLine = '';
let paper = null;
let wordsMade = 0;
let wordsText = null, wordsHeight = 0;
function makeWords(text, height) {
  const scale = 2;
  paper = (clockWindow || window).document.createElement('canvas');
  const g = paper.getContext('2d');
  const font = `700 ${Math.round(height * 0.72 * scale)}px "Segoe UI", system-ui, sans-serif`;
  g.font = font;
  const gap = height * 2.4;
  const width = Math.min(Math.ceil(g.measureText(text).width / scale + gap), 4000);
  paper.width = Math.max(Math.round(width * scale), 1);
  paper.height = Math.round(height * scale);
  g.font = font;
  g.fillStyle = '#000'; g.fillRect(0, 0, paper.width, paper.height);
  g.fillStyle = '#fff'; g.textBaseline = 'middle';
  g.fillText(text, (gap / 2) * scale, paper.height / 2 + scale);
  wordsMade++;
  engine.tickerWidth = width;
}
function followWords() {
  if (!lookOf(style.look).words) return false;
  const height = tickerHeight(style.thickness);
  const text = tickerLine || 'Underglow';
  if (text !== wordsText || height !== wordsHeight) { wordsText = text; wordsHeight = height; makeWords(text, height); }
  return true;
}

// ---- where the light is drawn ------------------------------------------------------------------------------------
// The whole screen it lights, in CSS pixels, and the device's pixels per CSS pixel; and the canvases that draw it.
let display = null;
let canvases = [];
/** The windows the pieces are drawn in, by the edge they lie along: { window, rect, pieces } (the app only). */
const edges = new Map();
// The light's frames and timers come from a window that shows: this one in a preview, a piece's in the app.
let clockWindow = preview ? window : null;

if (preview) {
  canvases = [new LightCanvas(document.getElementById('c'))];
  const measure = () => { display = { width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio || 1 }; };
  measure();
  window.addEventListener('resize', () => { measure(); wake(); });
} else {
  document.getElementById('c').remove();
}

/** Pixels of the whole screen's canvas per CSS pixel: one per device pixel; in Optimized mode, one per point. */
function scaleNow() {
  return style.energy?.optimize ? Math.min(display.dpr, 1) : display.dpr;
}

/** The app's windows along the edges (main/lights.js layout): each edge's pieces get a canvas in that edge's window,
 *  as much of the piece as the window covers. */
function arrange(layout) {
  display = { width: layout.width, height: layout.height, dpr: layout.dpr };
  for (const [edge, kept] of edges) {
    if (layout.windows.some((w) => w.edge === edge)) continue;
    kept.pieces.forEach(retire);
    kept.window.close();
    edges.delete(edge);
  }
  for (const w of layout.windows) {
    let kept = edges.get(w.edge);
    if (!kept || kept.window.closed) {
      // Named, so a window already open (this page reloaded) is found again rather than made anew. None comes when
      // the app has moved on to another layout meanwhile: that one follows.
      const win = window.open('', `light-${w.edge}`);
      if (!win) continue;
      const doc = win.document;
      doc.head.innerHTML = '<style>html, body { margin: 0; height: 100%; background: transparent; overflow: hidden; } canvas { position: absolute; display: block; }</style>';
      doc.body.textContent = '';
      doc.addEventListener('visibilitychange', () => { pickClock(); wake(); });
      kept = { window: win, rect: null, pieces: new Map() };
      edges.set(w.edge, kept);
    }
    kept.rect = w;
  }
  fit();
}

/** The canvases for the pieces the light can show in now (looks.js piecesOf), each in its edge's window. A piece is
 *  worked out in the screen's own pixels and framed to them; its canvas covers it in the canvas's pixels, which in
 *  Optimized mode are bigger: then with one to spare round it and its corner on a whole screen pixel, so the screen's
 *  pixels sample it just as they sampled the one canvas over the whole screen. */
function fit() {
  if (preview || !display) return;
  const dpr = display.dpr, scale = scaleNow(), fit = style.fit || 1;
  // The screen in its own pixels, and the whole screen's canvas in its pixels, `k` screen pixels each.
  const width = Math.round(display.width * dpr), height = Math.round(display.height * dpr);
  const canvasWidth = Math.round(display.width * scale), canvasHeight = Math.round(display.height * scale);
  const k = dpr / scale;
  // Deep enough for the light's softest glow, its sparks, and a pixel either way for rounding.
  const depth = Math.ceil(reachOf(style) * dpr * fit) + 2;
  const wanted = piecesOf(style.place, width, height, depth, [display.width / fit, display.height / fit], dpr * fit);
  // Canvas pixels end on a screen pixel every `every` of them (four at 125%).
  const every = k === 1 ? 1 : periodOf(k), spare = k === 1 ? 0 : 1;
  const px = (n) => `${n / dpr}px`;
  const next = [];
  for (const [edge, kept] of edges) {
    const r = kept.rect;
    const seen = new Set();
    wanted.filter((piece) => piece.edge === edge).forEach((piece, i) => {
      // The part of the piece its window covers: all of it, unless the window is still being made deeper.
      const x0 = Math.max(piece.x, r.x), y0 = Math.max(piece.y, r.y);
      const x1 = Math.min(piece.x + piece.width, r.x + r.width), y1 = Math.min(piece.y + piece.height, r.y + r.height);
      if (x1 <= x0 || y1 <= y0) return;
      // Its canvas, never past the whole canvas: at the screen's edge it ends where the one canvas did.
      const cx0 = Math.max(Math.floor((Math.floor(x0 / k) - spare) / every) * every, 0);
      const cy0 = Math.max(Math.floor((Math.floor(y0 / k) - spare) / every) * every, 0);
      const cx1 = Math.min(Math.ceil((Math.ceil(x1 / k) + spare) / every) * every, canvasWidth);
      const cy1 = Math.min(Math.ceil((Math.ceil(y1 / k) + spare) / every) * every, canvasHeight);
      const key = `${edge}${i}`;
      seen.add(key);
      let one = kept.pieces.get(key);
      if (!one) {
        const doc = kept.window.document;
        const frame = doc.createElement('div');
        frame.style.cssText = 'position: absolute; overflow: hidden;';
        frame.appendChild(doc.createElement('canvas'));
        doc.body.appendChild(frame);
        one = new LightCanvas(frame.firstChild);
        one.frame = frame;
        kept.pieces.set(key, one);
      }
      const w = cx1 - cx0, h = cy1 - cy0;
      if (one.canvas.width !== w || one.canvas.height !== h) { one.canvas.width = w; one.canvas.height = h; }
      one.x = cx0; one.y = cy0;
      // The frame on the piece, and the canvas in it where it lies on the screen, in the window's CSS pixels.
      Object.assign(one.frame.style, { left: px(x0 - r.x), top: px(y0 - r.y), width: px(x1 - x0), height: px(y1 - y0) });
      Object.assign(one.canvas.style, { left: px(cx0 * k - x0), top: px(cy0 * k - y0), width: px(w * k), height: px(h * k) });
      next.push(one);
    });
    for (const [key, one] of kept.pieces) if (!seen.has(key)) { retire(one); kept.pieces.delete(key); }
  }
  canvases = next;
  pickClock();
}

/** The fewest canvas pixels that span a whole number of screen pixels, at `k` screen pixels each: 4 at 125%, 2 at 150%. */
function periodOf(k) {
  for (let n = 1; n <= 100; n++) if (Math.abs(n * k - Math.round(n * k)) < 1e-6) return n;
  return 1;
}

/** A canvas no longer needed lets go of its GL context at once: a page may keep only so many. */
function retire(one) {
  one.retired = true;
  one.gl.getExtension('WEBGL_lose_context')?.loseContext();
  (one.frame || one.canvas).remove();
}

/** The frames come from the first window that shows: a hidden one has none. */
function pickClock() {
  if (preview) return;
  let chosen = null;
  for (const kept of edges.values()) {
    if (kept.pieces.size && !kept.window.closed && kept.window.document.visibilityState === 'visible') { chosen = kept.window; break; }
  }
  if (chosen === clockWindow) return;
  stopClock();
  clockWindow = chosen;
}

// ---- drawing -------------------------------------------------------------------------------------------------------
const size = [0, 0];
const t0 = performance.now();
const clock = () => (performance.now() - t0) / 1000;

function draw(now) {
  const scale = scaleNow();
  const width = Math.round(display.width * scale), height = Math.round(display.height * scale);
  if (preview) {
    const one = canvases[0];
    if (one.canvas.width !== width || one.canvas.height !== height) { one.canvas.width = width; one.canvas.height = height; }
  }
  // On a smaller screen the rim keeps its share of it: the light is drawn as if on a screen `fit` times bigger.
  const fit = style.fit || 1;
  size[0] = display.width / fit; size[1] = display.height / fit;
  const withWords = followWords();
  const u = engine.step(now, meter, playing, style, size, scale * fit);
  for (let i = 0; i < canvases.length; i++) canvases[i].draw(u, width, height, withWords);
}

// ---- the frames ----------------------------------------------------------------------------------------------------
// A frame is drawn when the engine wants one (60 a second in a fade, 30 near a beat, 20 calm, 15 quiet, none at rest),
// on one of the display's frames. The light used to be woken for every frame of the display and let most go: 144 or
// 240 times a second on a fast monitor, for 15 to 30 drawn. Now, with more than three frames to let go, a timer sleeps
// through them and asks for a frame half a frame before the one it will draw in; that one is then drawn, as before, on
// the display's own time, so the pace is the same frame for frame.
let timer = 0, frame = 0;   // the timer for the next frame, and the frame asked for
let timerWindow = null, frameWindow = null;
let timerAt = 0;            // when the timer should go off, on this page's clock in milliseconds
let lastStamp = -Infinity;  // the display's time of the frame last drawn, in seconds of this page's clock
let askedIn = null;         // the time of the frame the next one was asked for in, if it was
let frameGap = 1 / 60;      // the display's frame, as measured
let lateBy = 0.004;         // how late the timers have gone off lately, in seconds: the latest, forgotten slowly

/** The engine's pace, halved on battery when the user asks to save energy. */
function rate(now) {
  return engine.frameRate(style, playing, now) * (style.budget === 'low' ? 0.5 : 1);
}

function loop(stamp) {
  frame = 0;
  if (!display || !canvases.length) return;
  const now = clock();
  // The frame's own time, as the display gave it, on this page's clock.
  const at = (stamp + frameWindow.performance.timeOrigin - performance.timeOrigin) / 1000;
  // Two frames in a row: the display's frame, measured; it grows back only slowly when it seemed longer once.
  if (askedIn !== null && at - askedIn > 0.001 && at - askedIn < 0.05) frameGap = Math.min(at - askedIn, frameGap * 1.02);
  askedIn = null;
  const wanted = rate(now);
  if (wanted === 0 || at - lastStamp >= 1 / wanted - 0.004) { draw(now); lastStamp = at; }
  ahead(now, at);
}

/** After a frame: the next one is asked for at once, or a timer waits through the frames it won't be drawn in. */
function ahead(now, at) {
  const wanted = rate(now);
  if (!(wanted > 0) || !clockWindow) { hear(false); return; }
  hear(style.motion === 'music');
  // The display frames from the one last drawn to the one the next is drawn in, and how many of them are left.
  const due = Math.max(Math.ceil((1 / wanted - 0.004) / frameGap - 0.01), 1);
  const left = due - Math.round((at - lastStamp) / frameGap);
  // Three or fewer: asked for at once, frame by frame, as a timer and its frames would cost as much.
  if (left <= 3) { askedIn = at; ask(); return; }
  const target = lastStamp + (due - 0.5) * frameGap - lateBy;
  setTimer(Math.max(target * 1000 - performance.now(), 0));
}

function setTimer(ms) {
  stopTimer();
  timerWindow = clockWindow;
  timerAt = performance.now() + ms;
  timer = timerWindow.setTimeout(rang, ms);
}

function rang() {
  timer = 0;
  lateBy = Math.min(Math.max((performance.now() - timerAt) / 1000, lateBy * 0.98), 0.02);
  ask();
}

function ask() {
  if (frame || !clockWindow) return;
  frameWindow = clockWindow;
  frame = frameWindow.requestAnimationFrame(loop);
}

function stopTimer() {
  if (timer) timerWindow.clearTimeout(timer);
  timer = 0;
}

function stopClock() {
  stopTimer();
  if (frame) frameWindow.cancelAnimationFrame(frame);
  frame = 0;
  askedIn = null;
}

/** Something changed: drawn again at the next frame, and on while the light moves. */
function wake() {
  stopTimer();
  askedIn = null;
  if (clockWindow) hear(style.motion === 'music');
  ask();
}

/** The meter's values, straight from the window that listens (audio.js), heard only while the light moves with them:
 *  at rest, faded away or stepped aside, it isn't woken for them 60 times a second. */
let hearing = null;
function hear(on) {
  if (Boolean(hearing) === on || preview) return;
  if (on) { hearing = new BroadcastChannel(METER_CHANNEL); hearing.onmessage = (event) => { meter = event.data; }; }
  else { hearing.close(); hearing = null; }
}

// ---- style and the song, from the app ------------------------------------------------------
engine.fadeTo(style.isEnabled && style.isOn ? 1 : 0, 0);
if (window.ibaila) {
  // The windows along the edges, from the app: always before the style that needs them.
  window.ibaila.listen?.('light-layout', (layout) => { if (!preview) { arrange(layout); wake(); } });
  window.ibaila.onStyle((next) => {
    style = { ...DEFAULT_STYLE, ...next };
    engine.fadeTo(style.isEnabled && style.isOn ? 1 : 0, clock());
    fit();
    wake();
  });
  window.ibaila.onPlaying((value) => { playing = value; wake(); });
  window.ibaila.onAlbum((album) => { engine.setAlbum(album); wake(); });
  // The Lyrics Ticker's line, from the app: the line being sung, or the song's name and artist.
  window.ibaila.onTicker?.((text) => { tickerLine = text || ''; wake(); });
  // A song's artwork, as a picture: the light takes its two colors from it (grey artwork gives none).
  window.ibaila.onArtwork((dataUrl) => {
    if (!dataUrl) { engine.setAlbum(null); wake(); return; }
    const image = new Image();
    image.onload = () => {
      const c = document.createElement('canvas'); c.width = 32; c.height = 32;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(image, 0, 0, 32, 32);
      engine.setAlbum(paletteFromPixels(g.getImageData(0, 0, 32, 32).data));
      wake();
    };
    image.src = dataUrl;
  });
}

/** A canvas lost its GL context: the app makes this display's light afresh (a preview reloads). */
let losing = false;
function lost() {
  if (losing) return;
  losing = true;
  setTimeout(() => (preview || !window.ibaila ? location.reload() : window.ibaila.send('light-lost')), 1000);
}

// ---- the audio -----------------------------------------------------------------------------
const source = params.get('audio') || (preview ? 'synth' : null);
if (source) {
  startMeter(source, (value) => { meter = value; if (style.motion === 'music' && !timer && !frame) wake(); })
    .catch((error) => console.error('Audio failed:', error));
}

// Pre-set colors for a preview: the colors come from a picture the harness hands over.
if (preview && params.get('album')) {
  const [a, b] = params.get('album').split(',').map(Number);
  engine.setAlbum({ primary: { hue: a, saturation: 0.8, brightness: 1 }, secondary: { hue: b, saturation: 0.9, brightness: 1 } });
}
wake();
window.__light = { engine, get style() { return style; }, set style(v) { style = v; fit(); wake(); }, wake, lost: () => canvases.some((one) => one.lost()) };
