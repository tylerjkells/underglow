// Underglow: light around the screen that moves with the music, and the desktop that goes with it. A personal remake of
// iBaila (see NOTICE.md): its pages (src/light, src/desktop...) and helper scripts (src/helpers) come from iBaila; this
// main process, which makes the windows and feeds them, is our own.

// Started again by the live wallpaper (livewall.js startHost) to hold its windows in a process of their own.
if (process.argv.includes('--underglow-wallpaper')) { require('./wallhost'); return; }
// And by panels.js, to hold the bar, the dock and the notch in theirs.
if (process.argv.includes('--underglow-panels')) { require('./panelhost'); return; }

const {
  app, BrowserWindow, desktopCapturer, ipcMain, Notification, powerMonitor, protocol, screen, session,
} = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');
const { Settings, WIDGETS } = require('./settings');
const { NowPlaying } = require('./nowplaying');
const { Lights } = require('./lights');
const { UnderglowTray } = require('./tray');
const { Desk, preferOf } = require('./desk');
const { Clock } = require('./clock');
const { News } = require('./news');
const { Weather } = require('./weather');
const { SystemMonitor } = require('./system');
const { CalendarWidget } = require('./calendar');
const { Listening } = require('./listening');
const { Visualizer } = require('./visualizer');
const { Scores } = require('./scores');
const { Focus } = require('./focus');
const { Playlist } = require('./playlist');
const { Player } = require('./player');
const frost = require('./frost');
const { LiveWall } = require('./livewall');
const { Videos } = require('./videos');
const { SettingsWindow } = require('./settingswin');
const { Effects, exeOf } = require('./effects');
const { Stickers } = require('./stickers');
const { ClearDesk } = require('./cleardesk');
const { LyricSearch } = require('./lyricsearch');
const { ArtistPage } = require('./artist');
const { Chooser } = require('./chooser');
const { Folders } = require('./folders');
const { CornerLyrics } = require('./cornerlyrics');
const { SpotifyLists } = require('./spotifylists');
const { SpotifyQueue } = require('./spotifyqueue');
const { ScreenCare } = require('./screencare');
const { Volume } = require('./volume');
const { Notch } = require('./notch');
const { Panels } = require('./panels');
const { Shell } = require('./shell');
const { TopBar } = require('./topbar');
const { Dock } = require('./dock');
const { Launchpad } = require('./launchpad');
const { TrayMenu } = require('./traymenu');
const { Switcher } = require('./switcher');
const { Shortcuts } = require('./shortcuts');
const { FilePlayer } = require('./fileplayer');
const clips = require('./clips');
const files = require('./files');
const { Helper } = require('./helper');
const { registerStubs } = require('./stubs');
const { Updates } = require('./updates');
const { startDevHooks } = require('./devhooks');
const catalog = require('./catalog');

const SRC = path.join(__dirname, '..');
const PRELOAD = path.join(__dirname, 'preload.js');
const SCHEME = 'ibaila';   // iBaila's pages expect their own origin (ibaila://app/...)
const IDLE_SECONDS = 30 * 60;
const COVER_WAIT_MS = 3500;     // a song with no cover by then gets one from the catalog   // this long without a key or the mouse, and the light rests ("rest when away")

// The pages load from ibaila://app/... rather than file://: a real origin lets them share the audio meter over a
// BroadcastChannel, load ES modules and AudioWorklets, and capture the system's sound (a secure context).
protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);
app.setName('Underglow');

/** The app's shared parts, handed to each feature. */
const underglow = {
  src: SRC,
  preload: PRELOAD,
  pageUrl: (page) => `${SCHEME}://app/${page}`,
  settings: null,
  nowPlaying: null,
  lights: null,
  tray: null,
  looks: null,
  engine: null,
  away: false,
  desktopFront: true,
  fullscreen: [],
  style: () => lightStyle(),
  relight: () => underglow.lights?.send('style', lightStyle()),
  care: null,
  volume: null,
  panels: null,     // the bar's, the dock's and the notch's windows
  notch: null,
  shell: null,      // the open windows and apps, for the bar and the dock
  bar: null,
  dock: null,
  launchpad: null,
  trayMenu: null,   // the system tray's icons, from the bar
  sendAudio: (channel, value) => sendAudio(channel, value),
  openSettings: null,
  desk: null,
  clock: null,
  news: null,
  playlist: null,
  player: null,
  livewall: null,
  videos: null,
  effects: null,
  stickers: null,
  clearDesk: null,
  artist: null,
  widgets: [],
  frostUrl: () => frost.frostUrl(underglow.pageUrl),
  keepDown: (handles) => keepDown(handles),
};
let audioWindow = null;
let isClosing = false;
let hearWindows = false;   // Chromium's capture failed or heard nothing here: the audio page hears Windows directly

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.whenReady().then(start).catch((error) => { console.error('[underglow] failed to start:', error); app.quit(); });
}

