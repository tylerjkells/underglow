// The settings window (settings/settings.html, iBaila's page): a card at the bottom right, over everything, that
// sinks away when it loses the focus and is shown again rather than made again. With it, the pickers it opens: the
// light's looks (lightpicker) and the lyrics' looks (lyricpicker), each a window of its own.
const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, Menu, ipcMain, screen, systemPreferences } = require('electron');
const clips = require('./clips');
const { PLAYERS } = require('./players');
const { WIDGETS } = require('./settings');

const WIDTH = 380;
const LEAVE_MS = 150;

const LANGUAGES = [['en', 'English'], ['ko', '한국어'], ['ja', '日本語'], ['zh-Hans', '简体中文'], ['es', 'Español'],
  ['pt-BR', 'Português (Brasil)'], ['fr', 'Français'], ['de', 'Deutsch'], ['tr', 'Türkçe']];

/** Whether Windows starts Underglow: its entry is there, whatever its arguments, and not switched off in Task Manager. */
const startsWithWindows = () => app.getLoginItemSettings().executableWillLaunchAtLogin;

class SettingsWindow {
  constructor(underglow) {
    this.underglow = underglow;
    this.win = null;
    this.leaving = false;
    this.busy = 0;       // a dialog of its own is up: it stays though it lost the focus
    this.pickers = {};   // 'light' | 'lyrics' → BrowserWindow
    this.answers();
  }

  bounds() {
    const area = this.underglow.desk.display().workArea;
    const height = Math.min(720, area.height - 8);
    return { x: area.x + area.width - WIDTH - 4, y: area.y + area.height - height - 4, width: WIDTH, height };
  }

  /** Opened, with one of its groups open if named ('news'). */
  open(group) {
    if (group) this.group = group;
    if (!this.win) {
      const win = this.win = new BrowserWindow({
        ...this.bounds(),
        frame: false, transparent: true, resizable: false, movable: false, minimizable: false, maximizable: false,
        fullscreenable: false, skipTaskbar: true, show: false, alwaysOnTop: true, hasShadow: false,
        backgroundColor: '#00000000', title: 'Underglow Settings',
        webPreferences: { preload: this.underglow.preload, sandbox: true, contextIsolation: true },
      });
      win.once('ready-to-show', () => { win.show(); win.focus(); });
      win.on('blur', () => { if (!this.busy) this.close(); });
      win.on('closed', () => { if (this.win === win) { this.win = null; this.loaded = false; } });
      win.webContents.on('console-message', (event) => {
        if (event.level === 'error' || event.level === 'warning') console.warn(`[settings] ${event.message}`);
      });
      win.webContents.on('did-finish-load', () => { this.loaded = true; this.showGroup(); });
      win.loadURL(this.underglow.pageUrl('settings/settings.html'));
      return;
    }
    this.showGroup();
    if (this.win.isVisible()) {
      if (this.leaving) { this.leaving = false; this.win.webContents.send('settings-arriving'); }
      this.win.focus();
      return;
    }
    this.leaving = false;
    this.win.setBounds(this.bounds());
    this.win.webContents.send('settings-arriving');
    this.win.show();
    this.win.focus();
  }

  /** It sinks (the page's own animation), then hides; back in focus meanwhile, it rises again. */
  close(force = false) {
    const win = this.win;
    if (!win || !win.isVisible() || this.leaving) return;
    this.leaving = true;
    win.webContents.send('settings-leaving');
    setTimeout(() => {
      if (!this.leaving || win.isDestroyed()) return;
      if (force || !win.isFocused()) { win.hide(); this.leaving = false; return; }
      this.leaving = false;
      win.webContents.send('settings-arriving');
    }, LEAVE_MS);
  }

  showGroup() {
    if (!this.group || !this.win || !this.loaded) return;
    this.win.webContents.send('settings-group', this.group);
    this.group = null;
  }

  toggle() { if (this.win?.isVisible() && !this.leaving) this.close(true); else this.open(); }

  /** The settings changed: every page that shows them is told. */
  style() {
    const style = this.underglow.settings.get();
    for (const win of [this.win, ...Object.values(this.pickers)]) {
      if (win && !win.isDestroyed()) win.webContents.send('style', style);
    }
  }

  artwork(dataUrl) {
    for (const win of Object.values(this.pickers)) if (win && !win.isDestroyed()) win.webContents.send('artwork', dataUrl);
  }

