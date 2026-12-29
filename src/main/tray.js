// Underglow's icon by the clock and its menu. With a song playing, the icon is its artwork in a ring of the light's colors
// that beats with the music (drawn in the audio window, light/trayicon.js); otherwise a plain ring.
const { Menu, Tray, ipcMain, nativeImage, shell, app } = require('electron');
const { ringIcon } = require('./icon');
const { WIDGETS } = require('./settings');
const { PLACES } = require('./cornerlyrics');

class UnderglowTray {
  /** `underglow`: the app's shared parts (settings, nowPlaying, looks, engine, style(), sendAudio(), openSettings()). */
  constructor(underglow) {
    this.underglow = underglow;
    this.tray = null;
    this.beats = null;      // the artwork icon at each step of the beat, once drawn
    this.drawing = 0;       // the drawing asked for last: older answers are let go
    ipcMain.on('tray-icons', (_event, answer) => this.took(answer));
    ipcMain.on('tray-beat', (_event, beat) => this.beat(beat));
  }

  start() {
    this.tray = new Tray(this.plainIcon());
    this.tray.setToolTip('Underglow');
    this.tray.on('click', () => (this.underglow.toggleSettings ? this.underglow.toggleSettings() : this.tray.popUpContextMenu()));
    this.refresh();
    this.draw();
  }

  plainIcon() {
    const s = this.underglow.settings.get();
    const toRgb = (hsb) => this.underglow.engine.hsbToRgb(hsb).map((c) => Math.round(c * 255));
    return ringIcon(toRgb(s.primary), toRgb(s.twoColors ? s.secondary : s.primary));
  }

  /** The icon for now: the artwork's, asked of the audio window, or the plain ring. Called when the song's artwork or
   *  the tray's settings change. */
  draw() {
    if (!this.tray) return;
    const s = this.underglow.settings.get();
    const artwork = this.underglow.nowPlaying.state.artwork;
    this.pulse();
    if (!s.tray.artworkIcon || !artwork) {
      this.beats = null;
      this.drawing++;
      this.tray.setImage(this.plainIcon());
      return;
    }
    this.underglow.sendAudio('tray-draw', { id: ++this.drawing, url: artwork, style: this.underglow.style() });
  }

  took({ id, beats }) {
    if (id !== this.drawing || !this.tray) return;
    if (!beats) { this.beats = null; this.tray.setImage(this.plainIcon()); return; }
    this.beats = beats.map(({ sizes }) => {
      const image = nativeImage.createEmpty();
      for (const [scale, dataURL] of Object.entries(sizes)) image.addRepresentation({ scaleFactor: Number(scale), dataURL });
      return image;
    });
    this.tray.setImage(this.beats[0]);
    if (!this.toldDrawn) { this.toldDrawn = true; console.log(`[tray] artwork icon drawn (${beats.length} beat steps)`); }
  }

  beat(beat) {
    if (this.beats && this.tray) this.tray.setImage(this.beats[Math.round(beat * 4)] || this.beats[0]);
  }

  /** The ring beats only with a song playing and the ring on: the audio window sends beats only then. */
  pulse() {
    const { tray } = this.underglow.settings.get();
    const on = Boolean(tray.artworkIcon && tray.ring && tray.ringPulse && this.underglow.nowPlaying.state.playing);
    this.underglow.sendAudio('tray-pulse', on);
    if (!on && this.beats && this.tray) this.tray.setImage(this.beats[0]);
  }

  refresh() {
    if (!this.tray) return;
    this.tray.setContextMenu(this.menu());
  }

