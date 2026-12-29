// The live wallpaper's own process: Underglow started again with --underglow-wallpaper (livewall.js startHost). It holds only
// the wallpaper windows, one per display, so their video is drawn by a graphics process of its own: drawn with the
// player's, the player's hover and animations held the video's frames back, and it stuttered. iBaila does the same.
//
// It hears from Underglow over a pipe, a JSON object a line:
//   { type: 'config', clips, videos, beneath, preload, layer, src }   where the files are, and the page's bridge
//   { type: 'show', displays: [{ id, bounds, pixels }], states: { id: state } }   what each display shows
//   { type: 'night', displays, states, above: { id: window } }   the desk cleared (cleardesk.js): the same over every
//                                                 window, each just above the curtain's window named; null: over
//   { type: 'eval', id, code, night }   (test hook only, UNDERGLOW_DEV) code run in the first wallpaper page
// and answers:
//   { type: 'hello', token }   first, the secret Underglow gave it, before Underglow says anything
//   { type: 'still', display, data }   a still of a display's wallpaper, for the panel's glass
//   { type: 'night-shown' }, { type: 'night-over' }   its windows on screen; gone, back to the Windows wallpaper
//   { type: 'log', text }   and { type: 'evaled', id, answer }
const path = require('path');
const net = require('net');
const { readLines, writeLine } = require('./lines');
const { execFile } = require('child_process');
const { app, BrowserWindow, ipcMain, protocol } = require('electron');
const files = require('./files');

const SCHEME = 'ibaila';
const LAYER_TIMEOUT_MS = 15000;
const READY_FALLBACK_MS = 3000;
const SHOWN_DELAY_MS = 120;
const REOPEN_MS = 2000;
const NIGHT_LEAVING_MS = 450;

app.setPath('userData', path.join(app.getPath('appData'), 'Underglow Wallpaper'));
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// Fewer processes of its own: the network and audio services run inside it.
app.commandLine.appendSwitch('enable-features', 'NetworkServiceInProcess2');
app.commandLine.appendSwitch('disable-features', 'AudioServiceOutOfProcess');
protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

const pipeName = (process.argv.find((a) => a.startsWith('--underglow-pipe=')) || '').slice('--underglow-pipe='.length);
const token = process.env.UNDERGLOW_WALL_TOKEN || '';
delete process.env.UNDERGLOW_WALL_TOKEN;
let link = null;
let config = null;
let states = {};
const windows = new Map();   // display id → { win, display, loaded, placed, fallback }
let night = null;            // the desk cleared: display id → { win, display, loaded, state, above }

const say = (message) => writeLine(link, JSON.stringify(message));   // Underglow gone: the pipe's close ends this
const log = (...parts) => say({ type: 'log', text: parts.join(' ') });

/** ibaila://app/... : the wallpaper page's own files, the clips and the user's videos, and the Windows wallpaper. */
function serve(request) {
  let pathname;
  try { pathname = decodeURIComponent(new URL(request.url).pathname); } catch { return files.notFound(); }
  if (!config) return files.notFound();
  if (pathname === '/wallpaper.jpg') return config.beneath ? files.serveFile(config.beneath, request, 'image/jpeg') : files.notFound();
  if (pathname.startsWith('/clip/')) {
    const file = files.inside(config.clips, pathname.slice('/clip/'.length));
    return file ? files.serveFile(file, request) : files.notFound();
  }
  if (pathname.startsWith('/desktop-video/')) {
    const name = pathname.slice('/desktop-video/'.length);   // `<8 hex>/<file>`, as videos.js names them
    const file = /^[0-9a-f]{8}\/[^/\\]+$/.test(name) ? files.inside(config.videos, name) : null;
    return file ? files.serveFile(file, request) : files.notFound();
  }
  const file = files.inside(config.src, pathname);
  return file ? files.serveFile(file, request) : files.notFound();
}