// A tray app: it keeps running when its windows close, until Quit.
app.on('window-all-closed', () => {});
app.on('before-quit', (event) => {
  if (underglow.effects?.holdQuit(event)) return;   // the music app turned back up first: the quit comes again then
  // Whatever goes wrong from here on is for the log: a dialog would hold up the close, and an update waiting for it.
  if (!isClosing) process.on('uncaughtException', (error) => console.warn('[closing]', error.stack));
  isClosing = true;
  Helper.closing();
  underglow.updates?.stop(); underglow.player?.stop(); underglow.volume?.stop(); underglow.livewall?.destroy(); for (const widget of underglow.widgets) widget.close(); underglow.cornerLyrics?.close(); underglow.notch?.close(); underglow.trayMenu?.stop(); underglow.shell?.stop(); underglow.panels?.stop(); underglow.desk?.close(); underglow.nowPlaying?.stop(); underglow.lights?.destroy(); });

/** Newer versions (updates.js), offered in the notch, or by Windows' own notice while the notch is off. */
function openUpdates() {
  const { settings, notch, tray, settingsWin } = underglow;
  const updates = underglow.updates = new Updates({
    updater: require('electron-updater').autoUpdater,
    version: app.getVersion(),
    file: path.join(app.getPath('userData'), 'updates.json'),
    isOn: () => settings.get().general.updates && app.isPackaged,
    quit: (then) => { app.once('quit', then); app.quit(); },
  });
  const notice = (title, body) => {
    if (settings.get().notch.isOn || !Notification.isSupported()) return;
    const n = new Notification({ title, body, silent: true });
    n.on('click', () => underglow.openSettings('general'));
    n.show();
  };
  updates.on('change', () => { notch.sayUpdate(); settingsWin.sayUpdate(); if (updates.state.kind !== 'getting') tray.refresh(); });
  updates.on('offer', (version) => { notch.send('notch-news', { kind: 'update', state: 'ready', title: `Underglow ${version}` }); notice(`Underglow ${version} is ready`, 'Click to see it in Settings.'); });
  updates.on('updated', (version) => setTimeout(() => { notch.send('notch-news', { kind: 'update', state: 'updated', title: `Underglow ${version}` }); notice(`Underglow is now ${version}`, 'Your settings are as you left them.'); }, 8000));
  updates.start();
}

