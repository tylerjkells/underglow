const test = require('node:test');
const assert = require('node:assert');
const Module = require('node:module');
const load = Module._load;
Module._load = (name, ...rest) => (name === 'electron' ? {} : load(name, ...rest));
const { Volume } = require('../src/main/volume');

const make = (app) => {
  const asked = [];
  const helper = { ask: async (c) => { asked.push(c); await new Promise((r) => setTimeout(r, 5)); return { ok: true, volume: 0.4 }; } };
  const underglow = { src: '.', nowPlaying: { song: app ? { app } : null }, files: { isOwn: (id) => id === 'Underglow' } };
  return { asked, underglow, volume: new Volume(underglow, helper) };
};

test('the volume is the playing app\'s', async () => {
  const { asked, volume } = make('SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify');
  assert.equal(await volume.read(), 0.4);
  await volume.set(0.7);
  assert.deepEqual(asked, [{ app: 'Spotify' }, { app: 'Spotify', value: 0.7 }]);
});
test('a quick drag ends where the slider was let go', async () => {
  const { asked, volume } = make('Spotify.exe');
  const first = volume.set(0.1);
  for (const v of [0.2, 0.3, 0.9]) volume.set(v);
  await first;
  assert.deepEqual(asked.map((c) => c.value), [0.1, 0.9]);
});
test('with nothing playing: the app that played last, or none', async () => {
  const { asked, underglow, volume } = make(null);
  assert.equal(await volume.read(), null);
  await volume.set(0.5);
  assert.equal(asked.length, 0);
  underglow.nowPlaying.song = { app: 'Spotify.exe' }; await volume.read();
  underglow.nowPlaying.song = null; await volume.set(2);
  assert.deepEqual(asked.at(-1), { app: 'Spotify', value: 1 });
});
