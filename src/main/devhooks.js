// For testing only, and only when UNDERGLOW_DEV names a folder: Underglow's desktop windows sit under every app, so a screenshot
// can't see them. Every few seconds each one's own picture is saved there (<name>.png); and a script dropped there as
// <name>.eval.js is run in that window's page once, its answer written to <name>.eval.out; main.do names one of a few
// actions (ACTIONS) for the app to take. Never on otherwise.
const fs = require('fs');
const path = require('path');

const EVERY_MS = Number(process.env.UNDERGLOW_DEV_MS) || 3000;

const ACTIONS = {
  // Shown without taking the keyboard from whoever is at the PC.
  'open-switcher': (underglow) => { underglow.switcher.open(); const { win } = underglow.switcher; win.removeAllListeners('blur'); win.removeAllListeners('ready-to-show'); win.once('ready-to-show', () => win.showInactive()); },
  'close-switcher': (underglow) => underglow.switcher.close(),
  // Underglow told a song with timed words plays, 25 s in (the music itself untouched).
  'corner-pretend': (underglow) => {
    const { desk } = underglow, real = desk.now.bind(desk), at = Date.now() / 1000;
    desk.now = () => ({ ...real(), track: { id: 'pretend', title: 'exile', artist: 'Taylor Swift', album: 'folklore', duration: 285 }, playing: true, clock: { seconds: 25, at, running: true } });
    desk.pushNow();
  },
  'corner-state': (underglow) => {
    const { screen } = require('electron');
    const { cornerLyrics: c, livewall: w } = underglow;
    fs.writeFileSync(path.join(process.env.UNDERGLOW_DEV, 'corner.json'), JSON.stringify({ shown: c.shown, visible: c.win?.isVisible(), bounds: c.win?.getBounds(), corner: c.settings().corner,
      when: c.settings().when, playerHidden: c.playerHidden(), cover: w.cover, displayCovered: w.covers(screen.getPrimaryDisplay()), shortcuts: [...underglow.shortcuts.held] }));
  },
  // The screen's care: as if untouched for hours; as if the pointer had been far for long; as it is.
  'care-away': (underglow) => { underglow.care.idle = () => 7200; },
  'care-back': (underglow) => { underglow.care.idle = () => 0; },
  'care-dim': (underglow) => { for (const [, w] of underglow.care.shown()) underglow.care.windows.get(w.win).litUntil = 0; },
  'care-state': (underglow) => {
    const { care, desk, widgets } = underglow;
    fs.writeFileSync(path.join(process.env.UNDERGLOW_DEV, 'care.json'), JSON.stringify({ away: care.away, lightOut: care.lightOut, light: underglow.style().isOn, offset: care.offset(),
      windows: Object.fromEntries(care.shown().map(([part, w]) => [part, [care.windows.get(w.win)?.told, w.win.getBounds().x, w.win.getBounds().y]])) }));
  },
  // The bar and the dock beside what stands at the screen's edges.
  aside: (underglow) => { underglow.bar.bounds = () => ({ x: 3000, y: 150, width: 1900, height: 28 }); underglow.dock.bounds = () => ({ x: 3000, y: 480, width: 1900, height: 420 }); underglow.bar.place(); underglow.dock.fit(); },
  'dock-over': (underglow) => { underglow.dock.feelPointer = () => {}; underglow.dock.send('dock-over', { x: 950, y: 380 }); },
  'dock-out': (underglow) => underglow.dock.send('dock-over', false),
  'dock-tuck': (underglow) => { underglow.dock.send('dock-over', false); underglow.dock.setOut(false); },
  // What the dock would do, written down instead of done; and how it stands.
  'dock-dry': (underglow) => { const did = []; underglow.dock.act = (action, value) => { did.push([action, value?.key ?? value]); fs.writeFileSync(path.join(process.env.UNDERGLOW_DEV, 'dock-did.json'), JSON.stringify(did)); }; },
  'dock-state': ({ dock }) => fs.writeFileSync(path.join(process.env.UNDERGLOW_DEV, 'dock-state.json'), JSON.stringify({ out: dock.out, isUnder: dock.isUnder, area: dock.underArea, shapes: dock.shapes })),
  'open-marker': (underglow) => underglow.panels.open({ path: path.join(process.env.UNDERGLOW_DEV, 'marker.cmd') }),
  // The launchpad off the screen, where it covers no one's work and stays as the focus moves on.
  'launchpad-aside': ({ launchpad }) => { launchpad.open(); const { win } = launchpad; win.removeAllListeners('blur'); win.removeAllListeners('ready-to-show'); win.setBounds({ x: -9000, y: 100, width: 1800, height: 900 }); win.once('ready-to-show', () => win.showInactive()); },
  'tray-aside': ({ trayMenu }) => { trayMenu.toggle(1000); const { win } = trayMenu; if (!win) return; win.removeAllListeners('blur'); win.removeAllListeners('ready-to-show'); win.setBounds({ ...win.getBounds(), x: -9000, y: 100 }); win.once('ready-to-show', () => win.showInactive()); },
  // The notch's chat with a stand-in for Claude (<dir>/claude-fake.js), which costs nothing.
  'chat-fake': ({ notch }) => { const { spawn } = require('child_process'); notch.chat.find = () => 'claude'; notch.chat.startProcess = (_program, _args, options) => spawn(process.execPath, [path.join(process.env.UNDERGLOW_DEV, 'claude-fake.js')], { ...options, env: { ...options.env, ELECTRON_RUN_AS_NODE: '1' } }); },
  'chat-real': ({ notch }) => { const { ClaudeChat, findClaude } = require('./claudechat'); notch.chat.find = findClaude; notch.chat.startProcess = new ClaudeChat({ folder: '', model: () => '' }).startProcess; notch.chat.fresh(); },
  // Everything the panels show, off the screen; and closing while there's still much to say.
  'all-aside': ({ settings, bar, dock, notch }) => {
    bar.bounds = () => ({ x: -9000, y: 0, width: 1900, height: 39 }); dock.bounds = () => ({ x: -9000, y: 700, width: 1900, height: 420 }); notch.bounds = () => ({ x: -9000, y: 100, width: 821, height: 540 });
    settings.set({ bar: { isOn: true }, dock: { isOn: true }, notch: { isOn: true } });
  },
  quit: () => require('electron').app.quit(),
  'quit-busy': ({ dock, notch, shell }) => { setInterval(() => { dock.last = ''; dock.publish(); notch.send('notch-lyrics', false); shell.helper.write('{"do":"none"}'); }, 1); require('electron').app.quit(); },
  // The real look and the real update, as the buttons do them.
  'update-check': ({ updates }) => updates.check(true),
  'update-go': ({ updates }) => updates.get(),
  'settings-aside': (underglow) => { underglow.settingsWin.open('general'); underglow.settingsWin.win.setPosition(-9000, 200); },
  // A newer version pretended, in each of its states; nothing is fetched.
  ...Object.fromEntries(['ready', 'getting', 'failed', 'none'].map((kind) => [`update-${kind}`, ({ updates }) => { updates.updater = { downloadUpdate: async () => {}, checkForUpdates: async () => {}, install: () => false }; updates.set({ kind, version: '9.9.9', percent: 42 }); }])),
  // For the README's pictures: a made-up song (<dir>/song.json) and sessions (<dir>/sessions.json), nothing of the user's.
  pictures: ({ nowPlaying, notch, desk, ownWidgets }) => {
    const told = (name) => JSON.parse(fs.readFileSync(path.join(process.env.UNDERGLOW_DEV, name), 'utf8'));
    nowPlaying.stop();
    nowPlaying.command = () => {};
    nowPlaying.read(JSON.stringify(told('song.json')));
    notch.claude.stop();
    notch.claude.list = told('sessions.json');
    notch.claude.start = () => {};
    notch.claude.folders = () => [];
    notch.publish();
    for (const [i, win] of [desk?.win, ...ownWidgets.map((w) => w.win)].entries()) if (win) win.setPosition(-9000, 900 + i * 40);
  },
  'notch-aside': ({ notch }) => { notch.bounds = () => ({ x: -9000, y: 100, width: 821, height: 540 }); notch.fit(); notch.feelPointer = () => {}; },
  launchpad: (underglow) => underglow.launchpad.toggle(),
  'notch-open': (underglow) => { underglow.notch.typing = true; underglow.notch.setOpen(true); },   // held open, as if written in
  'notch-close': (underglow) => { underglow.notch.typing = false; underglow.notch.setOpen(false); },
  'notch-news': (underglow) => underglow.notch.send('notch-news', { kind: 'claude', state: 'done', title: 'Build the notch' }),
  'show-queue': (underglow) => underglow.playlist.show('queue'),
  'show-continue': (underglow) => underglow.playlist.show(null),
  // The queue told that its next song but one plays (the music itself untouched), and what its panel then shows.
  'queue-pretend': (underglow) => { const q = underglow.spotifyQueue, song = { ...q.songs[2], playing: true, app: 'Spotify' }; q.playing = () => song; q.playingKey = ''; q.heard(); },
  'next-corner': (underglow) => underglow.cornerLyrics.move(),
  'open-settings': (underglow) => underglow.openSettings(),
  'open-news-settings': (underglow) => underglow.openSettings('news'),
  'refresh-news': (underglow) => underglow.news.refresh(true),
  'open-widget-settings': (underglow) => underglow.openSettings('widgets:weather'),
  'open-scores-settings': (underglow) => underglow.openSettings('widgets:scores'),
  // A minute's focus, to see a round end (its chime, a break, the music paused) without waiting 25 minutes.
  // The same, the music left alone: what it would have told the player is written to the log instead.
  'focus-dry-run': (underglow) => { const f = underglow.ownWidgets.find((w) => w.part === 'focus'); f.command = (text) => console.log(`[focus] would ${text} the music`); },
  // The visualizer told a song plays (the music itself untouched), for a test that sends it a made-up meter.
  'visualizer-pretend': (underglow) => { const v = underglow.ownWidgets.find((w) => w.part === 'visualizer'); v.send('now', { ...underglow.desk.now(), playing: true }); },
  'visualizer-real': (underglow) => { const v = underglow.ownWidgets.find((w) => w.part === 'visualizer'); v.send('now', underglow.desk.now()); },
  'focus-short': (underglow) => { const f = underglow.ownWidgets.find((w) => w.part === 'focus'); f.act('reset'); f.leftMs = 6000; f.fresh = false; f.act('toggle'); },
  'close-settings': (underglow) => underglow.settingsWin.close(true),
  'open-light-picker': (underglow) => underglow.settingsWin.openPicker('light', 'lightpicker/picker.html', 'Lights'),
  'open-lyric-picker': (underglow) => underglow.settingsWin.openPicker('lyrics', 'lyricpicker/picker.html', 'Lyrics'),
  // A sticker made of <dir>/sticker-source.png (or .jpg), as "Add Sticker…" would, without its dialog.
  'make-sticker': (underglow) => {
    const dir = process.env.UNDERGLOW_DEV;
    const source = ['png', 'jpg'].map((ext) => path.join(dir, `sticker-source.${ext}`)).find((f) => fs.existsSync(f));
    if (source) underglow.stickers.addFile(source);
  },
  'remove-stickers': (underglow) => underglow.stickers.removeAll(),
  'search-lyrics': (underglow) => underglow.lyricSearch.open(),
  // Two made-up players playing at once (no real app has these names: keeping one pauses nothing).
  'fake-two-players': (underglow) => underglow.nowPlaying.emit('line', { sessions: [
    { app: 'Test.PlayerOne', playing: true, title: 'First Song', artist: 'Someone' },
    { app: 'Test.PlayerTwo', playing: true, title: 'Second Song', artist: 'Someone Else' }] }),
  // A folder of silent test songs next to the hook folder (music-test), played without pausing other apps.
  'add-test-folder': (underglow) => {
    const ids = underglow.folders.add([path.join(process.env.UNDERGLOW_DEV, '..', 'music-test')]);
    if (ids[0]) underglow.playlist.show(ids[0]);
  },
  'play-test-folder': (underglow) => {
    const id = underglow.playlist.showing();
    if (!id) return;
    underglow.files.pauseOthers = () => {};
    underglow.files.playFolder(id, 0);
  },
  'files-next': (underglow) => underglow.nowPlaying.command('next'),
  'files-stop': (underglow) => underglow.files.stop(),
  'remove-test-folder': (underglow) => { const id = underglow.playlist.showing(); if (id) underglow.playlist.removeFolder(id); },
  // The player's window switched between letting clicks through and taking them, 10 times a second for 10 s, with
  // no pointer involved: what the switch alone costs the rest of the screen.
  'solid-storm': (underglow) => {
    let n = 0;
    const timer = setInterval(() => { underglow.desk.setSolid(n % 2 === 0); if (++n >= 100) { clearInterval(timer); underglow.desk.setSolid(false); } }, 100);
  },
  'solid-on': (underglow) => underglow.desk.setSolid(true),
  'solid-off': (underglow) => underglow.desk.setSolid(false),
  'desk-handle': (underglow) => fs.writeFileSync(path.join(process.env.UNDERGLOW_DEV, 'desk.handle'), String(underglow.desk.handle())),
  // Once the wallpaper's video plays (the desktop in sight): its frame rate through five 8 s parts, nothing; a pointer
  // sweeping over the player (made-up mouse moves, sent to the page alone); nothing; the click switching alone; nothing.
  // The answer goes to stutter.json.
  'stutter-test': (underglow) => stutterTest(underglow),
  'gpu-info': async () => {
    const { app } = require('electron');
    const info = await app.getGPUInfo('complete');
    fs.writeFileSync(path.join(process.env.UNDERGLOW_DEV, 'gpu-info.json'), JSON.stringify({
      switches: process.argv.filter((s) => s.startsWith('--')), features: app.getGPUFeatureStatus(),
      overlay: info.auxAttributes?.overlayInfo || info.overlayInfo || null,
      aux: Object.fromEntries(Object.entries(info.auxAttributes || {}).filter(([k]) => /overlay|direct|composition|mpo|swap/i.test(k))),
    }, null, 1));
  },
  // The pointer told to the player as if over its source button, then away: does it take clicks, then let them through?
  'pointer-probe': async (underglow) => {
    const { screen } = require('electron');
    const d = underglow.desk, win = d.win, b = win.getBounds();
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const at = await win.webContents.executeJavaScript("(() => { const r = document.querySelector('.source-button').getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; })()");
    const result = { bounds: b, cursor: screen.getCursorScreenPoint(), loopAlive: Boolean(d.pointerTimer), solidBefore: d.solid, heard: [] };
    // The real pointer's own checks held meanwhile: they would tell the page where the real pointer is.
    const ownFeel = d.feelPointer;
    d.feelPointer = () => {};
    clearTimeout(d.pointerTimer);
    const { ipcMain } = require('electron');
    const listen = (_e, solid) => result.heard.push(solid);
    ipcMain.on('desk-solid', listen);
    d.felt({ x: b.x + at[0], y: b.y + at[1] }, b);
    await wait(400);
    result.solidOver = d.solid;
    d.felt({ x: b.x - 500, y: b.y - 500 }, b);
    await wait(400);
    result.solidAway = d.solid;
    ipcMain.removeListener('desk-solid', listen);
    d.feelPointer = ownFeel;
    d.feelPointer();
    result.scale = screen.getDisplayMatching(b).scaleFactor;
    result.px = screen.dipToScreenRect(win, b);
    fs.writeFileSync(path.join(process.env.UNDERGLOW_DEV, 'probe.json'), JSON.stringify(result, null, 1));
  },
  'close-pickers': (underglow) => { underglow.settingsWin.closePicker('light'); underglow.settingsWin.closePicker('lyrics'); },
};

