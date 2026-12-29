// The volume slider on the player's bar: the volume of the app the song plays in, as Windows' Volume Mixer has it
// (helpers/volume.ps1), so other sounds stay as loud as they are.
const path = require('path');
const { Helper } = require('./helper');
const { exeOf } = require('./effects');

const WAIT_MS = 4000;

class Volume {
  constructor(underglow, helper = new Helper('volume', path.join(underglow.src, 'helpers', 'volume.ps1'))) {
    this.underglow = underglow;
    this.helper = helper;
    this.lastApp = null;
    this.wanted = null;    // { app, value }: the slider's newest place, while an earlier one is being set
    this.setting = false;
  }

  /** The program that plays (or played last), by its process's name; the user's own songs play in Underglow itself. */
  app() {
    const { nowPlaying, files } = this.underglow;
    const id = nowPlaying.song?.app;
    const app = files?.isOwn(id) ? path.basename(process.execPath, '.exe') : exeOf(id);
    if (app) this.lastApp = app;
    return this.lastApp;
  }

  /** 0 to 1; null when the app makes no sound on this PC. */
  async read() {
    const app = this.app();
    return app ? (await this.helper.ask({ app }, WAIT_MS)).volume ?? null : null;
  }

  /** Dragged quickly, only the newest place is set next: the sound keeps up with the slider. */
  async set(value) {
    const app = this.app();
    if (!app || !Number.isFinite(Number(value))) return;
    this.wanted = { app, value: Math.min(Math.max(Number(value), 0), 1) };
    if (this.setting) return;
    this.setting = true;
    while (this.wanted) {
      const next = this.wanted;
      this.wanted = null;
      const answer = await this.helper.ask(next, WAIT_MS);
      if (!answer.ok) console.warn(`[volume] ${next.app}: ${answer.error || 'no sound of its own found'}`);
    }
    this.setting = false;
  }

  stop() { this.helper.stop(); }
}

module.exports = { Volume };
