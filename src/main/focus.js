// The focus timer (widgets/focus.html): work in rounds (25 minutes, then a 5-minute break; a long break after every
// fourth), counted here so it keeps time with the widget covered. With "Pause music on breaks" on, the music is paused
// when a break starts and played again when the next round of focus does, only if it was Underglow that paused it.
const { UnderglowWidget } = require('./underglowwidget');

const MINUTE = 60 * 1000;
const PHASES = { focus: 'Focus', short: 'Short break', long: 'Long break' };

class Focus extends UnderglowWidget {
  constructor(underglow) {
    super(underglow, { part: 'focus', title: 'Focus Timer', size: { width: 260, height: 300 }, defaultPlace: [0.8, 0.64] });
    this.phase = 'focus';
    this.round = 1;
    this.clockRunning = false;
    this.fresh = true;          // none of this part's time used yet: a new length in the settings applies to it
    this.endsAt = 0;
    this.leftMs = 0;
    this.chimes = 0;
    this.pausedMusic = false;
    this.today = { day: new Date().toDateString(), rounds: 0, minutes: 0 };
    this.leftMs = this.lengthOf('focus');
  }

  lengthOf(phase) {
    const s = this.settings();
    const minutes = { focus: s.focus, short: s.short, long: s.long }[phase];
    return Math.min(Math.max(Number(minutes) || 25, 1), 180) * MINUTE;
  }

  rounds() { return Math.min(Math.max(Number(this.settings().rounds) || 4, 2), 8); }

  stop() {
    super.stop();
    clearTimeout(this.ending);
    this.pause();
  }

  // ---- the clock ----

  begin() {
    if (this.clockRunning) return;
    this.clockRunning = true;
    this.fresh = false;
    this.endsAt = Date.now() + this.leftMs;
    clearTimeout(this.ending);
    this.ending = setTimeout(() => this.finish(), this.leftMs);
    this.music();
    this.publish();
  }

  pause() {
    if (!this.clockRunning) return;
    this.clockRunning = false;
    clearTimeout(this.ending);
    this.leftMs = Math.max(0, this.endsAt - Date.now());
    this.publish();
  }

  /** The time is up: a chime, and on to what's next. */
  finish() {
    clearTimeout(this.ending);
    if (this.phase === 'focus') {
      const day = new Date().toDateString();
      if (this.today.day !== day) this.today = { day, rounds: 0, minutes: 0 };
      this.today.rounds++;
      this.today.minutes += Math.round(this.lengthOf('focus') / MINUTE);
    }
    if (this.settings().chime !== false) this.chimes++;
    this.next(true);
  }

  /** The next part: a break after focus (a long one after the last round), focus after a break. */
  next(timeUp) {
    clearTimeout(this.ending);
    this.clockRunning = false;
    if (this.phase === 'focus') this.phase = this.round >= this.rounds() ? 'long' : 'short';
    else {
      this.round = this.phase === 'long' ? 1 : this.round + 1;
      this.phase = 'focus';
    }
    this.leftMs = this.lengthOf(this.phase);
    this.fresh = true;
    if (timeUp && this.settings().auto !== false) this.begin();
    else { this.music(); this.publish(); }
  }

  /** On a break, the music rests; back to focus, it plays again, if Underglow stopped it. */
  music() {
    if (this.settings().pauseMusic === false) return;
    const playing = Boolean(this.underglow.nowPlaying?.song?.playing);
    if (this.phase !== 'focus' && this.clockRunning && playing) {
      this.command('pause');
      this.pausedMusic = true;
    } else if (this.phase === 'focus' && this.clockRunning && this.pausedMusic) {
      this.pausedMusic = false;
      if (!playing) this.command('play');
    }
  }

  command(text) { this.underglow.nowPlaying.command(text); }

  act(action) {
    if (action === 'toggle') { if (this.clockRunning) this.pause(); else this.begin(); } else if (action === 'skip') this.next(false);
    else if (action === 'reset') {
      clearTimeout(this.ending);
      this.clockRunning = false;
      this.phase = 'focus';
      this.round = 1;
      this.leftMs = this.lengthOf('focus');
      this.fresh = true;
      this.publish();
    }
  }

  changed() {
    if (this.fresh) this.leftMs = this.lengthOf(this.phase);
    this.publish();
  }

  data() {
    const day = new Date().toDateString();
    const today = this.today.day === day ? this.today : { rounds: 0, minutes: 0 };
    return {
      phase: this.phase,
      label: PHASES[this.phase],
      running: this.clockRunning,
      endsAt: this.clockRunning ? this.endsAt : null,
      leftMs: this.clockRunning ? null : this.leftMs,
      totalMs: this.lengthOf(this.phase),
      round: this.round,
      rounds: this.rounds(),
      chimes: this.chimes,
      today: today.rounds,
      todayMinutes: today.minutes,
    };
  }

  menuItems() {
    return [
      { label: this.clockRunning ? 'Pause' : 'Start', click: () => this.act('toggle') },
      { label: 'Skip to Next', click: () => this.act('skip') },
      { label: 'Start Over', click: () => this.act('reset') },
    ];
  }
}

module.exports = { Focus };