/** Each display shown what Underglow says; windows made for new displays, closed for gone ones. */
function show(displays, next) {
  states = next || {};
  const ids = new Set(displays.map((d) => d.id));
  for (const [id, entry] of windows) if (!ids.has(id)) close(id);
  for (const display of displays) {
    let entry = windows.get(display.id);
    if (entry && JSON.stringify(entry.display.bounds) !== JSON.stringify(display.bounds)) { close(display.id); entry = null; }
    if (!entry) entry = open(display);
    entry.display = display;
    if (entry.loaded && !entry.win.isDestroyed()) entry.win.webContents.send('wall-state', states[display.id]);
  }
}

function open(display) {
  const win = new BrowserWindow({
    ...display.bounds,
    frame: false, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, focusable: false, hasShadow: false, show: false, backgroundColor: '#000000', title: 'Underglow', type: 'toolbar',
    webPreferences: { preload: config.preload, sandbox: true, contextIsolation: true, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' },
  });
  win.setIgnoreMouseEvents(true);
  const entry = { win, display, loaded: false, placed: false, fallback: null };
  windows.set(display.id, entry);
  win.webContents.on('did-finish-load', () => {
    entry.loaded = true;
    if (states[display.id]) win.webContents.send('wall-state', states[display.id]);
    entry.fallback = setTimeout(() => place(entry), READY_FALLBACK_MS);
  });
  win.webContents.on('console-message', (event) => {
    if (event.level === 'error' || event.level === 'warning') log(`[wallpaper page] ${event.message}`);
  });
  win.webContents.on('render-process-gone', (_event, details) => log(`[wallpaper] page gone (${details.reason})`));
  win.on('closed', () => {
    clearTimeout(entry.fallback);
    if (windows.get(display.id) !== entry) return;
    windows.delete(display.id);
    // Closed from outside (Explorer restarting takes its children along): made again while it still has something to show.
    setTimeout(() => { if (states[display.id] && !windows.has(display.id)) open(display); }, REOPEN_MS);
  });
  win.loadURL(`${SCHEME}://app/wallpaper/wallpaper.html`);
  return entry;
}

/** Into the desktop layer, then shown: the page has drawn the Windows wallpaper, so nothing changes as it appears. */
function place(entry) {
  clearTimeout(entry.fallback);
  if (entry.placed || entry.win.isDestroyed()) return;
  entry.placed = true;
  const buffer = entry.win.getNativeWindowHandle();
  const handle = buffer.length >= 8 ? buffer.readBigUInt64LE(0).toString() : String(buffer.readUInt32LE(0));
  const px = entry.display.pixels;
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', config.layer,
    '-Handle', handle, '-Left', String(px.x), '-Top', String(px.y), '-Width', String(px.width), '-Height', String(px.height)],
  { windowsHide: true, timeout: LAYER_TIMEOUT_MS }, (error, stdout) => {
    log(`[wallpaper] desktop layer: ${String(stdout || error?.message || '').trim()}`);
    if (entry.win.isDestroyed()) return;
    entry.win.showInactive();
    setTimeout(() => { if (!entry.win.isDestroyed()) entry.win.webContents.send('wall-shown'); }, SHOWN_DELAY_MS);
  });
}

/** The desk cleared: a window for each display, solid as the desktop's are, so its video can go straight to the screen. */
function showNight({ displays, states: next, above }) {
  if (!night) {
    night = new Map();
    for (const display of displays) night.set(display.id, openNight(display, next[display.id], above[display.id]));
    return;
  }
  for (const [id, entry] of night) {
    entry.state = next[id] ?? entry.state;
    if (entry.loaded && !entry.win.isDestroyed()) entry.win.webContents.send('wall-state', entry.state);
  }
}

