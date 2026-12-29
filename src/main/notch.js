// The notch (notch/notch.html): a black shape at the top middle of the main display. Closed it shows the song, a timer or
// Claude at work; pointed at, it grows into tabs: the player with the day, a shelf for files, notes, sound and Claude.
// Its window is as large as the notch ever gets and see-through; only the shape itself takes the pointer. Black is an
// OLED's rest: nothing glows there but what is written on it.
const fs = require('fs');
const path = require('path');
const { app, ipcMain, nativeImage, screen, shell } = require('electron');
const { ClaudeSessions, claudeLink, linkOf } = require('./claude');
const { ClaudeChat } = require('./claudechat');
const { ringIcon } = require('./icon');

const WIDTH = 760;
const HEIGHT = 500;
const POINTER_MS = 16;
const DWELL_MS = 110;      // the pointer rests this long before it opens: passing by doesn't
const LEAVE_MS = 320;
const LEAVE_ROOM = 18;     // and closes only this far from it
const SHELF_MOST = 24;
const TODOS_MOST = 60;
const SAVE_MS = 600;
const SOUND_MS = 2500;

const EMPTY = { shelf: [], todos: [], note: '' };

/** The notes and the shelf as kept in notch.json, whatever the file holds. */
function keptOf(saved) {
  const text = (v, most) => (typeof v === 'string' ? v.slice(0, most) : '');
  return {
    shelf: (Array.isArray(saved?.shelf) ? saved.shelf : []).filter((f) => typeof f === 'string' && path.isAbsolute(f)).slice(0, SHELF_MOST),
    todos: (Array.isArray(saved?.todos) ? saved.todos : []).filter((t) => t && text(t.text, 1)).slice(0, TODOS_MOST).map((t, i) => ({ id: Number(t.id) || i + 1, text: text(t.text, 300), done: Boolean(t.done) })),
    note: text(saved?.note, 20000),
  };
}

class Notch {
  constructor(underglow) {
    this.underglow = underglow;
    this.part = 'notch';
    this.win = null;
    this.shape = null;       // where the shape is in the window, from the page
    this.open = false;
    this.solid = false;
    this.typing = false;
    this.lyrics = false;
    this.since = 0;          // when the pointer came in, or left
    this.file = path.join(app.getPath('userData'), 'notch.json');
    this.kept = keptOf(readJson(this.file));
    this.pictures = new Map();   // shelf file → its picture as a data: URL
    this.data = { weather: null, calendar: null, focus: null };
    this.sound = null;
    this.claude = new ClaudeSessions();
    const chatFolder = path.join(app.getPath('userData'), 'Notch Chat');
    this.claude.passOver = (name) => name === chatFolder.replace(/[^a-zA-Z0-9]/g, '-');   // the notch's own chat is no session to tell of
    this.chat = new ClaudeChat({ folder: chatFolder, model: () => this.settings().chatModel });
    this.chat.on('change', () => this.sayChat());
    this.chat.on('answered', (text) => { if (!this.open) this.send('notch-news', { kind: 'claude', state: 'answered', title: text.replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 90) }); });
    this.claude.on('change', () => this.publish());
    this.claude.on('news', (news) => { if (this.settings().tellClaude) this.send('notch-news', { kind: 'claude', ...news }); });
    this.followers = Object.fromEntries(['weather', 'calendar', 'focus'].map((part) => [part, (data) => { this.data[part] = data; this.publish(); }]));