async function start() {
  app.setAppUserModelId('com.underglow.light');
  serveFiles();
  allowSystemAudio();

  // The light's own modules, shared with the main process: the looks' list and reach, the default style, colors.
  underglow.looks = await import(pathToFileURL(path.join(SRC, 'light', 'looks.js')).href);
  underglow.engine = await import(pathToFileURL(path.join(SRC, 'light', 'engine.js')).href);

  const settings = underglow.settings = new Settings(underglow.engine.DEFAULT_STYLE);
  settings.load();
  settings.watch();
  ipcMain.handle('get-style', () => settings.get());
  ipcMain.on('set-style', (_event, patch) => settings.set(patch));

  const nowPlaying = underglow.nowPlaying = new NowPlaying(path.join(SRC, 'helpers', 'smtc.ps1'));

  const lights = underglow.lights = new Lights({
    preload: PRELOAD,
    url: underglow.pageUrl('light/light.html'),
    reachOf: underglow.looks.reachOf,
    style: lightStyle,
    // What a display's light is told as soon as it is ready, after its layout and style.
    initial: () => [
      ['playing', nowPlaying.state.playing],
      ['artwork', nowPlaying.state.artwork],
      ['ticker', tickerText()],
    ],
  });
  lights.start();
  openAudio();
  const tray = underglow.tray = new UnderglowTray(underglow);
  tray.start();
  const desk = underglow.desk = new Desk(underglow);
  const clock = underglow.clock = new Clock(underglow);
  const news = underglow.news = new News(underglow);
  underglow.folders = new Folders();
  underglow.files = new FilePlayer(underglow);
  const playlist = underglow.playlist = new Playlist(underglow);
  underglow.player = new Player(underglow);
  const spotifyLists = underglow.spotifyLists = new SpotifyLists(underglow);
  spotifyLists.on('change', () => playlist.pushLists());
  const spotifyQueue = underglow.spotifyQueue = new SpotifyQueue(underglow);
  spotifyQueue.on('change', () => { playlist.publish(); playlist.pushLists(); });
  underglow.switcher = new Switcher(underglow);
  const cornerLyrics = underglow.cornerLyrics = new CornerLyrics(underglow);
  const shortcuts = underglow.shortcuts = new Shortcuts(underglow);
  // Top one first, under the player; Underglow's own widgets after (main/underglowwidget.js).
  const own = { weather: Weather, system: SystemMonitor, calendar: CalendarWidget, listening: Listening, visualizer: Visualizer, scores: Scores, focus: Focus };
  underglow.ownWidgets = WIDGETS.map(([part]) => new own[part](underglow));
  underglow.widgets = [playlist, clock, news, ...underglow.ownWidgets];
  underglow.videos = new Videos(underglow);
  const effects = underglow.effects = new Effects(underglow);
  underglow.volume = new Volume(underglow);
  const panels = underglow.panels = new Panels({
    src: SRC, preload: PRELOAD, i18n: () => underglow.settingsWin?.strings() ?? null,
    onLost: () => { bar.sync(); dock.sync(); notch.sync(); cornerLyrics.sync(); },
  });
  const notch = underglow.notch = new Notch(underglow);
  underglow.iconFolder = path.join(app.getPath('userData'), 'icons');
  underglow.shell = new Shell(underglow);
  underglow.trayMenu = new TrayMenu(underglow);
  const bar = underglow.bar = new TopBar(underglow);
  const dock = underglow.dock = new Dock(underglow);
  underglow.launchpad = new Launchpad(underglow);
  underglow.clearDesk = new ClearDesk(underglow);
  underglow.lyricSearch = new LyricSearch(underglow);
  underglow.artist = new ArtistPage(underglow);
  underglow.chooser = new Chooser(underglow);
  const stickers = underglow.stickers = new Stickers(underglow);
  stickers.register('player', () => underglow.desk?.win);
  stickers.register('clock', () => underglow.clock?.win);
  stickers.register('playlist', () => underglow.playlist?.win);
  effects.on('running', () => underglow.aimLoopback?.());
  const settingsWin = underglow.settingsWin = new SettingsWindow(underglow);
  // Opened from the bar, say, whose process had the click: Windows would leave it behind the other windows.
  underglow.openSettings = (group) => { settingsWin.open(group); underglow.shell.bringForward(settingsWin.win); };
  underglow.toggleSettings = () => settingsWin.toggle();
  app.on('second-instance', () => settingsWin.open());
  const livewall = underglow.livewall = new LiveWall(underglow);
  openUpdates();
  registerStubs(new Set(['wall-status', 'effects-model', 'stickers-get', 'stickers-drop']));
  startDevHooks(underglow);

  settings.on('change', () => {
    followChoice();
    lights.sync();
    lights.send('style', lightStyle());
    lights.stepAside(underglow.fullscreen, settings.get().energy.hideInFullScreen);
    watchDesktop();
    shortcuts.sync();
    tray.refresh();
    tray.draw();
    desk.sync();
    for (const widget of underglow.widgets) widget.sync();
    livewall.sync();
    bar.sync();
    dock.sync();
    notch.sync();
    cornerLyrics.sync();
    settingsWin.style();
  });
  nowPlaying.on('playing', (on) => {
    lights.send('playing', on);
    sendAudio('music-plays', on);
    sendAudio('listen', on);
    tray.refresh();
    tray.pulse();
    console.log(`[now playing] ${on ? 'playing' : 'stopped'}`);
  });
  nowPlaying.on('artwork', (dataUrl) => { lights.send('artwork', dataUrl); tray.draw(); desk.pushNow(); playlist.publish(); settingsWin.artwork(dataUrl); });
  nowPlaying.on('heard', (song) => { desk.heard(song); playlist.heard(song); spotifyQueue.heard(); livewall.heard(song); cornerLyrics.update(); coverWhenMissing(); effects.apply(); underglow.aimLoopback?.(); });
  nowPlaying.on('cover', (rects) => { livewall.covered(rects); cornerLyrics.update(); spotifyQueue.look(); });
  nowPlaying.on('song', () => {
    lights.send('ticker', tickerText());
    tray.refresh();
    console.log(`[now playing] ${tickerText() || 'nothing'}`);
  });
  nowPlaying.on('fullscreen', (rects) => {
    underglow.fullscreen = rects;
    notch.update();
    bar.update();
    dock.update();
    lights.stepAside(rects, settings.get().energy.hideInFullScreen);
    cornerLyrics.update();
  });
  nowPlaying.on('energySaver', () => lights.send('style', lightStyle()));
  nowPlaying.on('desktopFront', (front) => { underglow.desktopFront = front; lights.send('style', lightStyle()); });
  nowPlaying.on('started', () => { keptDown = null; watchingDesktop = null; followed = null; followChoice(); watchDesktop(); keepDown(); livewall.coverOn = false; livewall.watchCover(); livewall.push(); });
  nowPlaying.start();
  followChoice();
  desk.sync();
  for (const widget of underglow.widgets) widget.sync();
  bar.sync();
  dock.sync();
  notch.sync();
  cornerLyrics.sync();
  shortcuts.sync();
  tray.refresh();
  setInterval(() => keepDown(), 2000);
  underglow.care = new ScreenCare(underglow);
  watchDesktop();
  watchAway();
  // A bar or the taskbar came or went: Windows pushes the windows about, and there is more room or less.
  let moving = null;
  screen.on('display-metrics-changed', () => { clearTimeout(moving); moving = setTimeout(() => underglow.care.move(), 400); });

  ipcMain.on('light-lost', (event) => lights.lost(event.sender));
  ipcMain.on('audio-ready', (event) => {
    if (!audioWindow || event.sender !== audioWindow.webContents) return;
    sendAudio('music-plays', nowPlaying.state.playing);
    sendAudio('listen', nowPlaying.state.playing);
    sendAudio('panels-meter', Boolean(notch.win));
  });
  ipcMain.on('panels-meter', (event, value) => { if (audioWindow && event.sender === audioWindow.webContents) notch.send('meter', value); });
  listenToWindows();
  for (const name of ['on-battery', 'on-ac']) powerMonitor.on(name, () => lights.send('style', lightStyle()));
}

