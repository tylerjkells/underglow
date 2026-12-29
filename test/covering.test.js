const test = require('node:test');
const assert = require('node:assert');
const { hides } = require('../src/main/covering');

const area = { x: 0, y: 24, width: 5120, height: 1416 };
/** A window as the helper gives it: its rounded corners left out. */
const rounded = (x, y, w, h, c = 8) => [[x, y + c, w, h - 2 * c], [x + c, y, w - 2 * c, c], [x + c, y + h - c, w - 2 * c, c]];
const left = rounded(0, 24, 2560, 1416);
const right = rounded(2560, 24, 2560, 1416);

test('one maximized window hides the display', () => assert.equal(hides([[0, 24, 5120, 1416]], area, 9), true));
test('two windows side by side hide it', () => assert.equal(hides([...left, ...right], area, 9), true));
test('four windows in the corners hide it', () => assert.equal(hides([...rounded(0, 24, 2560, 708), ...rounded(2560, 24, 2560, 708), ...rounded(0, 732, 2560, 708), ...rounded(2560, 732, 2560, 708)], area, 9), true));
test('one half alone does not', () => assert.equal(hides(right, area, 9), false));
test('a gap to see through does not', () => assert.equal(hides([...rounded(0, 24, 2500, 1416), ...right], area, 9), false));
test('a window short of the bottom does not', () => assert.equal(hides([...left, ...rounded(2560, 24, 2560, 1300)], area, 9), false));
test('nothing open does not', () => assert.equal(hides([], area, 9), false));
test('a window on another display does not count', () => assert.equal(hides([...left, [5120, 24, 2560, 1416]], area, 9), false));
