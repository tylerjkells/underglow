const test = require('node:test');
const assert = require('node:assert');
const Module = require('module');
const load = Module._load;
const area = { x: 0, y: 0, width: 1000, height: 28 };
Module._load = function (name, ...rest) { return name === 'electron' ? { ipcMain: { on() {} }, screen: { on() {}, dipToScreenRect: (_w, r) => r, screenToDipRect: (_w, r) => r } } : load.call(this, name, ...rest); };
const { TopBar, isLight } = require('../src/main/topbar');
Module._load = load;

function barWith(style) {
  const asked = [], heard = {};
  const bar = new TopBar({
    settings: { get: () => ({ bar: style }) }, desk: { display: () => ({ bounds: area, scaleFactor: 1 }) },
    panels: { handle() {} }, shell: { on: (name, f) => { heard[name] = f; }, status: {}, front: null, helper: { child: true, ask: async (m) => { asked.push(m); return {}; } } },
  });
  bar.win = { isDestroyed: () => false, webContents: { send() {} } };
  return { bar, asked, heard };
}

test('dark words on a light app, light ones on a dark app', () => {
  assert.ok(isLight('#faf9f5') && isLight('#ffffff') && isLight('#808080'));
  assert.ok(!isLight('#262624') && !isLight('#000000') && !isLight('#005a9e'));
});

test('the bar takes the color of the app that fills the screen, and gives it up on the desktop', () => {
  const { bar, asked, heard } = barWith({ look: 'clear', match: true });
  bar.followTint();
  assert.deepStrictEqual(asked, [{ do: 'tint', on: true, x: 0, y: 32, w: 1000, h: 40 }]);
  bar.followTint();
  assert.strictEqual(asked.length, 1, 'asked once');
  heard.tint('#faf9f5');
  assert.deepStrictEqual(bar.model().tint, { color: '#faf9f5', isLight: true });
  heard.tint(null);
  assert.strictEqual(bar.model().tint, null);
});

test('switched off, or on the black look, no color is looked for', () => {
  const style = { look: 'clear', match: true };
  const { bar, asked, heard } = barWith(style);
  bar.followTint(); heard.tint('#262624');
  style.look = 'black'; bar.followTint();
  assert.strictEqual(asked.at(-1).on, false);
  assert.strictEqual(bar.model().tint, null);
  style.look = 'clear'; bar.followTint();
  assert.strictEqual(asked.at(-1).on, true);
  style.match = false; bar.followTint();
  assert.strictEqual(asked.at(-1).on, false);
});
