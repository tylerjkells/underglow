// The mouse button on Underglow's desktop windows, which never take the focus. Windows can drop the press on such a window
// while the moves after it and the release still come: the press is then made up, so the page's clicks and drags start
// on the first try. And a release that never came (let go over another window) is made up too.

const LOOSE_MOVES = 4;   // this many moves in a row without the button: it was let go elsewhere

/** Whether a move came with the left button held. Electron says so in `button`; `modifiers` is empty for real moves. */
const isHeld = (input) => input.button === 'left' || (input.modifiers || []).includes('leftbuttondown');
const placeOf = (input) => ({ x: input.x ?? 0, y: input.y ?? 0, globalX: input.globalX ?? 0, globalY: input.globalY ?? 0 });

/** A pointer that came in with the button already held is dragging something of another app's: left alone. */
function keepPresses(contents, isMoving) {
  let down = false;
  let loose = 0;
  let rested = null;   // where the pointer last was over this window with no button held
  const made = [];     // the made-up events: Electron tells of them here too, and they are let go by
  const make = (type, where) => { made.push(type); contents.sendInputEvent({ type, ...where, button: 'left', clickCount: 1 }); };

  contents.on('input-event', (_event, input) => {
    if (made.length && input.type === made[0]) { made.shift(); return; }
    if (input.type === 'mouseDown') { if (input.button === 'left') { down = true; loose = 0; } return; }
    if (input.type === 'mouseLeave') { if (!down) rested = null; return; }
    if (input.type === 'mouseUp') {
      if (input.button === 'right' || input.button === 'middle') return;
      if (!down) { make('mouseDown', placeOf(input)); make('mouseUp', placeOf(input)); }
      down = false;
      loose = 0;
      rested = placeOf(input);
      return;
    }
    if (input.type !== 'mouseMove') return;
    if (isHeld(input)) {
      loose = 0;
      if (down || !rested || isMoving()) return;
      down = true;
      make('mouseDown', rested);
      return;
    }
    // A single move can come without its button as the window moves: only several in a row say it was let go.
    if (down && ++loose < LOOSE_MOVES) return;
    if (down) { down = false; loose = 0; make('mouseUp', placeOf(input)); }
    rested = placeOf(input);
  });
}

module.exports = { keepPresses };