/** The style the light pages draw with: the settings, with the energy rules applied. */
function lightStyle() {
  const s = underglow.settings.get();
  const style = { ...s };
  if (s.energy.saveOnBattery && powerMonitor.isOnBatteryPower()) style.budget = 'low';
  if (s.energy.stillInLowPower && underglow.nowPlaying?.energySaver) style.motion = 'still';
  if (s.energy.restWhenAway && underglow.away) style.isOn = false;
  if (underglow.care?.lightOut) style.isOn = false;
  if (s.onlyOnDesktop && !underglow.desktopFront) style.isOn = false;
  return style;
}

function tickerText() {
  const { title, artist } = underglow.nowPlaying.state;
  return title ? (artist ? `${title} · ${artist}` : title) : '';
}

/** Some players give Windows no cover (Spotify, at times): the song's cover is then found in the catalog, so the
 *  light, the tray and the player still take its colors. */
let coverFor = '';
const covers = new Map();   // song key → data: URL (or null: none found)
function coverWhenMissing() {
  const key = underglow.nowPlaying.songKey();
  if (!key || key === coverFor) return;
  coverFor = key;
  setTimeout(async () => {
    const { nowPlaying } = underglow;
    if (nowPlaying.state.artwork || nowPlaying.songKey() !== key) return;
    if (!covers.has(key)) {
      const { title, artist, album } = nowPlaying.song;
      try {
        const art = await catalog.songArt(title, artist || '', album || '');
        covers.set(key, art ? await catalog.dataUrlOf(art) : null);
        console.log(`[cover] ${art ? 'found in the catalog' : 'none found'} for ${title}`);
      } catch (error) {
        console.warn('[cover] lookup failed:', error.message);
        return;
      }
      if (covers.size > 30) covers.delete(covers.keys().next().value);
    }
    nowPlaying.fallbackArtwork(key, covers.get(key));
  }, COVER_WAIT_MS);
}