  menu() {
    const { settings, nowPlaying, looks, updates } = this.underglow;
    const s = settings.get();
    const song = nowPlaying.state;
    const set = (patch) => settings.set(patch);
    const choice = (label, key, options) => ({
      label,
      submenu: options.map(([value, title]) => ({ label: title, type: 'radio', checked: s[key] === value, click: () => set({ [key]: value }) })),
    });
    // A slider as a few steps: the one nearest the current value is ticked; finer values in the settings window.
    const steps = (label, key, options) => {
      const nearest = options.reduce((a, b) => (Math.abs(b[0] - s[key]) < Math.abs(a[0] - s[key]) ? b : a))[0];
      return {
        label,
        submenu: options.map(([value, title]) => ({ label: title, type: 'radio', checked: value === nearest, click: () => set({ [key]: value }) })),
      };
    };
    const playingLine = song.title ? `${song.playing ? '▶' : '❚❚'}  ${song.title}${song.artist ? ` · ${song.artist}` : ''}` : 'Nothing playing';
    const toggle = (label, section, key) => ({
      label, type: 'checkbox', checked: Boolean(s[section][key]), click: (item) => set({ [section]: { [key]: item.checked } }),
    });

    const { shortcuts, switcher, cornerLyrics } = this.underglow;
    const corner = (patch) => set({ cornerLyrics: patch });
    const words = {
      label: 'Lyrics over apps',
      submenu: [
        { label: 'Show', type: 'checkbox', checked: s.cornerLyrics.isOn, click: (item) => corner({ isOn: item.checked }), ...shortcuts?.menuKeys('cornerToggle') },
        { label: 'Next corner', click: () => cornerLyrics.move(), ...shortcuts?.menuKeys('corner') },
        { type: 'separator' },
        ...PLACES.filter(([id]) => id !== 'notch' || s.notch.isOn).map(([id, title]) => ({ label: title, type: 'radio', checked: s.cornerLyrics.corner === id, click: () => corner({ corner: id, isOn: true }) })),
      ],
    };

    return Menu.buildFromTemplate([
      { label: playingLine.length > 60 ? `${playingLine.slice(0, 57)}…` : playingLine, enabled: false },
      { label: 'Switch playlist…', click: () => switcher.open(), ...shortcuts?.menuKeys('playlists') },
      { type: 'separator' },
      { label: 'Light', type: 'checkbox', checked: s.isOn, click: (item) => set({ isOn: item.checked }) },
      toggle('Desktop player', 'desktop', 'isOn'),
      toggle('Playlist', 'playlist', 'isOn'),
      toggle('Notch', 'notch', 'isOn'),
      toggle('Top Bar', 'bar', 'isOn'),
      toggle('Dock', 'dock', 'isOn'),
      toggle('Clock', 'clock', 'isOn'),
      toggle('Headlines', 'news', 'isOn'),
      { label: 'Widgets', submenu: WIDGETS.map(([part, title]) => toggle(title, part, 'isOn')) },
      toggle('Live wallpaper', 'wallpaper', 'isOn'),
      words,
      { type: 'separator' },
      choice('Look', 'look', looks.LOOKS.map((look) => [look.id, look.title])),
      choice('Where', 'place', looks.PLACES.map((place) => [place.id, place.title])),
      choice('Motion', 'motion', [['music', 'With the music'], ['flow', 'Flowing'], ['still', 'Still']]),
      {
        label: 'Colors',
        submenu: [
          { label: 'From the album art', type: 'checkbox', checked: s.useArtworkColors, click: (item) => set({ useArtworkColors: item.checked }) },
          { label: 'Two colors', type: 'checkbox', checked: s.twoColors, click: (item) => set({ twoColors: item.checked }) },
        ],
      },
      steps('Thickness', 'thickness', [[0.04, 'Hairline'], [0.1, 'Thin'], [0.25, 'Medium'], [0.5, 'Thick'], [0.8, 'Extra thick']]),
      steps('Glow', 'glow', [[0.15, 'Faint'], [0.35, 'Soft'], [0.7, 'Bright'], [1, 'Blazing']]),
      steps('Sparkles', 'particles', [[0, 'None'], [0.2, 'A few'], [0.5, 'Some'], [0.9, 'Lots']]),
      steps('Beat reaction', 'reaction', [[0.3, 'Gentle'], [0.6, 'Normal'], [0.9, 'Punchy']]),
      { type: 'separator' },
      ...(this.underglow.openSettings ? [{ label: 'Settings…', click: () => this.underglow.openSettings() }] : []),
      ...(updates?.isOffered ? [{ label: { ready: `Update to ${updates.state.version}`, failed: `Try updating to ${updates.state.version} again` }[updates.state.kind] || 'Updating…', enabled: ['ready', 'failed'].includes(updates.state.kind), click: () => updates.get() }] : []),
      { label: 'Edit settings file…', click: () => shell.openPath(settings.file) },
      { label: 'Quit Underglow', click: () => app.quit() },
    ]);
  }
}

module.exports = { UnderglowTray };