const PART_MS = 10000;
// The real pointer is moved across the player by the test script (stutter-run.ps1) in each hover part.
const PARTS = ['still', 'hover', 'still'];
async function stutterTest(underglow) {
  const { screen } = require('electron');
  const dir = process.env.UNDERGLOW_DEV;
  const out = (o) => fs.writeFileSync(path.join(dir, 'stutter.json'), JSON.stringify(o, null, 1));
  // The wallpaper's windows are in their own process (wallhost.js): code runs there by the pipe.
  const wall = { webContents: { executeJavaScript: (code) => underglow.livewall.evalWall(code, PART_MS * PARTS.length + 60000) } };
  const desk = underglow.desk?.win;
  if (!underglow.livewall?.host || !desk) { out({ error: 'no wallpaper process or player window' }); return; }
  out({ waiting: 'for the wallpaper video to play' });
  const until = Date.now() + 5 * 60 * 1000;
  while (Date.now() < until) {
    const playing = await wall.webContents.executeJavaScript("[...document.querySelectorAll('video')].some((v) => !v.paused && v.readyState >= 2)").catch(() => false);
    if (playing) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  if (Date.now() >= until) { out({ error: 'the video never played (desktop covered?)' }); return; }
  // Every switch between taking clicks and letting them through, counted.
  let switches = 0;
  const ownSetSolid = underglow.desk.setSolid;
  underglow.desk.setSolid = function (solid) { if (Boolean(solid) !== this.solid) switches++; return ownSetSolid.call(this, solid); };
  const total = PART_MS * PARTS.length;
  const deskPx = screen.dipToScreenRect(desk, desk.getBounds());
  out({ running: true, startedAt: Date.now() + 1500, partMs: PART_MS, parts: PARTS, deskPx });
  await new Promise((r) => setTimeout(r, 1500));
  const counting = wall.webContents.executeJavaScript(`(async () => {
    const MS = ${total}, start = performance.now(), frames = [], seen = new Set(), before = new Map(), paused = [];
    const pausedTimer = setInterval(() => paused.push([...document.querySelectorAll('video')].some((v) => !v.paused) ? 0 : 1), 1000);
    const watch = (v) => { if (seen.has(v)) return; seen.add(v); before.set(v, v.getVideoPlaybackQuality().droppedVideoFrames);
      const each = (now) => { if (performance.now() - start < MS) { frames.push(now - start); v.requestVideoFrameCallback(each); } }; v.requestVideoFrameCallback(each); };
    const find = () => document.querySelectorAll('video').forEach((v) => { if (!v.paused) watch(v); });
    const finder = setInterval(find, 250); find();
    await new Promise((r) => setTimeout(r, MS));
    clearInterval(finder);
    clearInterval(pausedTimer);
    return { paused, perSecond: Array.from({ length: MS / 1000 }, (_, s) => frames.filter((t) => t >= s * 1000 && t < s * 1000 + 1000).length),
      dropped: [...before].reduce((sum, [v, d]) => sum + v.getVideoPlaybackQuality().droppedVideoFrames - d, 0) };
  })()`);
  // The player's own drawing meanwhile: frames it drew each second, and whether it thought itself seen.
  const deskCounting = desk.webContents.executeJavaScript(`(async () => {
    const MS = ${total}, start = performance.now(), frames = [], seen = [];
    const seenTimer = setInterval(() => seen.push(document.visibilityState === 'visible' ? 1 : 0), 1000);
    const each = (now) => { if (now - start < MS) { frames.push(now - start); requestAnimationFrame(each); } };
    requestAnimationFrame(each);
    await new Promise((r) => setTimeout(r, MS));
    clearInterval(seenTimer);
    return { seen, perSecond: Array.from({ length: MS / 1000 }, (_, s) => frames.filter((t) => t >= s * 1000 && t < s * 1000 + 1000).length) };
  })()`, true).catch((e) => ({ error: String(e) }));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const switchCounts = {};
  for (const part of PARTS) {
    const end = Date.now() + PART_MS;
    const before = switches;
    await wait(end - Date.now());
    if (part.startsWith('hover')) switchCounts[part] = switches - before;
  }
  underglow.desk.setSolid = ownSetSolid;
  const counted = await counting;
  if (!counted || counted.error) { out({ error: `counting failed: ${counted?.error}` }); return; }
  const { perSecond, dropped, paused } = counted;
  const deskDrew = await deskCounting;
  const n = PART_MS / 1000;
  const slice = (a, i) => (a || []).slice(i * n, i * n + n).join(' ');
  const per = PARTS.map((part, i) => ({ part, switches: switchCounts[part], fps: slice(perSecond, i), paused: slice(paused, i),
    playerFramesDrawn: slice(deskDrew.perSecond, i), playerSeen: slice(deskDrew.seen, i) }));
  out({ parts: per, dropped, at: new Date().toISOString() });
}

/** While "metrics.on" is in the folder: once a second, the longest the main process was kept from running (its event
 *  loop's lag) and each process's CPU, appended to main-metrics.jsonl, to line up with a page's own timings. */
function recordMetrics(underglow, dir) {
  const { app } = require('electron');
  let last = Date.now();
  let worst = 0;
  setInterval(() => { const now = Date.now(); worst = Math.max(worst, now - last - 20); last = now; }, 20);
  setInterval(() => {
    const lag = worst;
    worst = 0;
    if (!fs.existsSync(path.join(dir, 'metrics.on'))) return;
    const cpu = {};
    const pages = new Map();
    for (const wc of require('electron').webContents.getAllWebContents()) {
      try { const name = new URL(wc.getURL()).pathname.replace(/^\//, '').replace(/\.html$/, ''); pages.set(wc.getOSProcessId(), pages.has(wc.getOSProcessId()) ? `${pages.get(wc.getOSProcessId())}+${name}` : name); } catch { /* gone */ }
    }
    for (const m of app.getAppMetrics()) {
      const key = m.type === 'Tab' ? (pages.get(m.pid) || `page:${m.pid}`) : m.type;
      cpu[key] = Math.round((cpu[key] || 0) + m.cpu.percentCPUUsage);
    }
    fs.appendFileSync(path.join(dir, 'main-metrics.jsonl'), `${JSON.stringify({ t: Date.now(), lag, cpu })}\n`);
  }, 1000);
}

function startDevHooks(underglow) {
  const dir = process.env.UNDERGLOW_DEV;
  if (!dir || !fs.existsSync(dir)) return;
  console.log('[dev] test hooks on');
  recordMetrics(underglow, dir);
  const windows = () => ({ desk: underglow.desk?.win, ...Object.fromEntries(underglow.widgets.map((w) => [w.part, w.win])),
    settings: underglow.settingsWin?.win, light: underglow.settingsWin?.pickers.light, lyrics: underglow.settingsWin?.pickers.lyrics,
    effects: underglow.effects?.win, videos: underglow.videos?.win, artist: underglow.artist?.win,
    lyricsearch: underglow.lyricSearch?.win, chooser: underglow.chooser?.win, fileplayer: underglow.files?.win, cornerlyrics: underglow.cornerLyrics?.win, notch: underglow.notch?.win, bar: underglow.bar?.win, dock: underglow.dock?.win, launchpad: underglow.launchpad?.win, tray: underglow.trayMenu?.win, switcher: underglow.switcher?.win,
    curtain: [...(underglow.clearDesk?.curtains.values() || [])][0]?.win });

  setInterval(async () => {
    const action = path.join(dir, 'main.do');
    if (fs.existsSync(action)) {
      const name = fs.readFileSync(action, 'utf8').trim();
      fs.unlinkSync(action);
      if (ACTIONS[name]) ACTIONS[name](underglow);
    }
    // The wallpaper's page is in its own process: only code, no pictures.
    const wallScript = path.join(dir, 'wall.eval.js');
    if (fs.existsSync(wallScript) && underglow.livewall) {
      const code = fs.readFileSync(wallScript, 'utf8');
      fs.unlinkSync(wallScript);
      const answer = await underglow.livewall.evalWall(code);
      fs.writeFileSync(path.join(dir, 'wall.eval.out'), JSON.stringify(answer, null, 1) ?? 'undefined');
    }
    for (const [name, win] of Object.entries(windows())) {
      if (!win || win.isDestroyed()) continue;
      const contents = win.webContents;
      // "no-shots" in the folder: no screenshots (a capture of a big window can make its video stutter, spoiling a measurement).
      if (win.isVisible() && !fs.existsSync(path.join(dir, 'no-shots'))) {
        try {
          const image = await contents.capturePage();
          fs.writeFileSync(path.join(dir, `${name}.png`), image.toPNG());
        } catch { /* not drawn yet */ }
      }
      const script = path.join(dir, `${name}.eval.js`);
      if (!fs.existsSync(script)) continue;
      const code = fs.readFileSync(script, 'utf8');
      fs.unlinkSync(script);
      let answer;
      try { answer = await contents.executeJavaScript(code, true); } catch (error) { answer = { error: String(error) }; }
      fs.writeFileSync(path.join(dir, `${name}.eval.out`), JSON.stringify(answer, null, 1) ?? 'undefined');
    }
  }, EVERY_MS);
}

module.exports = { startDevHooks };
