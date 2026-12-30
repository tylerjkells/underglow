// Underglow's settings, in settings.json in the app's data folder, in the same shape iBaila keeps them. Edited from the
// tray and the settings window, or by hand: changes to the file while Underglow runs are picked up at once.
// Anything not yet set is taken from iBaila's own settings, if it is installed, so Underglow starts out set up the same.
const fs = require('fs');
const path = require('path');
const { app, screen } = require('electron');
const { playerOf } = require('./players');
const { EventEmitter } = require('events');

/** Everything besides the light's own style (engine.js DEFAULT_STYLE), as iBaila sets it out of the box. */
const APP_DEFAULTS = {
  onlyOnDesktop: false,
  mainDisplay: null,
  hiddenDisplays: [],
  desktop: {
    isOn: true, size: 0.45, tilt: 0.5, sideCards: 2, glassBrightness: 0.6, frost: 0.35, locked: false, mini: false,
    hidesLyricsCard: false, place: null, lyricsFont: 'Georgia', lyricsLook: 'fisheye', lyricsFonts: {}, player: 'albums',
  },
  playlist: { isOn: true, side: 'left', tilt: 1, size: 0.4, rows: 8, locked: false, place: null, list: null },
  general: { startLater: false, language: 'en', shortcuts: true, updates: true },
  energy: { saveOnBattery: true, stillInLowPower: true, restWhenAway: true, hideInFullScreen: false, optimize: false },
  // Care for OLED screens (main/screencare.js): `away` in minutes, 0 for never.
  screenCare: { isOn: true, dim: true, away: 10 },
  tray: { artworkIcon: true, shape: 'rounded', ring: true, ringThickness: 0.5, ringGlow: 0.6, ringPulse: true },
  wallpaper: { isOn: true, darkness: 0.5, videoIsOn: false, video: null },
  soundEffects: {},
  // The song's words in a corner, over the apps (main/cornerlyrics.js): `when` 'covered' (apps hide the player) or 'always'.
  cornerLyrics: { isOn: true, corner: 'bottomRight', when: 'covered', size: 0.5, backdrop: true, useArtworkColor: true, showSong: true, controls: false },
  // The notch (main/notch.js): `shape` 'notch' or 'pill', `openOn` 'hover' or 'click'; what it shows, and its tabs.
  notch: {
    isOn: true, shape: 'notch', size: 0.4, openOn: 'hover', hideInFullScreen: true, tellSongs: true, tellClaude: true, chatModel: 'sonnet',
    weather: true, calendar: true, focus: true, shelf: true, notes: true, sound: true, claude: true,
  },
  // The bar along the top (main/topbar.js) and the dock (main/dock.js), `look` 'clear' or 'black'. Both wait while
  // MyDockFinder runs. `behavior` 'stay' floats over the windows, 'smart' goes while one is under it, 'hide' whenever not used; `pins` and the launchpad's
  // `favorites` [{ name, id | path }], pins
  // null for those on Windows' taskbar.
  bar: { isOn: false, look: 'clear', match: true, weather: true, tray: true, bluetooth: true, network: true, sound: true, search: true, seconds: false },
  dock: { isOn: false, look: 'clear', size: 0.4, magnify: 0.6, behavior: 'stay', previews: true, launchpad: true, trash: true, hideTaskbar: true, pins: null, favorites: [] },
  clock: {
    isOn: true, size: 0.5, stretch: 0.55, weight: 0.3, tint: 0.45, useArtworkColor: true, showDate: true, locked: false,
    place: null,
  },
  // Underglow's own headlines widget (main/news.js): sources by id (main/newsfeeds.js), the user's feeds { url, name },
  // topics and muted words as written.
  news: {
    isOn: true, sources: ['nyt', 'npr', 'verge', 'pitchfork'], feeds: [], topics: [], mute: [], onlyTopics: false,
    rows: 3, pages: 5, seconds: 10, size: 0.5, showClock: true, showDate: true, useArtworkColor: true, locked: false,
    place: null,
  },
  // Underglow's own widgets (main/underglowwidget.js and one file each). `place` is always where the window stands; the weather's
  // city is `city` { name, lat, lon }, the calendars { name, url } (private links: kept here only), the teams
  // { sport, league, id, name, abbr }.
  weather: { isOn: true, city: null, units: 'auto', showHours: true, showDays: true, size: 0.5, useArtworkColor: true, backdrop: false, locked: false, place: null },
  system: { isOn: true, cpu: true, memory: true, gpu: true, network: true, disk: true, size: 0.5, useArtworkColor: true, backdrop: false, locked: false, place: null },
  calendar: { isOn: true, calendars: [], days: 7, count: 6, size: 0.5, useArtworkColor: true, backdrop: false, locked: false, place: null },
  listening: { isOn: true, size: 0.5, useArtworkColor: true, backdrop: false, locked: false, place: null },
  visualizer: { isOn: true, look: 'ribbon', showSong: true, size: 0.5, useArtworkColor: true, backdrop: false, locked: false, place: null },
  scores: { isOn: true, teams: [], size: 0.5, useArtworkColor: true, backdrop: false, locked: false, place: null },
  focus: {
    isOn: true, focus: 25, short: 5, long: 15, rounds: 4, pauseMusic: true, chime: true, auto: true,
    size: 0.5, useArtworkColor: true, backdrop: false, locked: false, place: null,
  },
};
/** The widgets' places suit a very wide screen. On a narrower one they would lie over the player and each other, so
 *  there a first run starts with them off, to be turned on one by one (the tray's Widgets menu) and put in place. */