/** Underglow's desktop windows (the player...) are kept just above the desktop, under every app, as widgets are; none
 *  while one of them has the keyboard (`handles` []), so it can come forward. */
/** The media helper follows the session of the place the user listens (the source menu), or Windows' own. */
let followed = null;
function followChoice() {
  const pattern = preferOf(underglow.settings.get().listenChoice);
  if (pattern === followed || !underglow.nowPlaying) return;
  followed = pattern;
  underglow.nowPlaying.command(`prefer ${pattern}`.trim());
}

let keptDown = null;
let keysTaken = false;
function keepDown(handles) {
  if (handles) keysTaken = handles.length === 0;
  else if (handles === null) keysTaken = false;
  const list = keysTaken || underglow.clearDesk?.active ? [] : [underglow.desk, ...underglow.widgets].map((w) => w?.handle()).filter(Boolean);
  const text = list.join(' ');
  if (text === keptDown) return;
  keptDown = text;
  underglow.nowPlaying?.command(`desk-windows ${text}`.trim());
}

/** "Only on the desktop": the helper says whether the desktop (or Underglow) is in front. */
let watchingDesktop = null;
function watchDesktop() {
  const on = Boolean(underglow.settings.get().onlyOnDesktop);
  if (on === watchingDesktop) return;
  watchingDesktop = on;
  underglow.desktopFront = true;
  underglow.nowPlaying.command(`watch-desk ${on ? 'on' : 'off'} ${process.pid}`);
}

/** Away: the screen locked, or no key or mouse for a long while (someone listening without touching the PC is still
 *  there, so it takes a while). */
function watchAway() {
  const setAway = (away) => {
    if (away === underglow.away) return;
    underglow.away = away;
    underglow.lights.send('style', lightStyle());
    underglow.cornerLyrics.update();
  };
  powerMonitor.on('lock-screen', () => setAway(true));
  powerMonitor.on('unlock-screen', () => setAway(false));
  setInterval(() => setAway(powerMonitor.getSystemIdleState(IDLE_SECONDS) !== 'active'), 15000);
}

// ---- files ---------------------------------------------------------------------------------------------------------
/** ibaila://app/... : the pages' own files under src, and the pictures and videos they show. */
function serveFiles() {
  protocol.handle(SCHEME, async (request) => {
    let pathname;
    try { pathname = decodeURIComponent(new URL(request.url).pathname); } catch { return files.notFound(); }
    if (pathname === '/frost.jpg') {
      const jpeg = frost.frostJpeg();
      return jpeg ? new Response(jpeg, { headers: { 'content-type': 'image/jpeg' } }) : files.notFound();
    }
    if (pathname === '/wallpaper.jpg') {
      const file = frost.wallpaperFile();
      return file ? files.serveFile(file, request, 'image/jpeg') : files.notFound();
    }
    if (pathname.startsWith('/clip/')) {
      const file = files.inside(clips.folder(), pathname.slice('/clip/'.length));
      return file ? files.serveFile(file, request) : files.notFound();
    }
    if (pathname.startsWith('/desktop-video/')) {
      const file = underglow.videos?.fileOf(pathname.slice('/desktop-video/'.length));
      return file ? files.serveFile(file, request) : files.notFound();
    }
    if (pathname.startsWith('/cover/')) {
      return (await underglow.artist?.serveCover(pathname.slice('/cover/'.length))) || files.notFound();
    }
    // The user's own songs, and their pictures: only files in the folders they added.
    if (pathname.startsWith('/song/')) {
      const file = pathname.slice('/song/'.length);
      return underglow.folders?.knows(file) ? files.serveFile(file, request) : files.notFound();
    }
    if (pathname.startsWith('/song-art/')) {
      const file = pathname.slice('/song-art/'.length);
      const art = underglow.folders?.knows(file) ? underglow.folders.artworkOf(file) : null;
      const [, type, data] = /^data:([^;]+);base64,(.*)$/.exec(art || '') || [];
      return data ? new Response(Buffer.from(data, 'base64'), { headers: { 'content-type': type, 'cache-control': 'max-age=3600' } }) : files.notFound();
    }
    if (pathname.startsWith('/sticker/')) {
      const file = underglow.stickers?.fileOf(pathname.slice('/sticker/'.length));
      return file ? files.serveFile(file, request, 'image/png') : files.notFound();
    }
    const file = files.inside(SRC, pathname);
    return file ? files.serveFile(file, request) : files.notFound();
  });
}

