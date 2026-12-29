// Windows moves the windows along a screen's edge when a bar there takes room or gives it back (MyDockFinder's,
// Underglow's own), and doesn't move them back, nor always says so. Those that belong at the edge are put back at once.
const { screen } = require('electron');

const SETTLE_MS = 40;
const SLOWEST_MS = 2000;     // against something that insists: slower and slower, but never given up
const LOOK_MS = 3000;        // looked at anyway, in case Windows didn't say
const CALM_MS = 3000;

function holdPlace(win, boundsOf) {
  let timer = null, times = 0, last = 0;
  const check = () => {
    timer = null;
    if (win.isDestroyed()) return;
    const wanted = boundsOf(), now = win.getBounds();
    // By its corner: a window may be let no smaller than Windows allows.
    if (!wanted || (now.x === wanted.x && now.y === wanted.y)) return;
    if (Date.now() - last > CALM_MS) times = 0;
    last = Date.now();
    times++;
    win.setBounds(wanted);
    soon();
  };
  const soon = () => { timer ||= setTimeout(check, Math.min(SETTLE_MS * 2 ** Math.max(times - 3, 0), SLOWEST_MS)); };
  const look = setInterval(soon, LOOK_MS);
  win.on('move', soon);
  screen?.on('display-metrics-changed', soon);
  win.on('closed', () => { clearTimeout(timer); clearInterval(look); screen?.removeListener('display-metrics-changed', soon); });
}

module.exports = { holdPlace };