const WIDGETS_NEED_WIDTH = 4000;
/** Underglow's own widgets, in the order the settings and the tray list them. */
const WIDGETS = [['weather', 'Weather'], ['calendar', 'Calendar'], ['scores', 'Scores'], ['listening', 'Your listening'], ['visualizer', 'Visualizer'], ['system', 'System'], ['focus', 'Focus timer']];
const NESTED = ['primary', 'secondary', 'desktop', 'playlist', 'general', 'energy', 'screenCare', 'tray', 'wallpaper', 'soundEffects', 'cornerLyrics', 'notch', 'bar', 'dock', 'clock', 'news', ...WIDGETS.map(([part]) => part)];
// iBaila's own bookkeeping, and its paid packs' and license's: never taken from its settings.
const NOT_TAKEN = new Set(['lyricalNews', 'stylishNews', 'welcomed', 'revision', 'lyricsSyncAsked']);

const plain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** `patch` laid over `base` as deep as it reaches; lists are replaced whole. */
function deepMerge(base, patch) {
  const out = { ...base };
  for (const [key, value] of Object.entries(patch || {})) {
    out[key] = plain(value) && plain(base?.[key]) ? deepMerge(base[key], value) : value;
  }
  return out;
}

/** True for {} and for objects holding only such stray empties under top-level names. */
const strayEmpty = (v) => plain(v) && Object.entries(v).every(([k, inner]) => NESTED.includes(k) && strayEmpty(inner));

/** A nested setting without the stray empties an earlier merge nested inside it (at any depth). */
function withoutStrays(object) {
  const out = {};
  for (const [key, value] of Object.entries(object)) {
    if (NESTED.includes(key) && strayEmpty(value)) continue;
    out[key] = plain(value) ? withoutStrays(value) : value;
  }
  return out;
}

class Settings extends EventEmitter {
  constructor(lightDefaults) {
    super();
    this.defaults = { ...lightDefaults, ...APP_DEFAULTS };
    this.file = path.join(app.getPath('userData'), 'settings.json');
    this.current = null;
    this.lastWritten = '';
    this.saveTimer = null;
  }

  load() {
    let saved = {};
    let firstRun = false;
    try {
      saved = JSON.parse(fs.readFileSync(this.file, 'utf8').replace(/^﻿/, ''));
    } catch (error) {
      firstRun = error.code === 'ENOENT';
      if (!firstRun) {
        console.warn('[settings] unreadable, starting afresh:', error.message);
        try { fs.copyFileSync(this.file, `${this.file}.broken`); } catch { /* nothing to keep */ }
      }
    }
    // What Underglow hasn't set yet comes from iBaila's settings, the rest from the defaults.
    const theirs = this.fromIBaila();
    const filled = { ...saved };
    for (const [key, value] of Object.entries(theirs)) if (!(key in filled)) filled[key] = value;
    if (firstRun && screen.getPrimaryDisplay().workArea.width < WIDGETS_NEED_WIDTH) {
      for (const [part] of WIDGETS) filled[part] = { ...filled[part], isOn: false };
    }
    this.current = this.clean(this.merge(this.defaults, filled));
    this.saveNow();
    return this.current;
  }

  fromIBaila() {
    try {
      const theirs = JSON.parse(fs.readFileSync(path.join(app.getPath('appData'), 'iBaila', 'settings.json'), 'utf8').replace(/^﻿/, ''));
      return Object.fromEntries(Object.entries(theirs).filter(([key]) => !NOT_TAKEN.has(key)));
    } catch {
      return {};
    }
  }

  /** Patches go in as deep as they reach (pages send `{ desktop: { lyricsFonts: { neon: 'Impact' } } }`); lists are
   *  replaced whole. */
  merge(base, patch) {
    const out = deepMerge(base, patch);
    for (const key of NESTED) if (!plain(out[key])) out[key] = { ...(base[key] || {}) };
    return out;
  }

  /** Only what Underglow has: the albums player or one of Underglow's own designs (main/players.js), never one of iBaila's paid
   *  Stylish designs. And the empty
   *  { primary: {}, desktop: {}, … } an earlier version left inside the nested settings, taken out. */
  clean(settings) {
    for (const key of NESTED) if (plain(settings[key])) settings[key] = withoutStrays(settings[key]);
    settings.desktop.player = playerOf(settings.desktop.player);
    return settings;
  }

  get() { return this.current || this.load(); }

  set(patch) {
    this.current = this.clean(this.merge(this.get(), patch));
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.saveNow(), 300);
    this.emit('change', this.current);
    return this.current;
  }

  saveNow() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      this.lastWritten = JSON.stringify(this.current, null, 2);
      fs.writeFileSync(this.file, this.lastWritten);
    } catch (error) {
      console.error('[settings] could not save:', error.message);
    }
  }

  /** The file edited by hand: read again once the editor has finished writing it. A half-written file is skipped. */
  watch() {
    let timer = null;
    fs.watch(path.dirname(this.file), (_event, name) => {
      if (name !== path.basename(this.file)) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        let text;
        try { text = fs.readFileSync(this.file, 'utf8'); } catch { return; }
        if (text === this.lastWritten) return;
        try {
          this.current = this.clean(this.merge(this.defaults, JSON.parse(text.replace(/^﻿/, ''))));
          this.lastWritten = text;
          this.emit('change', this.current);
        } catch (error) {
          console.warn('[settings] the file has a mistake, ignored until fixed:', error.message);
        }
      }, 200);
    });
  }
}

module.exports = { Settings, WIDGETS };
