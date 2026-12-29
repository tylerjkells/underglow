// Underglow's shortcuts, heard whatever app is in front (Settings, General: "Keyboard shortcuts"). One another app has
// already is left to it; the menus then don't show it.
const { app, globalShortcut } = require('electron');

const KEYS = { playlists: 'Control+Alt+P', corner: 'Control+Alt+L', cornerToggle: 'Control+Alt+Shift+L' };

class Shortcuts {
  constructor(underglow) {
    this.underglow = underglow;
    this.held = new Set();
    this.on = false;
    this.actions = {
      playlists: () => underglow.switcher.toggle(),
      corner: () => underglow.cornerLyrics.move(),
      cornerToggle: () => underglow.cornerLyrics.toggle(),
    };
    app.on('will-quit', () => globalShortcut.unregisterAll());
  }

  sync() {
    const on = this.underglow.settings.get().general.shortcuts !== false;
    if (on === this.on) return;
    this.on = on;
    globalShortcut.unregisterAll();
    this.held.clear();
    if (!on) return;
    for (const [name, keys] of Object.entries(KEYS)) {
      if (globalShortcut.register(keys, this.actions[name])) this.held.add(name);
      else console.warn(`[shortcuts] ${keys} is another app's`);
    }
  }

  /** The keys as a menu shows them, if they are Underglow's now. */
  menuKeys(name) { return this.held.has(name) ? { accelerator: KEYS[name], registerAccelerator: false } : {}; }
}

module.exports = { Shortcuts, KEYS };