    const mine = (event) => this.win && event.sender === this.win.webContents;
    underglow.panels.handle('notch-hello', (event) => (mine(event) ? { model: this.model(), now: underglow.desk.now(), lyrics: this.lyrics, chat: this.chat.state(), update: this.underglow.updates?.prompt ?? null } : null));
    ipcMain.on('notch-shape', (event, shape) => { if (mine(event)) this.shape = shape; });
    ipcMain.on('notch-keys', (event, on) => { if (mine(event)) this.keys(Boolean(on)); });
    ipcMain.on('notch-do', (event, action, value) => { if (mine(event)) this.act(action, value); });
    ipcMain.on('notch-drag', (event, file) => { if (mine(event)) this.dragOut(event.sender, file); });
    screen.on('display-metrics-changed', () => this.fit());
  }

  settings() { return this.underglow.settings.get().notch; }

  // ---- the window ----

  sync() {
    const on = this.settings().isOn && this.underglow.settings.get().isEnabled !== false;
    if (on && !this.win) this.openWindow();
    else if (!on && this.win) this.close();
    if (!this.win) return;
    this.fit();
    this.follow(true);
    this.publish();
    this.update();
  }

  follow(on) {
    const tabs = this.settings();
    for (const widget of this.underglow.ownWidgets) if (this.followers[widget.part]) widget.follow(this.followers[widget.part], on);
    if (on && tabs.claude) this.claude.start(); else this.claude.stop();
  }

  bounds() {
    const { bounds } = this.underglow.desk.display();
    const scale = this.scale();
    const width = Math.min(Math.round(WIDTH * scale), bounds.width), height = Math.min(Math.round(HEIGHT * scale), bounds.height);
    // It hangs from the screen's edge, so it drifts only sideways.
    const drift = this.underglow.care?.offset().x || 0;
    return { x: Math.round(bounds.x + (bounds.width - width) / 2) + drift, y: bounds.y, width, height };
  }

  scale() { return 0.8 + 0.5 * (this.settings().size ?? 0.4); }

  fit() {
    if (!this.win || this.open) return;
    const next = this.bounds(), now = this.win.getBounds();
    if (['x', 'y', 'width', 'height'].some((k) => next[k] !== now[k])) this.win.setBounds(next);
  }

  openWindow() {
    const win = this.win = this.underglow.panels.make({ page: 'notch/notch.html', bounds: this.bounds(), title: 'Underglow Notch' });
    this.open = this.solid = this.typing = false;
    this.last = '';
    win.setIgnoreMouseEvents(true);
    win.on('blur', () => this.keys(false));
    win.on('closed', () => { if (this.win === win) { this.win = null; clearInterval(this.pointerTimer); } });
    win.webContents.on('render-process-gone', () => { this.close(); setTimeout(() => this.sync(), 1000); });
    this.underglow.sendAudio('panels-meter', true);
  }

  close() {
    clearInterval(this.pointerTimer);
    clearInterval(this.soundTimer);
    this.chat.stop();
    this.chat.end();
    this.follow(false);
    this.save(true);
    const win = this.win;
    this.win = null;
    this.shape = null;
    if (win && !win.isDestroyed()) win.destroy();
    this.underglow.sendAudio('panels-meter', false);
  }

  send(channel, value) { if (this.win && !this.win.isDestroyed()) this.win.webContents.send(channel, value); }

  /** Out of the way of an app or game that fills the display, and while away unless music plays. */
  hidden() {
    const { underglow } = this;
    if (underglow.care?.away && !underglow.nowPlaying.state.playing) return true;
    if (!this.settings().hideInFullScreen) return false;
    const d = screen.dipToScreenRect(null, underglow.desk.display().bounds);
    return underglow.fullscreen.some((r) => {
      const [x, y, w, h] = Array.isArray(r) ? r : [r.x, r.y, r.width, r.height];
      return x < d.x + d.width && y < d.y + d.height && x + w > d.x && y + h > d.y;
    });
  }

  update() {
    if (!this.win) return;
    const show = !this.hidden();
    if (show === this.win.isVisible()) return;
    clearInterval(this.pointerTimer);
    if (show) {
      this.win.showInactive();
      this.win.moveTop();
      this.pointerTimer = setInterval(() => this.feelPointer(), POINTER_MS);
    } else { this.setOpen(false); this.win.hide(); }
  }

  showLyrics(on) { if (on !== this.lyrics) { this.lyrics = on; this.send('notch-lyrics', on); } }

  // ---- the pointer ----

  feelPointer() {
    if (!this.win || !this.shape) return;
    const p = screen.getCursorScreenPoint(), b = this.win.getBounds();
    const room = this.open ? LEAVE_ROOM : 0;
    const x = p.x - b.x, y = p.y - b.y, s = this.shape;
    const inside = x >= s.x - room && x <= s.x + s.width + room && y >= 0 && y <= s.y + s.height + room;
    const solid = this.open ? inside || this.typing : inside;
    if (solid !== this.solid) { this.solid = solid; this.win.setIgnoreMouseEvents(!solid); }
    if (inside === this.open || this.typing || Date.now() < (this.heldUntil || 0)) { this.since = 0; return; }   // held: opened from the bar, the pointer is on its way
    if (inside && this.settings().openOn === 'click') return;   // the page asks, on a click
    this.since ||= Date.now();
    if (Date.now() - this.since >= (inside ? DWELL_MS : LEAVE_MS)) { this.since = 0; this.setOpen(inside); }
  }

  openTab(tab) { this.send('notch-tab', tab); this.setOpen(true); this.since = 0; this.heldUntil = Date.now() + 2500; }

  setOpen(on) {
    if (on === this.open) return;
    this.open = on;
    if (!on) this.keys(false);
    this.send('notch-open', on);
    clearInterval(this.soundTimer);
    if (on) { this.win?.moveTop(); this.hearSound(); this.soundTimer = setInterval(() => this.hearSound(), SOUND_MS); } else this.fit();
  }

  /** A field wants the keyboard: the window takes it while something is written. */
  keys(on) {
    if (!this.win || this.win.isDestroyed() || on === this.typing) return;
    this.typing = on;
    if (on) { this.win.setFocusable(true); this.win.focus(); } else { this.win.setFocusable(false); this.win.setAlwaysOnTop(true, 'screen-saver'); this.send('notch-typing', false); }
  }

  // ---- what it shows ----

  model() {
    const s = this.settings();
    return {
      style: { ...s, scale: this.scale() },
      ...this.data,
      shelf: this.kept.shelf.map((file) => ({ file, name: path.basename(file), picture: this.pictureOf(file), isGone: !fs.existsSync(file) })),
      todos: this.kept.todos,
      note: this.kept.note,
      sound: this.sound,
      claude: s.claude ? this.claude.list : null,
      folder: this.folder(),
    };
  }

  publish() {
    if (!this.win) return;
    const model = this.model(), text = JSON.stringify(model);
    if (text === this.last) return;
    this.last = text;
    this.send('notch-model', model);
  }

  pictureOf(file) {
    if (this.pictures.has(file)) return this.pictures.get(file);
    this.pictures.set(file, null);
    const isPicture = /\.(png|jpe?g|webp|gif|bmp|heic|mp4|mov|pdf|psd)$/i.test(file);
    (isPicture ? nativeImage.createThumbnailFromPath(file, { width: 128, height: 128 }) : Promise.reject(new Error('no picture')))
      .catch(() => app.getFileIcon(file, { size: 'large' }))
      .then((image) => { this.pictures.set(file, image.toDataURL()); this.publish(); })
      .catch(() => {});
    return null;
  }

  async hearSound() {
    const { helper } = this.underglow.volume;
    const [mixer, outputs, master] = await Promise.all([helper.ask({ do: 'mixer' }, 4000), helper.ask({ do: 'outputs' }, 4000), helper.ask({ do: 'master' }, 4000)]);
    if (!this.open || !mixer.ok) return;
    const playing = this.underglow.volume.app();
    this.sound = {
      apps: mixer.apps.filter((a) => a.app !== 'Underglow' && !(a.app === 'hid')).sort((a, b) => (b.app === playing) - (a.app === playing) || b.playing - a.playing || a.title.localeCompare(b.title)).slice(0, 6),
      outputs: outputs.outputs || [], master: master.ok ? master.volume : null, muted: Boolean(master.muted),
      song: mixer.apps.find((a) => a.app === playing)?.volume ?? null,
    };
    this.publish();
  }

  // ---- what its buttons do ----

  act(action, value) {
    const { underglow, kept } = this;
    const { helper } = underglow.volume;
    const level = Math.min(Math.max(Number(value?.volume ?? value) || 0, 0), 1);
    switch (action) {
      case 'open': this.setOpen(true); break;
      case 'close': this.setOpen(false); break;
      case 'song': underglow.volume.set(level); break;
      case 'app-volume': if (typeof value?.app === 'string') helper.ask({ app: value.app, value: level }, 4000); break;
      case 'master': helper.ask({ do: 'master', value: level }, 4000); break;
      case 'mute': helper.ask({ do: 'master', mute: Boolean(value) }, 4000).then(() => this.hearSound()); break;
      case 'output': helper.ask({ do: 'output', id: String(value) }, 4000).then(() => this.hearSound()); break;
      case 'focus': underglow.ownWidgets.find((w) => w.part === 'focus').act(['toggle', 'skip', 'reset'].includes(value) ? value : ''); break;
      case 'settings': underglow.openSettings?.('notch'); break;
      case 'update-get': underglow.updates.get(); break;
      case 'update-later': underglow.updates.later(); break;
      case 'update-news': underglow.panels.open({ url: underglow.updates.page }); break;
      case 'shelf-add': this.addFiles(Array.isArray(value) ? value : []); break;
      case 'shelf-choose': this.chooseFiles(); break;
      case 'shelf-open': if (kept.shelf.includes(value)) underglow.panels.open({ path: value }); break;
      case 'shelf-show': if (kept.shelf.includes(value)) shell.showItemInFolder(value); break;
      case 'shelf-drop': kept.shelf = kept.shelf.filter((f) => f !== value); this.save(); break;   // off the shelf; the file itself stays
      case 'shelf-clear': kept.shelf = []; this.save(); break;
      case 'todo-add': if (String(value || '').trim()) { kept.todos = [...kept.todos, { id: Date.now(), text: String(value).trim().slice(0, 300), done: false }].slice(-TODOS_MOST); this.save(); } break;
      case 'todo-toggle': kept.todos = kept.todos.map((t) => (t.id === value ? { ...t, done: !t.done } : t)); this.save(); break;
      case 'todo-remove': kept.todos = kept.todos.filter((t) => t.id !== value); this.save(); break;
      case 'todo-tidy': kept.todos = kept.todos.filter((t) => !t.done); this.save(); break;
      case 'claude-ask': underglow.panels.open({ url: claudeLink(value?.kind, value?.text, this.folder()?.path) }); this.setOpen(false); break;
      case 'claude-folder': this.menu(this.folderMenu(), value).then(() => { if (this.open) { this.keys(true); this.send('notch-ask'); } }); break;
      case 'claude-show': this.showClaude(value); break;
      case 'chat-ask': this.chat.ask(value); break;
      case 'chat-again': this.chat.again(); break;
      case 'chat-stop': this.chat.stop(); break;
      case 'chat-new': this.chat.fresh(); break;
      case 'chat-signin': this.chat.signIn(); break;
      case 'chat-link': if (/^https:\/\//i.test(String(value))) underglow.panels.open({ url: String(value) }); break;
      case 'claude-menu': { const session = this.claude.list.find((s) => s.id === value?.id); if (session) this.menu(this.sessionMenu(session), value); break; }
      case 'note': kept.note = String(value ?? '').slice(0, 20000); this.save(); break;
      default: break;
    }
  }

  // ---- Claude ----

  /** Where a new Code session starts: the folder chosen, else the last one worked in. */
  folder() {
    if (this.chosenFolder === null) return null;
    const at = this.chosenFolder || this.claude.folders()[0];
    return at ? { path: at, name: path.basename(at) || at } : null;
  }

  folderMenu() {
    const now = this.folder()?.path;
    const choose = (folder) => () => { this.chosenFolder = folder; this.publish(); };
    const folders = [...new Set([...(this.chosenFolder ? [this.chosenFolder] : []), ...this.claude.folders()])].slice(0, 10);
    return [
      ...folders.map((f) => ({ label: path.basename(f).replace(/&/g, '&&'), type: 'checkbox', checked: f === now, click: choose(f) })),
      ...(folders.length ? [{ type: 'separator' }] : []),
      { label: 'No Folder', type: 'checkbox', checked: !now, click: choose(null) },
      { label: 'Other Folder…', click: async () => {
        const answer = await this.underglow.panels.dialog('showOpenDialog', { title: 'Start Claude Code in', properties: ['openDirectory'] });
        if (answer && !answer.canceled && answer.filePaths[0]) choose(answer.filePaths[0])();
      } },
    ];
  }

  sessionMenu({ id, cwd, folder, pr }) {
    const { panels } = this.underglow;
    const go = (what) => () => { panels.open(what); this.setOpen(false); };
    return [
      { label: 'Open in Claude', click: () => this.showClaude(id) },
      ...(folder ? [{ label: 'New Session in This Folder', click: go({ url: claudeLink('code', '', cwd) }) }] : []),
      ...(cwd && fs.existsSync(cwd) ? [{ label: 'Open Folder', click: go({ path: cwd }) }] : []),
      ...(pr ? [{ label: `Open Pull Request${pr.number ? ` ${pr.number}` : ''}`, click: go({ url: pr.url }) }] : []),
    ];
  }

  sayUpdate() { this.send('notch-update', this.underglow.updates.prompt); }

  /** At most every 40 ms, and always the last: words come faster. */
  sayChat() { this.chatTimer ||= setTimeout(() => { this.chatTimer = null; this.send('notch-chat', this.chat.state()); }, 40); }

  /** A session opened in the Claude app; one the app doesn't have (a terminal's) only brings the app forward. */
  async showClaude(id) {
    const { shell: sh, panels } = this.underglow;
    const link = id && await linkOf(String(id));
    if (link) { panels.open({ url: link }); this.setOpen(false); return; }
    const win = sh.windows.find((w) => /\\claude\.exe$/i.test(w.path) && w.title);
    if (win) sh.helper.ask({ do: 'activate', id: win.id }); else panels.open({ url: claudeLink('chat') });
    this.setOpen(false);
  }

  /** A menu on the notch, which stays open under it. */
  async menu(template, at) {
    this.heldUntil = Infinity;
    await this.win?.popup(template, { x: Number(at?.x) || 0, y: Number(at?.y) || 0 });
    this.typing = false;   // the menu took the keyboard, and gave it away
    this.heldUntil = Date.now() + 700;
  }

  addFiles(files) {
    const good = files.filter((f) => typeof f === 'string' && path.isAbsolute(f) && fs.existsSync(f));
    this.kept.shelf = [...new Set([...good, ...this.kept.shelf])].slice(0, SHELF_MOST);
    this.save();
  }

  async chooseFiles() {
    const answer = await this.underglow.panels.dialog('showOpenDialog', { title: 'Add to the shelf', properties: ['openFile', 'multiSelections'] });
    if (answer && !answer.canceled) this.addFiles(answer.filePaths);
  }

  async dragOut(sender, file) {
    if (!this.kept.shelf.includes(file) || !fs.existsSync(file)) return;
    const icon = await app.getFileIcon(file, { size: 'normal' }).catch(() => null);
    if (!sender.isDestroyed()) sender.startDrag({ file, icon: icon && !icon.isEmpty() ? icon : ringIcon([150, 120, 255], [90, 200, 255]) });
  }

  save(now = false) {
    this.publish();
    clearTimeout(this.saveTimer);
    const write = () => { try { fs.writeFileSync(this.file, JSON.stringify(this.kept, null, 1)); this.saveTimer = null; } catch (error) { console.warn('[notch] notes not kept:', error.message); } };
    if (!now) this.saveTimer = setTimeout(write, SAVE_MS); else if (this.saveTimer) write();
  }
}

function readJson(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return EMPTY; } }

module.exports = { Notch, keptOf };
