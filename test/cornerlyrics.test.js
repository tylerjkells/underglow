const test = require('node:test');
const assert = require('node:assert');
const Module = require('node:module');
const load = Module._load;
Module._load = (name, ...rest) => (name === 'electron' ? { app: { getPath: () => '.' }, ipcMain: {}, screen: {} } : load(name, ...rest));
const { nextCorner, placeIn, shareHidden } = require('../src/main/cornerlyrics');
const { entryOf, isMusic } = require('../src/main/spotifylists');

const area = { x: 0, y: 24, width: 5120, height: 1416 };
const size = { width: 500, height: 190 };

test('each corner stands inside the work area', () => {
  assert.deepEqual(placeIn(area, 'bottomRight', size), { x: 4606, y: 1236, ...size });
  assert.deepEqual(placeIn(area, 'topLeft', size), { x: 14, y: 38, ...size });
});
test('the shortcut goes round all four corners, and mends an unknown one', () => {
  const seen = [];
  for (let c = 'bottomRight', i = 0; i < 4; i++) { seen.push(c); c = nextCorner(c); }
  assert.equal(new Set(seen).size, 4);
  assert.equal(nextCorner(seen[3]), 'bottomRight');
  assert.equal(placeIn(area, 'nowhere', size).x, 4606);
  assert.equal(nextCorner('topRight', true), 'notch');
  assert.equal(nextCorner('notch', true), 'bottomRight');
  assert.equal(nextCorner('notch'), 'bottomLeft');
});
test('how much of the player is behind windows', () => {
  const player = { x: 2000, y: 800, width: 1000, height: 600 };
  assert.equal(shareHidden([], player), 0);
  assert.equal(shareHidden([[0, 24, 2500, 1416]], player), 0.5);
  assert.equal(shareHidden([[0, 24, 2560, 1416], [2560, 24, 2560, 1416]], player), 1);
});
test('Spotify library rows', () => {
  assert.deepEqual(entryOf({ name: 'Liked Songs', rest: 'Pinned Playlist • 107 songs' }), { name: 'Liked Songs', rest: 'Pinned Playlist • 107 songs', kind: 'Playlist', by: '107 songs', pinned: true });
  assert.equal(isMusic(entryOf({ name: 'Some show', rest: 'Podcast • Someone' })), false);
  assert.equal(isMusic(entryOf({ name: 'Blonde', rest: 'Album • Frank Ocean' })), true);
});

test('which words are sung when', async () => {
  const { sungAt } = await import('../src/cornerlyrics/lines.js');
  const line = (time, ...starts) => ({ time, text: 'x', words: starts.map((s) => ({ text: 'w', start: s, end: s + 0.4 })), adlibs: [] });
  const lines = [line(10, 10, 10.5, 11), line(13, 13, 13.5), line(30, 30)];
  assert.deepEqual(sungAt(lines, 2), { index: -1, kind: 'intro', sung: 0, changesAt: 10 });
  assert.deepEqual(sungAt(lines, 10.2), { index: 0, kind: 'line', sung: 1, changesAt: 10.5 });
  assert.deepEqual(sungAt(lines, 12.99), { index: 0, kind: 'line', sung: 3, changesAt: 13 });
  assert.equal(sungAt(lines, 14).changesAt, 15.4);
  assert.deepEqual(sungAt(lines, 20), { index: 1, kind: 'break', sung: 0, changesAt: 30 });
  assert.equal(sungAt(lines, 40).kind, 'over');
  // Followed change by change, it never stands still or goes back.
  for (let t = 0, n = 0; t < 1e6; n++) { const next = sungAt(lines, t).changesAt; if (next === Infinity) break; assert.ok(next > t && n < 50); t = next; }
});
