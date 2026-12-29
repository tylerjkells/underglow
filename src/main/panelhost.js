// The process of the bar, the dock, the notch and the launchpad: Underglow started again with --underglow-panels
// (panels.js). It holds only their windows, so a graphics process of its own draws them: drawn with the light, the player
// and the widgets, they waited for those and came to 30 frames a second. What they show and do is decided in Underglow.
//
// It hears from Underglow over a pipe, a JSON object a line:
//   { type: 'config', src, preload, i18n }
//   { type: 'make', id, page, options }        a window; then, for that id:
//   { type: 'call', id, method, args }         one of METHODS
//   { type: 'send', id, channel, args }        to its page
//   { type: 'menu', id, seq, items, x, y }     → answer: { n, checked } of what was picked, or null
//   { type: 'dialog', seq, kind, options }     → answer: the dialog's
//   { type: 'drag', id, file, icon }           a file dragged out of its page
//   { type: 'open', app | path | url }         opened from here: Windows lets what the one just clicked opens come forward
//   { type: 'reply', seq, value }              to an 'ask'
//   { type: 'eval' | 'picture', id, seq, code } (test hooks only, UNDERGLOW_DEV)
// and answers:
//   { type: 'hello', token }                   first
//   { type: 'event', id, name, text }          ready-to-show, did-finish-load, blur, closed, render-process-gone
//   { type: 'ipc', id, channel, args }, { type: 'ask', id, seq, channel, args }   from its page
//   { type: 'answer', seq, value }, { type: 'log', text }
const path = require('path');
const net = require('net');
const readline = require('readline');
const { spawn } = require('child_process');
const { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, protocol, shell } = require('electron');
const files = require('./files');
const { keepPresses } = require('./presses');
const { holdPlace } = require('./holdplace');

const SCHEME = 'ibaila';
const METHODS = new Set(['setBounds', 'setShape', 'show', 'showInactive', 'hide', 'moveTop', 'focus', 'setFocusable', 'setIgnoreMouseEvents', 'setAlwaysOnTop', 'destroy']);
const QUESTIONS = ['notch-hello', 'bar-hello', 'dock-hello', 'dock-shot', 'shell-icon', 'launchpad-apps', 'tray-hello'];   // what the pages ask (invoke)

app.setPath('userData', path.join(app.getPath('appData'), 'Underglow Panels'));
app.commandLine.appendSwitch('enable-features', 'NetworkServiceInProcess2');
protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);

const pipeName = (process.argv.find((a) => a.startsWith('--underglow-pipe=')) || '').slice('--underglow-pipe='.length);
const token = process.env.UNDERGLOW_PANELS_TOKEN || '';
delete process.env.UNDERGLOW_PANELS_TOKEN;
let link = null, config = null, seq = 0;
const windows = new Map();   // id → { win, wanted }
const asked = new Map();     // seq → resolve

const say = (message) => { try { link?.write(`${JSON.stringify(message)}\n`); } catch { /* Underglow gone: the pipe's close ends this */ } };
const idOf = (contents) => [...windows].find(([, e]) => !e.win.isDestroyed() && e.win.webContents === contents)?.[0];

function serve(request) {
  let pathname;
  try { pathname = decodeURIComponent(new URL(request.url).pathname); } catch { return files.notFound(); }
  const file = config && files.inside(config.src, pathname);
  return file ? files.serveFile(file, request) : files.notFound();
}

function make({ id, page, options }) {
  const win = new BrowserWindow({ ...options, show: false, webPreferences: { preload: config.preload, sandbox: true, contextIsolation: true, backgroundThrottling: false } });
  const { x, y, width, height } = options;
  const entry = { win, wanted: { x, y, width, height }, isFocusable: options.focusable };
  windows.set(id, entry);
  const { webContents: contents } = win;
  const tell = (name, text) => say({ type: 'event', id, name, text });
  win.setAlwaysOnTop(true, 'screen-saver');
  if (!options.focusable) keepPresses(contents, () => false);
  holdPlace(win, () => entry.wanted);
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (event) => event.preventDefault());   // a file dropped beside the shelf
  contents.on('ipc-message', (_event, channel, ...args) => say({ type: 'ipc', id, channel, args }));
  contents.on('did-finish-load', () => tell('did-finish-load'));
  contents.on('console-message', (event) => { if (event.level === 'error' || event.level === 'warning') say({ type: 'log', text: `[${path.dirname(page)}] ${event.message}` }); });
  contents.on('render-process-gone', () => tell('render-process-gone'));
  win.once('ready-to-show', () => tell('ready-to-show'));
  win.on('blur', () => tell('blur'));
  win.on('closed', () => { windows.delete(id); tell('closed'); });
  win.loadURL(`${SCHEME}://app/${page}`);
}

