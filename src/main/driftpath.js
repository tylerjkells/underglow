// Where Underglow's windows stand off their places at each step of their slow drift, so no thin bright line stays on the
// same pixels of an OLED screen. Back and forth, across and down at rates that don't meet: over a few hours every
// spot of the area is stood on about as long as the next. Never more than a pixel at a time, so it isn't seen.
const ACROSS = 14;   // this far to either side, in pixels: several times the width of the widgets' lines and letters
const DOWN = 10;
const PACE = 0.618;  // the way down, to one step across

/** A walk from 0 to `reach`, back through to -`reach`, and again. */
function backAndForth(step, reach) {
  const at = (((step + reach) % (4 * reach)) + 4 * reach) % (4 * reach);
  return at <= 2 * reach ? at - reach : 3 * reach - at;
}
const driftAt = (step) => ({ x: Math.round(backAndForth(step, ACROSS)), y: Math.round(backAndForth(step * PACE, DOWN)) });

module.exports = { driftAt, ACROSS, DOWN };
