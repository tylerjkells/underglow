// The bar along the top of the main display (bar/bar.html): the PC's menu and the front app's on the left; the tray,
// sound, network, search and the clock on the right. The display's top is kept free for it, so windows start below.
const { spawn } = require('child_process');
const { ipcMain, screen } = require('electron');

const HEIGHT = 28;
const AGAIN_MS = 2000;
const TRIES = 5;
const WIN = 91;
const KEYS = { search: [WIN, 83], control: [WIN, 65], notices: [WIN, 78] };   // Win+S, Win+A, Win+N

/** Whether dark words read better on `color` ('#rrggbb'): by the contrast each would have (WCAG). */
function isLight(color) {
  const [r, g, b] = [1, 3, 5].map((at) => { const c = parseInt(color.slice(at, at + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179;
}

class TopBar {
  constructor(underglow) {
    this.underglow = underglow;
    this.part = 'bar';
    this.win = null;
    this.top = null;      // where the room kept for it starts, in the display's own pixels
    this.master = null;
    const { shell: sh } = underglow;
    this.tint = null;     // the color of the app that fills the screen under it
    sh.on('change', () => this.publish());
    sh.on('tint', (color) => { this.tint = color; this.publish(); });
    sh.on('status', () => { this.sync(); this.publish(); });
    sh.on('begun', () => { this.top = null; this.place(); });
    screen.on('display-metrics-changed', (_event, _display, changed) => { if (!changed.every((c) => c === 'workArea')) { this.top = null; this.place(); } });
    this.onWeather = (data) => { this.weather = data; this.publish(); };
    const mine = (event) => this.win && event.sender === this.win.webContents;
    underglow.panels.handle('bar-hello', (event) => (mine(event) ? this.model() : null));
    ipcMain.on('bar-do', (event, action, value) => { if (mine(event)) this.act(action, value); });
  }

  settings() { return this.underglow.settings.get().bar; }

  sync() {
    const { shell: sh } = this.underglow;
    const wanted = this.settings().isOn;
    sh.use('bar', wanted);
    const on = wanted && !sh.isBlocked && sh.status.network !== undefined;   // once the helper has looked around
    const weather = this.underglow.ownWidgets.find((w) => w.part === 'weather');
    if (on && !this.win) {
      const win = this.win = this.underglow.panels.make({ page: 'bar/bar.html', bounds: this.bounds(), title: 'Underglow Bar' });
      this.last = '';
      win.on('closed', () => { if (this.win === win) this.win = null; });
      win.webContents.on('render-process-gone', () => { this.close(); setTimeout(() => this.sync(), 1000); });
      this.place();
      this.hearMaster();
      this.masterTimer = setInterval(() => this.hearMaster(), 5000);
    } else if (!on && this.win) this.close();
    this.underglow.trayMenu.sync(Boolean(this.win) && this.settings().tray && (!sh.isTrial || Boolean(process.env.UNDERGLOW_TRAY)));
    this.followTint();
    weather.follow(this.onWeather, Boolean(this.win) && this.settings().weather);
    this.update();
    this.publish();
  }

  bounds() {
    const { bounds } = this.underglow.desk.display();
    const y = this.top == null ? bounds.y : Math.round(screen.screenToDipRect(null, { x: 0, y: this.top, width: 1, height: 1 }).y);
    return { x: bounds.x, y, width: bounds.width, height: HEIGHT };
  }

  async place(tries = 0) {
    if (!this.win) return;
    const { shell: sh } = this.underglow;
    if (!sh.isTrial) {
      const d = screen.dipToScreenRect(null, this.underglow.desk.display().bounds);
      const height = Math.round(HEIGHT * this.underglow.desk.display().scaleFactor);
      const answer = await sh.helper.ask({ do: 'reserve', edge: 'top', height, x: d.x, y: d.y, w: d.width, h: d.height });
      if (answer.ok) this.top = answer.y;
      // Below something: another bar, or the room of one on its way out. Tried again for a while.
      clearTimeout(this.again);
      if (answer.ok && answer.y > d.y && tries < TRIES) this.again = setTimeout(() => this.place(tries + 1), AGAIN_MS);
    }
    if (!this.win || this.win.isDestroyed()) return;
    const bounds = this.bounds();
    this.win.setBounds(bounds);
    // Windows makes no window this low (39 px is its least): what is under the bar is cut off, or it would take the clicks there.
    this.win.setShape([{ x: 0, y: 0, width: bounds.width, height: HEIGHT }]);
    this.followTint(true);
  }

  /** The helper asked for the color of the app under the bar, while the bar is to match it. */
  followTint(isAnew = false) {
    const { helper } = this.underglow.shell;
    const { look, match } = this.settings();
    const on = Boolean(this.win) && match && look !== 'black';
    if (!isAnew && on === this.tinting) return;
    this.tinting = on;
    if (!on) this.tint = null;
    if (!helper.child) return;
    const r = screen.dipToScreenRect(null, { ...this.bounds(), height: HEIGHT });
    helper.ask({ do: 'tint', on, x: r.x, y: r.y + r.height + 4, w: r.width, h: 40 });   // a strip just under it
  }

  update() {
    if (!this.win) return;
    const show = !this.underglow.shell.isCovered();
    if (show === this.win.isVisible()) return;
    if (show) { this.win.showInactive(); this.underglow.notch?.win?.moveTop(); } else this.win.hide();
  }

  /** Its words drift with the rest (screen care); the bar itself stays. */
  drift() { this.send('bar-drift', this.underglow.care?.offset().x || 0); }

  close() {
    const win = this.win;
    this.win = null;
    this.top = null;
    this.followTint();
    clearInterval(this.masterTimer);
    if (win && !win.isDestroyed()) win.destroy();
    if (win && !this.underglow.shell.isTrial && this.underglow.shell.helper.child) this.underglow.shell.helper.ask({ do: 'reserve', edge: 'top', height: 0 });
  }

  send(channel, value) { if (this.win && !this.win.isDestroyed()) this.win.webContents.send(channel, value); }

  frontApp() {
    const { shell: sh } = this.underglow;
    return sh.front && !sh.front.desktop ? sh.appOf(sh.front) : null;
  }

  model() {
    const { status } = this.underglow.shell;
    return {
      style: this.settings(), app: this.frontApp()?.name || 'Desktop', isDesktop: !this.frontApp(),
      network: status.network, battery: status.battery ?? null, charging: Boolean(status.charging),
      tint: this.tint && { color: this.tint, isLight: isLight(this.tint) },
      master: this.master, weather: this.settings().weather && this.weather?.now ? { now: this.weather.now } : null,
    };
  }

  publish() {
    if (!this.win) return;
    const model = this.model(), text = JSON.stringify(model);
    if (text !== this.last) { this.last = text; this.send('bar-model', model); }
  }

  async hearMaster() {
    const m = await this.underglow.volume.helper.ask({ do: 'master' }, 4000);
    if (m.ok) { this.master = { volume: m.volume, muted: m.muted }; this.publish(); }
  }

  // ---- what its buttons do ----

  act(action, value) {
    const { underglow } = this;
    const { helper } = underglow.shell;
    if (KEYS[action]) { helper.ask({ do: 'keys', keys: KEYS[action] }); return; }
    switch (action) {
      case 'pc': this.popup(this.pcMenu(), value); break;
      case 'app': this.popup(this.appMenu(), value); break;
      case 'windows': this.popup(this.windowsMenu(), value); break;
      case 'tray': if (underglow.trayMenu.toggle(Number(value) || 0)) break; if (underglow.dock?.hidesTaskbar) helper.ask({ do: 'peek' }); else helper.ask({ do: 'keys', keys: [WIN, 66] }); break;
      case 'sound': if (underglow.notch?.win) underglow.notch.openTab('sound'); else helper.ask({ do: 'keys', keys: KEYS.control }); break;
      case 'louder': {
        const volume = Math.min(Math.max((this.master?.volume ?? 0) + (Number(value) > 0 ? 0.02 : -0.02), 0), 1);
        this.master = { ...this.master, volume };
        this.publish();
        underglow.volume.helper.ask({ do: 'master', value: volume }, 4000);
        break;
      }
      case 'network': underglow.panels.open({ url: 'ms-settings:network' }); break;
      case 'bluetooth': underglow.panels.open({ url: 'ms-settings:bluetooth' }); break;
      case 'battery': underglow.panels.open({ url: 'ms-settings:powersleep' }); break;
      case 'weather': underglow.openSettings?.('widgets:weather'); break;
      default: break;
    }
  }

  async popup(template, x) {
    await this.win?.popup(template, { x: Number(x) || 0, y: HEIGHT });
    this.send('bar-closed');
  }

  pcMenu() {
    const { underglow } = this;
    const ask = (message, button, args) => async () => {
      const answer = await underglow.panels.dialog('showMessageBox', { type: 'question', message, buttons: [button, 'Cancel'], defaultId: 0, cancelId: 1, noLink: true });
      if (answer?.response === 0) spawn('shutdown.exe', args, { windowsHide: true });
    };
    return [
      { label: 'Underglow Settings…', click: () => underglow.openSettings?.() },
      { label: 'Windows Settings…', click: () => underglow.panels.open({ url: 'ms-settings:' }) },
      { label: 'Task Manager', click: () => underglow.panels.open({ path: 'C:\\Windows\\System32\\Taskmgr.exe' }) },
      { type: 'separator' },
      { label: 'Lock', click: () => underglow.shell.helper.ask({ do: 'lock' }) },
      { label: 'Sleep', click: () => underglow.shell.helper.ask({ do: 'sleep' }) },
      { label: 'Restart…', click: ask('Restart the PC now?', 'Restart', ['/r', '/t', '0']) },
      { label: 'Shut Down…', click: ask('Shut the PC down now?', 'Shut down', ['/s', '/t', '0']) },
      { label: 'Sign Out…', click: ask('Sign out now?', 'Sign out', ['/l']) },
    ];
  }

  appMenu() {
    const { shell: sh } = this.underglow;
    const app = this.frontApp(), { front } = sh;
    if (!app) return [{ label: 'Open File Explorer', click: () => sh.launch({ id: 'Microsoft.Windows.Explorer' }) }, { label: 'Wallpaper and Colors…', click: () => this.underglow.panels.open({ url: 'ms-settings:personalization' }) }];
    const all = sh.windows.filter((w) => sh.appOf(w).name === app.name);
    const each = (action) => () => { for (const w of all) sh.helper.ask({ do: action, id: w.id }); };
    return [
      { label: 'New Window', click: () => sh.launch(app) },
      { type: 'separator' },
      { label: 'Close Window', click: () => sh.helper.ask({ do: 'close', id: front.id }) },
      { label: `Hide ${app.name}`, click: each('minimize') },
      { label: `Quit ${app.name}`, click: each('close') },   // each window closed as by its own button, so it can still ask to save
    ];
  }

  windowsMenu() {
    const { shell: sh } = this.underglow;
    const { front } = sh;
    const has = front && !front.desktop;
    return [
      { label: 'Minimize', enabled: Boolean(has), click: () => sh.helper.ask({ do: 'minimize', id: front.id }) },
      { label: 'Zoom', enabled: Boolean(has), click: () => sh.helper.ask({ do: 'zoom', id: front.id }) },
      { type: 'separator' },
      ...sh.windows.slice(0, 20).map((w) => ({ label: w.title.slice(0, 70).replace(/&/g, '&&'), type: 'checkbox', checked: w.id === front?.id, click: () => sh.helper.ask({ do: 'activate', id: w.id }) })),
    ];
  }
}

module.exports = { TopBar, isLight };
