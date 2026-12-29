const test = require('node:test');
const assert = require('node:assert');
const Module = require('module');

// Electron isn't there under node: a stand-in with what panels.js asks of it.
const { EventEmitter } = require('events');
const ipcMain = new EventEmitter();
const load = Module._load;
Module._load = function (name, ...rest) { return name === 'electron' ? { ipcMain, app: { isPackaged: true }, shell: {} } : load.call(this, name, ...rest); };
const { Panels } = require('../src/main/panels');
Module._load = load;

function made() {
  let lost = 0;
  const panels = new Panels({ src: '', preload: '', i18n: () => null, onLost: () => { lost++; } });
  const written = [];
  panels.start = function () { this.host ||= { queue: [], startedAt: 0, server: { close() {} }, socket: { write: (line) => written.push(JSON.parse(line)), end() {} } }; };
  const win = panels.make({ page: 'dock/dock.html', bounds: { x: 1, y: 2, width: 3, height: 4 }, title: 'Dock' });
  return { panels, win, written, lost: () => lost };
}

test('a panel is used as a window is', () => {
  const { win, written } = made();
  assert.strictEqual(win.isVisible(), false);
  win.showInactive(); win.setBounds({ x: 5, y: 6, width: 7, height: 8 }); win.webContents.send('dock-over', { x: 1 });
  assert.strictEqual(win.isVisible(), true);
  assert.deepStrictEqual(win.getBounds(), { x: 5, y: 6, width: 7, height: 8 });
  assert.deepStrictEqual(written.map((m) => m.type), ['make', 'call', 'call', 'send']);
  let closed = 0; win.on('closed', () => closed++);
  win.destroy(); win.destroy();
  assert.deepStrictEqual([closed, win.isDestroyed(), win.isVisible()], [1, true, false]);
});

test('its page is heard and answered as any page, by its own webContents', async () => {
  const { panels, win, written } = made();
  let from; ipcMain.on('dock-do', (event, action, value) => { from = [event.sender === win.webContents, action, value]; });
  panels.heard({ type: 'ipc', id: win.id, channel: 'dock-do', args: ['click', 'a'] });
  assert.deepStrictEqual(from, [true, 'click', 'a']);
  panels.handle('dock-hello', (event) => (event.sender === win.webContents ? 'model' : null));
  panels.heard({ type: 'ask', id: win.id, seq: 9, channel: 'dock-hello', args: [] });
  await new Promise((r) => setImmediate(r));
  assert.deepStrictEqual(written.at(-1), { type: 'reply', seq: 9, value: 'model' });
});

test('a menu does what was picked, and nothing when nothing was', async () => {
  const { panels, win, written } = made();
  const did = [];
  const menu = [{ label: 'One', click: () => did.push('one') }, { type: 'separator' }, { label: 'Two', click: (i) => did.push(i.checked) }];
  let done = win.popup(menu, { x: 1.4, y: 2 });
  assert.deepStrictEqual(written.at(-1).items, [{ label: 'One' }, { type: 'separator' }, { label: 'Two' }]);
  panels.heard({ type: 'answer', seq: written.at(-1).seq, value: { n: 2, checked: true } }); await done;
  done = win.popup(menu); panels.heard({ type: 'answer', seq: written.at(-1).seq, value: null }); await done;
  assert.deepStrictEqual(did, [true]);
});

test('its process gone: the windows are closed, what waited is let go, and they are made again', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { panels, win, lost } = made();
  const waiting = win.popup([{ label: 'x' }]);
  t.mock.method(console, 'warn', () => {});
  panels.ended(panels.host, 1);
  await waiting;
  assert.strictEqual(win.isDestroyed(), true);
  t.mock.timers.tick(1000);
  assert.strictEqual(lost(), 1);
});

test('while Underglow closes, its panels are told nothing more, and no question is left waiting', async () => {
  const { panels, win, written } = made();
  const asked = panels.ask({ type: 'menu' });
  const before = written.length;
  panels.stop();
  win.webContents.send('dock-model', {});
  win.setBounds({ x: 0, y: 0, width: 1, height: 1 });
  assert.strictEqual(written.length, before);
  assert.strictEqual(await asked, null);
  assert.strictEqual(await panels.ask({ type: 'menu' }), null);
});
