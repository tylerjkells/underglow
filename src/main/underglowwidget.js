// A desktop widget of Underglow's own (weather, system, calendar...): its page is src/widgets/<part>.html, and they talk on
// channels named for it. The page asks <part>-hello (its style, the song now, its data), says its size (<part>-size),
// is dragged (<part>-drag), asks for its menu (<part>-menu) and says a button on it was pressed (<part>-do). It is told
// <part>-style and <part>-data. The settings page asks it things on <part>-ask (a city to find, a link to try).
// Its work (reading the weather, the PC's load) goes on only while it is open: start() and stop().
const { ipcMain } = require('electron');
const { DeskWidget } = require('./widget');

class UnderglowWidget extends DeskWidget {
  constructor(underglow, { part, title, size, defaultPlace }) {
    super(underglow, { part, page: `widgets/${part}.html`, size, defaultPlace });
    this.title = title;
    this.lastData = '';
    this.running = false;
    this.followers = new Set();   // others that show its data (the notch, the bar): it works for them with its window closed too
    const fromSettings = (event) => event.sender === underglow.settingsWin?.win?.webContents;
    ipcMain.handle(`${part}-hello`, (event) => (this.owns(event) ? this.model() : null));
    ipcMain.on(`${part}-size`, (event, size) => { if (this.owns(event)) this.resize(size || {}); });
    ipcMain.on(`${part}-drag`, (event, phase, grab) => { if (this.owns(event)) this.dragging(phase, grab); });
    ipcMain.on(`${part}-menu`, (event) => { if (this.owns(event)) this.menu(); });
    ipcMain.on(`${part}-do`, (event, action, value) => {
      if (!this.owns(event)) return;
      if (action === 'settings') this.underglow.openSettings?.(`widgets:${part}`);
      else this.act(action, value);
    });
    ipcMain.handle(`${part}-ask`, (event, action, value) => (fromSettings(event) ? this.ask(action, value) : null));
  }

  style() { return { ...this.settings(), fit: this.fit() }; }

  restyle() {
    this.send(`${this.part}-style`, this.style());
    this.changed();
  }

  sync() {
    super.sync();
    this.work();
  }

  work() {
    const on = Boolean(this.win) || this.followers.size > 0;
    if (on && !this.running) { this.running = true; this.lastData = ''; this.start(); } else if (!on && this.running) { this.running = false; this.stop(); }
  }

  /** `callback(data)` told of its data from now on, or no longer. */
  follow(callback, on = true) {
    if (on === this.followers.has(callback)) return;
    if (on) this.followers.add(callback); else this.followers.delete(callback);
    this.work();
    if (on) callback(this.data());
  }

  close() {
    super.close();
    this.work();
  }

  model() { return { style: this.style(), now: this.underglow.desk.now(), data: this.data() }; }

  /** What the page shows, sent when it changes. */
  publish() {
    if (!this.running) return;
    const data = this.data();
    const text = JSON.stringify(data);
    if (text === this.lastData) return;
    this.lastData = text;
    this.send(`${this.part}-data`, data);
    for (const callback of this.followers) callback(data);
  }

  /** Every few minutes, while someone is at the PC: `work` again after `ms`. */
  every(ms, work) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      if (!this.running) return;
      if (this.underglow.away) { this.every(ms, work); return; }
      work();
    }, ms);
  }

  // Each widget its own:
  data() { return null; }
  start() {}
  stop() { clearTimeout(this.timer); this.timer = null; }
  /** Its settings changed while open. */
  changed() { this.publish(); }
  act() {}
  async ask() { return null; }
  menuItems() { return []; }

  menu() {
    const s = this.settings();
    const own = this.menuItems();
    this.popup([
      ...own,
      ...(own.length ? [{ type: 'separator' }] : []),
      { label: `${this.title} Settings…`, click: () => this.underglow.openSettings?.(`widgets:${this.part}`) },
      { type: 'separator' },
      { label: 'Lock Position', type: 'checkbox', checked: Boolean(s.locked), click: (item) => this.underglow.settings.set({ [this.part]: { locked: item.checked } }) },
      { label: `Hide ${this.title}`, click: () => this.underglow.settings.set({ [this.part]: { isOn: false } }) },
    ]);
  }
}

module.exports = { UnderglowWidget };
