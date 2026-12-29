const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('events');
const { holdPlace } = require('../src/main/holdplace');

function fake(t) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'] });
  const win = new EventEmitter();
  const state = { at: { x: 0, y: 0, width: 100, height: 39 }, sets: 0 };
  win.isDestroyed = () => false;
  win.getBounds = () => state.at;
  win.setBounds = (b) => { state.sets++; state.at = { ...b, height: 39 }; };
  holdPlace(win, () => ({ x: 0, y: 0, width: 100, height: 28 }));
  return { win, state, push: () => { state.at = { ...state.at, y: 28 }; } };
}

test('a window Windows pushed from the edge goes back', (t) => {
  const { win, state, push } = fake(t);
  win.emit('move'); t.mock.timers.tick(50); assert.strictEqual(state.sets, 0, 'in its place');
  push(); win.emit('move'); win.emit('move'); t.mock.timers.tick(50);
  assert.deepStrictEqual([state.at.y, state.sets], [0, 1]);
  win.emit('closed');
});

test('pushed without a word, or many times over, it still ends up in its place', (t) => {
  const { win, state, push } = fake(t);
  push(); t.mock.timers.tick(3000); t.mock.timers.tick(50);
  assert.strictEqual(state.at.y, 0, 'nothing said');
  for (let i = 0; i < 40; i++) { push(); win.emit('move'); t.mock.timers.tick(50); }
  assert.ok(state.sets < 15, 'no tug of war');
  for (let i = 0; i < 5; i++) t.mock.timers.tick(2000);
  assert.strictEqual(state.at.y, 0, 'but not given up');
  win.emit('closed');
});