// ---- the system's sound ----------------------------------------------------------------------------------------------
// The audio page asks for the screen with audio (getDisplayMedia); it is handed Windows' loopback, what the speakers
// play. Never the microphone. The video track it comes with is stopped at once (audio.js).
function allowSystemAudio() {
  session.defaultSession.setDisplayMediaRequestHandler((_request, callback) => {
    desktopCapturer.getSources({ types: ['screen'] })
      .then((sources) => callback(sources.length ? { video: sources[0], audio: 'loopback' } : {}))
      .catch(() => callback({}));
  });
}

function openAudio() {
  audioWindow = new BrowserWindow({
    show: false,
    skipTaskbar: true,
    webPreferences: { preload: PRELOAD, sandbox: true, contextIsolation: true, backgroundThrottling: false },
  });
  audioWindow.webContents.on('did-finish-load', () => {
    const { playing } = underglow.nowPlaying.state;
    sendAudio('music-plays', playing);
    sendAudio('listen', playing);
    underglow.tray?.draw();
  });
  audioWindow.webContents.on('render-process-gone', () => setTimeout(() => { audioWindow.destroy(); openAudio(); }, 1000));
  audioWindow.webContents.on('console-message', (event) => console.log(`[audio] ${event.message}`));
  audioWindow.loadURL(underglow.pageUrl(`light/audio.html${hearWindows ? '?windows' : ''}`));
}

/** Where Chromium can't hear the PC's sound, the audio page asks for Windows' own (windows-sound): iBaila's helper
 *  (loopback.ps1) hears the music app's processes alone, whatever output they play to, and measures it as the page
 *  would; its values go to the page as windows-meter. */
function listenToWindows() {
  const loopback = new Helper('loopback', path.join(SRC, 'helpers', 'run.ps1'), ['-Helper', 'loopback']);
  let on = false;
  loopback.on('line', (line) => {
    if ('decibels' in line) { if (on) sendAudio('windows-meter', line); return; }
    if (line.started || line.error) console.log(`[audio] Windows' sound: ${line.started ? `hearing ${line.started}` : line.error}`);
  });
  loopback.on('ended', () => { if (on) setTimeout(() => { if (on) loopback.write(target()); }, 2000); });
  let aimed = '';
  const target = () => {
    if (underglow.effects?.running()) return 'on';
    const exe = exeOf(underglow.nowPlaying.song?.app);
    return exe ? `on ${exe}` : 'on';
  };
  underglow.aimLoopback = () => {
    if (!on) return;
    const next = target();
    if (next !== aimed) { aimed = next; loopback.write(next); }
  };
  ipcMain.on('windows-sound', (event, want) => {
    if (!audioWindow || event.sender !== audioWindow.webContents) return;
    hearWindows = true;
    on = Boolean(want);
    aimed = on ? target() : 'off';
    loopback.write(aimed);
  });
  app.on('before-quit', () => {
    if (underglow.effects?.holding && !underglow.effects.quitReady) return;
    on = false;
    if (loopback.child) { loopback.write('off'); loopback.stop(); }
  });
}

function sendAudio(channel, value) {
  if (audioWindow && !audioWindow.isDestroyed() && !audioWindow.webContents.isLoading()) audioWindow.webContents.send(channel, value);
}