function popup({ win, isFocusable }, { seq: n, items, x, y }) {
  let picked = null;
  win.setFocusable(true);
  win.focus();
  Menu.buildFromTemplate(items.map((item, at) => ({ ...item, click: (i) => { picked = { n: at, checked: i.checked }; } }))).popup({
    window: win, x, y,
    // The pick comes just after the menu closes.
    callback: () => setTimeout(() => { if (!win.isDestroyed() && !isFocusable) { win.setFocusable(false); win.setAlwaysOnTop(true, 'screen-saver'); } say({ type: 'answer', seq: n, value: picked }); }, 30),
  });
}

async function hear(line) {
  let m;
  try { m = JSON.parse(line); } catch { return; }
  if (m.type === 'config') { config = m; return; }
  if (m.type === 'reply') { asked.get(m.seq)?.(m.value); asked.delete(m.seq); return; }
  if (m.type === 'make') { make(m); return; }
  if (m.type === 'open') {
    if (m.app) spawn('explorer.exe', [`shell:AppsFolder\\${m.app}`], { detached: true, stdio: 'ignore' }).unref();
    else if (m.path) shell.openPath(m.path);
    else if (m.url) shell.openExternal(m.url).catch(() => {});
    return;
  }
  if (m.type === 'dialog') { say({ type: 'answer', seq: m.seq, value: m.kind === 'showOpenDialog' || m.kind === 'showMessageBox' ? await dialog[m.kind](m.options).catch(() => null) : null }); return; }
  const entry = windows.get(m.id);
  if (!entry || entry.win.isDestroyed()) { if (m.seq) say({ type: 'answer', seq: m.seq, value: null }); return; }
  const { win } = entry;
  switch (m.type) {
    case 'call':
      if (!METHODS.has(m.method)) break;
      if (m.method === 'setBounds') entry.wanted = m.args[0];
      win[m.method](...m.args);
      break;
    case 'send': win.webContents.send(m.channel, ...m.args); break;
    case 'menu': popup(entry, m); break;
    case 'drag': win.webContents.startDrag({ file: m.file, icon: nativeImage.createFromDataURL(m.icon) }); break;
    case 'eval': if (process.env.UNDERGLOW_DEV) say({ type: 'answer', seq: m.seq, value: await win.webContents.executeJavaScript(m.code, true).catch((error) => ({ error: String(error) })) }); break;
    case 'picture': if (process.env.UNDERGLOW_DEV) say({ type: 'answer', seq: m.seq, value: await win.webContents.capturePage().then((i) => i.toPNG().toString('base64')).catch(() => null) }); break;
    default: break;
  }
}

app.on('window-all-closed', () => {});
app.whenReady().then(() => {
  if (!pipeName) { app.quit(); return; }
  protocol.handle(SCHEME, serve);
  ipcMain.on('i18n-strings', (event) => { event.returnValue = config?.i18n ?? null; });
  for (const channel of QUESTIONS) {
    ipcMain.handle(channel, (event, ...args) => new Promise((resolve) => {
      const id = idOf(event.sender), n = ++seq;
      if (id === undefined) { resolve(null); return; }
      asked.set(n, resolve);
      say({ type: 'ask', id, seq: n, channel, args });
    }));
  }
  link = net.connect(pipeName);
  link.on('connect', () => say({ type: 'hello', token }));
  link.on('error', () => app.quit());
  link.on('close', () => app.quit());
  readline.createInterface({ input: link }).on('line', (line) => { hear(line).catch((error) => say({ type: 'log', text: `[panels] ${error.message}` })); });
});
