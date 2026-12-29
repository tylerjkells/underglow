const test = require('node:test');
const assert = require('node:assert');
const { keepPresses } = require('../src/main/presses');

/** A page as Electron has it: what is sent to it is told of again as an input-event. Events are shaped as traced on
 *  Windows: a held move has button 'left' and no modifiers. */
function page() {
  let hear;
  const got = [];
  const contents = { on: (_name, f) => { hear = f; }, sendInputEvent: (e) => { got.push(`made ${e.type}`); hear({}, e); } };
  const real = (type, button, x = 0) => { if (type === 'mouseDown' || type === 'mouseUp') got.push(type); hear({}, { type, button, modifiers: [], x, y: 0 }); };
  const state = { moving: false };
  keepPresses(contents, () => state.moving);
  return {
    got, state,
    hover: (n = 3) => { for (let i = 0; i < n; i++) real('mouseMove', 'none', i); },
    held: (n = 10) => { for (let i = 0; i < n; i++) real('mouseMove', 'left', i); },
    down: (b = 'left') => real('mouseDown', b), up: (b = 'left') => real('mouseUp', b), leave: () => real('mouseLeave', 'none'),
  };
}

test('drag after drag is left as it is: nothing made up', () => {
  const p = page();
  for (let i = 0; i < 20; i++) { p.hover(); p.down(); p.held(); p.up(); }
  assert.deepEqual(p.got, Array.from({ length: 20 }, () => ['mouseDown', 'mouseUp']).flat());
});

test('a dropped press is made up once, as the held pointer first moves', () => {
  const p = page();
  p.hover(); p.held(); p.up();
  assert.deepEqual(p.got, ['made mouseDown', 'mouseUp']);
});

test('a dropped press without a move is a click', () => {
  const p = page();
  p.hover(); p.up();
  assert.deepEqual(p.got, ['mouseUp', 'made mouseDown', 'made mouseUp']);
});

test('one move without the button, now and then, ends no drag', () => {
  const p = page();
  p.hover(); p.down();
  for (let i = 0; i < 12; i++) { p.held(2); p.hover(1); }
  p.up();
  assert.deepEqual(p.got, ['mouseDown', 'mouseUp']);
});

test('a release that never came is made up, during a drag too', () => {
  const p = page();
  p.hover(); p.down(); p.held(); p.state.moving = true; p.hover(6);
  assert.deepEqual(p.got, ['mouseDown', 'made mouseUp']);
});

test("another app's drag passing over is left alone, and a right-click too", () => {
  const p = page();
  p.held(); p.leave();
  p.hover(); p.down('right'); p.up('right');
  assert.deepEqual(p.got, ['mouseDown', 'mouseUp']);
});
