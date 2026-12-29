// Care for OLED screens, which wear where the same bright thing stands for hours. While Underglow shows:
//   - all its windows drift about their places, a pixel at a time (driftpath.js);
//   - what stands still dims, and lights up again as the pointer comes near it;
//   - the edge light goes out some minutes after the music stops (at rest it would glow on in one spot);
//   - with no key or mouse for a while, what stands still fades out, until the first move. The player and the
//     playlist stay, dimmed, while music plays.
// Settings: screenCare { isOn, dim, away (minutes, 0 for never) }.
const { powerMonitor, screen } = require('electron');
const { driftAt, ACROSS, DOWN } = require('./driftpath');

const LOOK_MS = 300;
const STEP_MS = 15000;
const DIMMED = 0.65;
const NEAR_PX = 60;
const LIT_MS = 60000;                  // lit this long after the pointer was near
const LIGHT_OUT_MS = 5 * 60 * 1000;    // the edge light, after the music stopped
const WITH_MUSIC = new Set(['desktop', 'playlist', 'visualizer', 'notch']);

/** How bright a window is to be, 0 to 1. */
function brightnessOf({ part, dim, away, playing, lit }) {
  const isAlive = playing && WITH_MUSIC.has(part);
  if (away) return isAlive ? DIMMED : 0;
  if (!dim || lit || (isAlive && part !== 'playlist')) return 1;
  return DIMMED;
}

class ScreenCare {
  constructor(underglow) {
    this.underglow = underglow;
    this.step = this.stepNow();
    this.away = false;
    this.lightOut = false;
    this.stoppedAt = Date.now();
    this.pointer = null;
    this.windows = new WeakMap();   // window → { litUntil, told }
    this.idle = () => powerMonitor.getSystemIdleTime();
    this.timer = setInterval(() => this.look(), LOOK_MS);
  }

  settings() { return this.underglow.settings.get().screenCare; }
  stepNow() { return Math.floor(Date.now() / STEP_MS); }

  /** How far the windows stand off their places now. */
  offset() { return this.settings().isOn ? driftAt(this.step) : { x: 0, y: 0 }; }

  /** The room the drift needs at the screen's edges. */
  room() { return this.settings().isOn ? { x: ACROSS, y: DOWN } : { x: 0, y: 0 }; }

  shown() {
    const { desk, notch, bar, dock, widgets } = this.underglow;
    return [['desktop', desk], ['notch', notch || {}], ['bar', bar || {}], ['dock', dock || {}], ...widgets.map((w) => [w.part, w])].filter(([, w]) => w.win && !w.win.isDestroyed());
  }

  /** Switched on or off, or a step on: every window to where it stands now. */
  move() {
    const { desk, widgets, cornerLyrics, notch, bar, dock } = this.underglow;
    notch?.fit();
    dock?.fit();
    bar?.drift();
    if (desk.win) desk.fitWindow();
    for (const w of widgets) if (w.win) w.placeAt(w.win.getBounds());
    if (cornerLyrics?.win) cornerLyrics.fit();
  }

  sync() { this.move(); this.look(); }

  look() {
    const { isOn, dim, away } = this.settings();
    const now = Date.now();
    const step = this.stepNow();
    if (step !== this.step) { this.step = step; if (isOn) this.move(); }

    const playing = Boolean(this.underglow.nowPlaying.state.playing);
    if (playing) this.stoppedAt = null; else this.stoppedAt ??= now;
    const wasAway = this.away;
    this.away = Boolean(isOn && away > 0 && this.idle() >= away * 60);
    if (wasAway !== this.away) this.underglow.notch?.update();
    const isBack = wasAway && !this.away;   // all lit for a while, not only what the pointer is near
    const lightOut = Boolean(isOn && !playing && (this.away || now - this.stoppedAt > LIGHT_OUT_MS));
    if (lightOut !== this.lightOut) { this.lightOut = lightOut; this.underglow.relight(); }

    const p = screen.getCursorScreenPoint();
    const moved = !this.pointer || p.x !== this.pointer.x || p.y !== this.pointer.y;
    this.pointer = p;
    for (const [part, { win }] of this.shown()) {
      if (win.webContents.isLoading()) continue;
      let state = this.windows.get(win);
      if (!state) this.windows.set(win, state = { litUntil: now + LIT_MS, told: 1 });
      if (moved) {
        const b = win.getBounds();
        if (p.x > b.x - NEAR_PX && p.x < b.x + b.width + NEAR_PX && p.y > b.y - NEAR_PX && p.y < b.y + b.height + NEAR_PX) state.litUntil = now + LIT_MS;
      }
      if (isBack) state.litUntil = now + LIT_MS;
      const brightness = isOn ? brightnessOf({ part, dim, away: this.away, playing, lit: now < state.litUntil }) : 1;
      if (brightness !== state.told) { state.told = brightness; win.webContents.send('brightness', brightness); }
    }
  }
}

module.exports = { ScreenCare, brightnessOf, DIMMED };
