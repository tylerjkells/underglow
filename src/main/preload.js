// The bridge Underglow's pages use. They call it window.ibaila, as the pages taken from iBaila do: news from the app
// (listen and the on* helpers), messages to it (send) and questions answered by it (invoke). Every page is Underglow's own,
// loaded from its own files: nothing from the web runs with this bridge.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const on = (channel) => (callback) => {
  const handler = (_event, value) => callback(value);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

/** The audio meter, straight from the audio window's BroadcastChannel (light/audio.js METER_CHANNEL): never through
 *  the main process. */
const onMeter = (callback) => {
  const channel = new BroadcastChannel('ibaila-meter');
  channel.onmessage = (event) => callback(event.data);
  const off = on('meter')(callback);   // in the panels' own process: passed on by the app
  return () => { channel.close(); off(); };
};

/** The words in the chosen language, asked once as the page loads (shared/i18n.js reads them). */
let i18n = { lang: 'en', strings: {}, languages: [['en', 'English']] };
try { i18n = ipcRenderer.sendSync('i18n-strings') || i18n; } catch { /* English */ }

/** The page's own words in its .html, put in the language before its scripts run. */
function translateStatic() {
  const { strings } = i18n;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue.trim();
    if (text && strings[text]) node.nodeValue = node.nodeValue.replace(text, strings[text]);
  }
  for (const attribute of ['title', 'aria-label', 'placeholder']) {
    for (const element of document.querySelectorAll(`[${attribute}]`)) {
      const text = element.getAttribute(attribute).trim();
      if (strings[text]) element.setAttribute(attribute, strings[text]);
    }
  }
  if (strings[document.title]) document.title = strings[document.title];
}
/** Dimmed or faded out to spare the screen (main/screencare.js): slowly down, quickly up. */
ipcRenderer.on('brightness', (_event, value) => {
  if ('ownBrightness' in document.documentElement.dataset) return;   // dims itself (notch/, bar/, dock/)
  const { style } = document.documentElement;
  const isUp = value >= Number(style.opacity || 1);
  style.transition = `opacity ${isUp ? 0.35 : 4}s ease`;
  style.opacity = value === 1 ? '' : String(value);
});

if (i18n.lang !== 'en') document.addEventListener('DOMContentLoaded', translateStatic, { once: true });

contextBridge.exposeInMainWorld('ibaila', {
  i18n,
  listen: (channel, callback) => on(channel)(callback),
  send: (channel, ...args) => ipcRenderer.send(channel, ...args),
  invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args),
  /** A dropped file's path on disk (File objects no longer carry it). */
  pathOf: (file) => webUtils.getPathForFile(file),
  onStyle: on('style'),
  onPlaying: on('playing'),
  onAlbum: on('album'),
  onTicker: on('ticker'),
  onArtwork: on('artwork'),
  onNow: on('now'),
  onShelf: on('shelf'),
  onHistory: on('history'),
  onDeskStyle: on('desk-style'),
  onMeter,
  onPanel: on('panel-model'),
  onClockStyle: on('clock-style'),
  setStyle: (patch) => ipcRenderer.send('set-style', patch),
  getStyle: () => ipcRenderer.invoke('get-style'),
});
