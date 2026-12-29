const test = require('node:test');
const assert = require('node:assert');
// Electron's screen and power monitor, stood in for: the care reads the pointer and how long nothing was touched.
const Module = require('node:module');
const load = Module._load;
const pointer = { x: 0, y: 0 };
let idleSeconds = 0;
Module._load = (name, ...rest) => (name === 'electron' ? { screen: { getCursorScreenPoint: () => ({ ...pointer }) }, powerMonitor: { getSystemIdleTime: () => idleSeconds } } : load(name, ...rest));
const { driftAt, ACROSS, DOWN } = require('../src/main/driftpath');
const { ScreenCare, brightnessOf, DIMMED } = require('../src/main/screencare');

test('the drift is never more than a pixel a step, and keeps to its area', () => {
  for (let i = 0, last = driftAt(0); i < 20000; i++) {
    const at = driftAt(i);
    assert.ok(Math.abs(at.x - last.x) <= 1 && Math.abs(at.y - last.y) <= 1);
    assert.ok(Math.abs(at.x) <= ACROSS && Math.abs(at.y) <= DOWN);
    last = at;
  }
});
test('in a day every place of the drift is stood on, none for long', () => {
  const steps = 24 * 60 * 4, times = new Map();
  for (let i = 0; i < steps; i++) { const { x, y } = driftAt(i + 7e6); times.set(`${x},${y}`, (times.get(`${x},${y}`) || 0) + 1); }
  const places = (2 * ACROSS + 1) * (2 * DOWN + 1);
  assert.ok(times.size > places * 0.95, `${times.size} of ${places}`);
  assert.ok(Math.max(...times.values()) < steps / places * 4, `longest ${Math.max(...times.values())}`);
});
test('what stands still dims until the pointer is near; the player playing does not', () => {
  const on = { dim: true, away: false, playing: true, lit: false };
  assert.equal(brightnessOf({ ...on, part: 'weather' }), DIMMED);
  assert.equal(brightnessOf({ ...on, part: 'weather', lit: true }), 1);
  assert.equal(brightnessOf({ ...on, part: 'weather', dim: false }), 1);
  assert.equal(brightnessOf({ ...on, part: 'desktop' }), 1);
  assert.equal(brightnessOf({ ...on, part: 'desktop', playing: false }), DIMMED);
});
test('away, all goes out but what follows the music', () => {
  const away = { dim: true, away: true, lit: true };
  assert.equal(brightnessOf({ ...away, part: 'clock', playing: true }), 0);
  assert.equal(brightnessOf({ ...away, part: 'playlist', playing: true }), DIMMED);
  assert.equal(brightnessOf({ ...away, part: 'desktop', playing: false }), 0);
});

test('the care, lived through: dim, lit by the pointer, away and back, the light out after the music', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: 1e12 });
  const windowOf = (bounds) => ({ told: [], isDestroyed: () => false, getBounds: () => bounds, webContents: { isLoading: () => false, send(_c, v) { this.last = v; } } });
  const weather = windowOf({ x: 1000, y: 1000, width: 300, height: 200 }), player = windowOf({ x: 3000, y: 500, width: 900, height: 500 });
  const settings = { isOn: true, dim: true, away: 10 };
  let relit = 0;
  const underglow = { settings: { get: () => ({ screenCare: settings }) }, nowPlaying: { state: { playing: true } }, relight: () => { relit++; },
    desk: { win: player, fitWindow() {} }, widgets: [{ part: 'weather', win: weather, placeAt() {} }] };
  const care = new ScreenCare(underglow);
  const seen = () => [player.webContents.last ?? 1, weather.webContents.last ?? 1];
  t.mock.timers.tick(5000); assert.deepEqual(seen(), [1, 1]);
  t.mock.timers.tick(61000); assert.deepEqual(seen(), [1, DIMMED]);
  pointer.x = 970; pointer.y = 1050; t.mock.timers.tick(600); assert.deepEqual(seen(), [1, 1]);
  idleSeconds = 601; t.mock.timers.tick(600); assert.deepEqual(seen(), [DIMMED, 0]);
  assert.equal(care.lightOut, false);
  underglow.nowPlaying.state.playing = false; t.mock.timers.tick(600); assert.deepEqual(seen(), [0, 0]); assert.equal(care.lightOut, true);
  idleSeconds = 0; t.mock.timers.tick(600); assert.deepEqual(seen(), [1, 1]); assert.equal(care.lightOut, false);
  t.mock.timers.tick(5 * 60000 + 1000); assert.equal(care.lightOut, true);
  underglow.nowPlaying.state.playing = true; t.mock.timers.tick(600); assert.equal(care.lightOut, false); assert.equal(relit, 4);
  settings.isOn = false; idleSeconds = 9999; t.mock.timers.tick(600); assert.deepEqual(seen(), [1, 1]); assert.deepEqual(care.offset(), { x: 0, y: 0 });
});
