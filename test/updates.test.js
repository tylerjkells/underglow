const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { Updates } = require('../src/main/updates');

const DAY = 24 * 60 * 60 * 1000;
/** An updater that is this test; `answer` is what a check finds. */
function updatesOf({ answer, kept, version = '0.9.0' } = {}) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'underglow-updates-')), 'updates.json');
  if (kept) fs.writeFileSync(file, JSON.stringify(kept));
  const t = { clock: 10 * DAY, checks: 0, downloads: 0, installs: [], quits: 0, offers: [], on: true, answer };
  const updater = Object.assign(new EventEmitter(), {
    async checkForUpdates() { t.checks++; if (t.answer instanceof Error) { updater.emit('error', t.answer); throw t.answer; } updater.emit(t.answer ? 'update-available' : 'update-not-available', { version: t.answer }); },
    async downloadUpdate() { t.downloads++; },
    install: (...args) => { t.installs.push(args); return true; },
  });
  const make = () => { const u = new Updates({ updater, version, file, isOn: () => t.on, quit: (then) => { t.quits++; then(); }, now: () => t.clock }); u.on('offer', (v) => t.offers.push(v)); return u; };
  return { t, updater, file, make, updates: make() };
}

test('a newer version is offered, and nothing is fetched until asked', async () => {
  const { t, updater, updates } = updatesOf({ answer: '0.10.0' });
  assert.deepStrictEqual([updater.autoDownload, updater.autoInstallOnAppQuit, updater.allowDowngrade], [false, false, false]);
  await updates.look();
  assert.deepStrictEqual([updates.prompt.kind, updates.prompt.version, t.offers, t.downloads], ['ready', '0.10.0', ['0.10.0'], 0]);
  updates.get();
  updater.emit('download-progress', { percent: 41.7 });
  assert.deepStrictEqual([updates.state.kind, updates.state.percent, t.downloads], ['getting', 41, 1]);
  updater.emit('update-downloaded', {});
  // Silent, and the app started again.
  assert.deepStrictEqual([updates.state.kind, t.quits, t.installs], ['installing', 1, [[true, true]]]);
});

test('a download never asked for is never installed', () => {
  const { t, updater } = updatesOf({ answer: '0.10.0' });
  updater.emit('update-downloaded', {});
  assert.deepStrictEqual([t.quits, t.installs], [0, []]);
});

test('Later keeps it quiet for a day, over a restart too, but not for a newer one', async () => {
  const { t, updates, make } = updatesOf({ answer: '0.10.0' });
  await updates.check();
  updates.later();
  assert.deepStrictEqual([updates.prompt, updates.isOffered], [null, true]);
  const again = make();
  await again.check();
  assert.strictEqual(again.prompt, null);
  t.clock += DAY + 1;
  assert.strictEqual(again.prompt.version, '0.10.0');
  again.later();
  t.answer = '0.11.0';
  await again.check();
  assert.strictEqual(again.prompt.version, '0.11.0');
});

test('it looks once a day, and only if allowed', async () => {
  const { t, updates } = updatesOf();
  t.on = false; updates.look(); assert.strictEqual(t.checks, 0);
  t.on = true; updates.look(); updates.look(); assert.strictEqual(t.checks, 1);
  t.clock += DAY; updates.look(); assert.strictEqual(t.checks, 2);
});

test('a releases page it can’t see: quiet by itself, said when asked', async () => {
  const { updates } = updatesOf({ answer: new Error('404') });
  await updates.check();
  assert.deepStrictEqual([updates.state.kind, updates.prompt], ['none', null]);
  await updates.check(true);
  assert.deepStrictEqual([updates.state.kind, updates.prompt], ['unreachable', null]);
});

test('asked, with nothing newer; and a download that fails can be tried again', async () => {
  const { t, updater, updates } = updatesOf();
  await updates.check(true);
  assert.strictEqual(updates.state.kind, 'newest');
  t.answer = '0.10.0';
  await updates.check(true);
  updates.get();
  updater.emit('error', new Error('net::ERR'));
  assert.deepStrictEqual([updates.prompt.kind, updates.prompt.version], ['failed', '0.10.0']);
  updates.get();
  assert.deepStrictEqual([updates.state.kind, t.downloads, t.installs.length], ['getting', 2, 0]);
});

test('after an update it says so once; a first run says nothing', () => {
  const said = (kept) => { const { updates, make } = updatesOf({ kept }); const heard = []; for (const u of [updates, make()]) { u.on('updated', (v) => heard.push(v)); } updates.start(); updates.stop(); return heard; };
  assert.deepStrictEqual(said({ ranLast: '0.8.0' }), ['0.9.0']);
  assert.deepStrictEqual(said(undefined), []);
});