function openNight(display, state, above) {
  const win = new BrowserWindow({
    ...display.bounds, type: 'toolbar', frame: false, thickFrame: false, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, focusable: false, hasShadow: false, show: false, alwaysOnTop: true, enableLargerThanScreen: true, backgroundColor: '#000000', title: 'Underglow',
    webPreferences: { preload: config.preload, sandbox: true, contextIsolation: true, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' },
  });
  const entry = { win, display, state, above, loaded: false, isNight: true };
  win.webContents.on('did-finish-load', () => { entry.loaded = true; win.webContents.send('wall-state', entry.state); });
  win.loadURL(`${SCHEME}://app/wallpaper/wallpaper.html`);
  return entry;
}

/** On screen, showing the Windows wallpaper as the curtain under it does, and beneath Underglow's own windows. */
function placeNight(entry) {
  const { win } = entry;
  if (win.isDestroyed() || !night || entry.isPlaced) return;
  entry.isPlaced = true;
  const beside = () => { try { win.moveAbove(`window:${entry.above}:0`); } catch { /* the curtain is gone: it ends */ } };
  win.setAlwaysOnTop(true, 'screen-saver');
  beside();
  win.showInactive();
  win.setBounds(entry.display.bounds);
  beside();
  say({ type: 'night-shown' });
  setTimeout(() => { if (!win.isDestroyed()) win.webContents.send('wall-shown'); }, SHOWN_DELAY_MS);
}

function endNight() {
  if (!night) return;
  const leaving = [...night.values()];
  night = null;
  for (const { win, state } of leaving) if (!win.isDestroyed()) win.webContents.send('wall-state', { ...state, top: null, topVisible: false, base: null, leaving: NIGHT_LEAVING_MS });
  setTimeout(() => {
    say({ type: 'night-over' });
    for (const { win } of leaving) if (!win.isDestroyed()) win.destroy();
  }, NIGHT_LEAVING_MS + 50);
}

function close(id) {
  const entry = windows.get(id);
  windows.delete(id);
  if (entry && !entry.win.isDestroyed()) entry.win.destroy();
}

async function evaluate({ id, code, night: inNight }) {
  const entry = [...((inNight ? night : windows)?.values() || [])].find((e) => !e.win.isDestroyed());
  let answer;
  try { answer = entry ? await entry.win.webContents.executeJavaScript(String(code), true) : { error: 'no wallpaper window' }; } catch (error) { answer = { error: String(error) }; }
  say({ type: 'evaled', id, answer });
}

function hear(line) {
  let message;
  try { message = JSON.parse(line); } catch { return; }
  if (message.type === 'config') config = message;
  else if (message.type === 'show' && config) show(Array.isArray(message.displays) ? message.displays : [], message.states);
  else if (message.type === 'night' && config) { if (Array.isArray(message.displays)) showNight(message); else endNight(); }
  else if (message.type === 'eval' && process.env.UNDERGLOW_DEV) evaluate(message);
}

app.on('window-all-closed', () => {});
app.whenReady().then(() => {
  protocol.handle(SCHEME, serve);
  const entryOf = (event) => [...windows.values(), ...(night?.values() || [])].find((e) => !e.win.isDestroyed() && e.win.webContents === event.sender);
  ipcMain.on('i18n-strings', (event) => { event.returnValue = null; });   // the wallpaper page has no words
  ipcMain.handle('wall-hello', (event) => { const entry = entryOf(event); return entry ? (entry.isNight ? entry.state : states[entry.display.id]) ?? null : null; });
  ipcMain.on('wall-ready', (event) => { const entry = entryOf(event); if (entry?.isNight) placeNight(entry); else if (entry) place(entry); });
  ipcMain.on('wall-still', (event, data) => {
    const entry = entryOf(event);
    if (entry && !entry.isNight) say({ type: 'still', display: entry.display.id, data: typeof data === 'string' ? data : null });
  });
  if (!pipeName) { app.quit(); return; }
  link = net.connect(pipeName);
  link.on('connect', () => say({ type: 'hello', token }));
  link.on('error', () => app.quit());
  link.on('close', () => app.quit());
  readLines(link, hear);
});