  /** A picker: 780×560, opaque, over everything; told the style and the artwork as it shows. */
  openPicker(which, page, title) {
    const open = this.pickers[which];
    if (open && !open.isDestroyed()) { open.show(); open.focus(); return; }
    const win = this.pickers[which] = new BrowserWindow({
      width: 780, height: 560, center: true, frame: false, resizable: false, minimizable: false, maximizable: false,
      fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, show: false, title, backgroundColor: '#141418',
      webPreferences: { preload: this.underglow.preload, sandbox: true, contextIsolation: true },
    });
    // The page draws nothing until it's told the style, so it's told as soon as it has loaded, and shown then.
    win.webContents.once('did-finish-load', () => {
      win.webContents.send('style', this.underglow.settings.get());
      const { artwork } = this.underglow.nowPlaying.state;
      if (artwork) win.webContents.send('artwork', artwork);
      if (!win.isVisible()) win.show();
    });
    win.webContents.on('console-message', (event) => {
      if (event.level === 'error' || event.level === 'warning') console.warn(`[${which} picker] ${event.message}`);
    });
    win.webContents.on('did-fail-load', (_e, code, text, url) => console.warn(`[${which} picker] didn't load ${url}: ${text} (${code})`));
    win.webContents.on('render-process-gone', (_e, details) => console.warn(`[${which} picker] page gone: ${details.reason}`));
    win.on('closed', () => { if (this.pickers[which] === win) delete this.pickers[which]; });
    win.loadURL(this.underglow.pageUrl(page));
  }

  closePicker(which) {
    const win = this.pickers[which];
    if (win && !win.isDestroyed()) win.close();
  }

  sayUpdate() { if (this.win && !this.win.isDestroyed()) this.win.webContents.send('update-state', this.underglow.updates.state); }

  answers() {
    const { underglow } = this;
    const fromSettings = (event) => this.win && event.sender === this.win.webContents;
    ipcMain.handle('settings-hello', () => ({
      style: underglow.settings.get(),
      version: app.getVersion(),
      clipBytes: clips.storage(),
      accent: `#${systemPreferences.getAccentColor().slice(0, 6)}`,
      displays: screen.getAllDisplays().map((d) => ({
        id: d.id,
        label: d.label || `Display ${d.id}`,
        size: `${Math.round(d.size.width * d.scaleFactor)} × ${Math.round(d.size.height * d.scaleFactor)}`,
      })),
      openAtLogin: startsWithWindows(),
      licensed: false,
      update: underglow.updates.state,
      otherDock: Boolean(underglow.shell?.isBlocked),
      extension: [],
    }));
    ipcMain.on('settings-close', (event) => { if (fromSettings(event)) this.close(true); });
    ipcMain.on('open-light-picker', () => this.openPicker('light', 'lightpicker/picker.html', 'Lights'));
    ipcMain.on('close-light-picker', () => this.closePicker('light'));
    ipcMain.on('open-lyric-picker', () => this.openPicker('lyrics', 'lyricpicker/picker.html', 'Lyrics'));
    ipcMain.on('close-lyric-picker', () => this.closePicker('lyrics'));
    // The player's designs: a menu of them by the settings' Player row (main/desk.js PLAYERS).
    ipcMain.on('open-player-picker', (event) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      const picked = underglow.settings.get().desktop?.player || 'albums';
      Menu.buildFromTemplate(PLAYERS.map((p) => ({
        label: p.name, type: 'radio', checked: p.id === picked,
        click: () => underglow.settings.set({ desktop: { player: p.id } }),
      }))).popup(win ? { window: win } : {});
    });
    ipcMain.on('reset-position', (_event, which) => {
      if (['desktop', 'clock', 'playlist', 'news', ...WIDGETS.map(([part]) => part)].includes(which)) underglow.settings.set({ [which]: { place: null } });
    });
    ipcMain.handle('login-item', (_event, on) => {
      app.setLoginItemSettings({ openAtLogin: false });
      app.setLoginItemSettings({ openAtLogin: Boolean(on), args: ['--login'] });
      return startsWithWindows();
    });
    ipcMain.on('set-language', (_event, code) => {
      if (!LANGUAGES.some(([c]) => c === code) || code === underglow.settings.get().general.language) return;
      underglow.settings.set({ general: { language: code } });
      underglow.settings.saveNow?.();
      app.relaunch();
      app.quit();
    });
    ipcMain.on('quit', (event) => { if (fromSettings(event)) app.quit(); });
    // Not in Underglow: the license, updates and the browser extension.
    ipcMain.on('license-move', () => {});
    ipcMain.on('check-updates', (event) => { if (fromSettings(event)) underglow.updates.check(true); });
    ipcMain.on('update-get', (event) => { if (fromSettings(event)) underglow.updates.get(); });
    ipcMain.handle('install-extension', () => ({ folder: '', page: '' }));

    // Every page's words in the chosen language, asked as it loads (preload.js).
    ipcMain.on('i18n-strings', (event) => { event.returnValue = this.strings(); });
  }

  strings() {
    if (this.cachedStrings?.lang === this.underglow.settings.get().general?.language) return this.cachedStrings;
    const lang = this.underglow.settings.get().general?.language || 'en';
    let strings = {};
    if (lang !== 'en' && LANGUAGES.some(([c]) => c === lang)) {
      try { strings = JSON.parse(fs.readFileSync(path.join(this.underglow.src, 'i18n', `${lang}.json`), 'utf8')); } catch { strings = {}; }
    }
    this.cachedStrings = { lang, strings, languages: LANGUAGES };
    return this.cachedStrings;
  }
}

module.exports = { SettingsWindow };
