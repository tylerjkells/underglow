// The settings (SettingsPanel.swift). Every change reaches the app at once; the groups open one at a time so the
// panel never grows past the screen, and the one left open is open next time.
import { beatOf, hsbToRgb } from '../light/engine.js';
import { FACES } from '../desktop/wordblock.js';
import { lyricLookOf, lyricFontFor } from '../desktop/lyriclooks.js';
import { lookOf, PLACES } from '../light/looks.js';
import { PLAYERS } from '../desktop/players/registry.js';
import { t, lang, languages, list } from '../shared/i18n.js';

const api = window.ibaila;
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const escape = (text) => String(text ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

let style = null;
let hello = null;
/** Said only while another dock app keeps the bar and the dock waiting (main/shell.js isBlocked). */
const waiting = () => (hello?.otherDock ? ' <b>Another dock app is running, so this waits until you quit that one.</b>' : '');
let newsCatalog = null;   // the headlines' sources (main/newsfeeds.js): [{ id, name, group }]
let groupWanted = null;   // a group the app asked to open before the panel was built
let cityResults = [];     // the weather's cities found for what the user typed
let leagues = null;       // the scores' leagues (main/scores.js)
let leagueTeams = [];     // the league picked's teams

// ---- reading and writing a setting by its path ("desktop.size") ----

const valueOf = (path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), style);
function change(path, value) {
  const keys = path.split('.');
  const patch = keys.reduceRight((inner, key) => ({ [key]: inner }), value);
  // Kept here too, so what depends on it shows at once.
  let o = style;
  keys.slice(0, -1).forEach((k) => { o[k] = { ...(o[k] || {}) }; o = o[k]; });
  o[keys[keys.length - 1]] = value;
  api.setStyle(patch);
  refresh();
}

// ---- the parts ----

const icon = (paths) => `<svg viewBox="0 0 24 24">${paths}</svg>`;
const ICONS = {
  bar: icon('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9h18"/>'),
  dock: icon('<rect x="3" y="13" width="18" height="7" rx="2.5"/><path d="M7.5 16.5h.1M12 16.5h.1M16.5 16.5h.1"/>'),
  notch: icon('<path d="M3 5h18M7 5v3a3 3 0 0 0 3 3h4a3 3 0 0 0 3-3V5"/>'),
  light: icon('<circle cx="12" cy="12" r="3.5"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8"/>'),
  colors: icon('<path d="M12 3a9 9 0 1 0 0 18c1.2 0 1.8-.9 1.8-1.8 0-1.1-.9-1.5-.9-2.6 0-1 .8-1.8 1.8-1.8H17a4 4 0 0 0 4-4C21 6.5 17 3 12 3z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="15" cy="7.5" r="1"/>'),
  desktop: icon('<rect x="4" y="7" width="16" height="11" rx="2"/><path d="M7 4h10"/>'),
  wallpaper: icon('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 9.5 4.5 2.5-4.5 2.5z"/>'),
  lyrics: icon('<path d="M4 6h16v10H9l-4 3.5V16H4z"/><path d="M8 10h8M8 13h5"/>'),
  clock: icon('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
  // A folded newspaper.
  news: icon('<path d="M5 5h11v13a2 2 0 0 1-2 2H6.5A2.5 2.5 0 0 1 4 17.5V6a1 1 0 0 1 1-1z"/><path d="M16 9h3.5v9a2 2 0 0 1-2 2H14"/><path d="M7.5 9h5M7.5 12h5M7.5 15h3"/>'),
  // Four tiles, one larger.
  widgets: icon('<rect x="3.5" y="3.5" width="7.5" height="9" rx="1.8"/><rect x="13" y="3.5" width="7.5" height="5.5" rx="1.8"/><rect x="13" y="11" width="7.5" height="9.5" rx="1.8"/><rect x="3.5" y="14.5" width="7.5" height="6" rx="1.8"/>'),
  playlist: icon('<path d="M4 6h12M4 11h12M4 16h7"/><circle cx="17.5" cy="16.5" r="2.5"/><path d="M20 16.5V9"/>'),
  stickers: icon('<circle cx="12" cy="12" r="9"/><path d="M8.5 14.5c1 1.2 2.1 1.8 3.5 1.8s2.5-.6 3.5-1.8"/><path d="M9 9.5h.01M15 9.5h.01"/>'),
  displays: icon('<rect x="2.5" y="5" width="12" height="9" rx="1.5"/><rect x="9.5" y="9" width="12" height="9" rx="1.5"/>'),
  general: icon('<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>'),
  // The taskbar's corner, its icon in a ring.
  tray: icon('<path d="M3 18.5h18"/><circle cx="16" cy="12" r="3.6"/><circle cx="16" cy="12" r="1.2"/><path d="M5 15l2-2 2 2"/>'),
};
const CHEVRON = '<svg viewBox="0 0 12 12"><path d="M4.5 2.5 8 6l-3.5 3.5"/></svg>';
const MONITOR = '<svg viewBox="0 0 24 24"><rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="M9 20h6M12 16.5V20"/></svg>';
const CHECK = '<svg viewBox="0 0 24 24" class="mark"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';

const toggle = (key) => `<label class="switch"><input type="checkbox" data-key="${key}"><i></i></label>`;
const toggleRow = (title, key) => `<div class="line"><span class="grow">${title}</span>${toggle(key)}</div>`;
const slider = (title, key, min = 0, max = 1) => `<div class="slider"><span class="name">${title}</span><input type="range" min="${min}" max="${max}" step="0.01" data-key="${key}"></div>`;
const segments = (title, key, choices) => `<div class="picker"><span>${title}</span><div class="segments" data-key="${key}">${
  choices.map(([value, label]) => `<button data-value='${JSON.stringify(value)}'>${label}</button>`).join('')}</div></div>`;
/** A titled block with its own switch: its settings show only while it is on (or always, with `keeps`). */
const block = (title, key, inside, keeps = false) => `<div class="block${keeps ? ' keeps' : ''}" data-switch="${key}">
  <div class="top"><span class="label">${title}</span>${toggle(key)}</div><div class="inside">${inside}</div></div>`;
const lockRow = (key, which) => `<div class="line"><span>${t('Lock position')}</span>${toggle(key)}<span class="grow"></span>
  <button class="button" data-action="reset" data-which="${which}">${t('Reset Position')}</button></div>`;

// The light's places in the language chosen: looks.js is read by the main process too, which has no pages' words.
const PLACE_TITLES = { all: t('Everywhere'), bottom: t('Bottom'), top: t('Top'), corners: t('Corners') };

function groups() {
  return [
    ['light', t('Light'), block(t('Edge Light'), 'isOn', `
      <div class="line"><span class="grow">${t('Light')}</span>
        <button class="button" data-action="choose-light"><span id="light-name"></span> ${CHEVRON}</button></div>
      ${segments(t('Place'), 'place', PLACES.map((p) => [p.id, PLACE_TITLES[p.id] || p.title]))}
      ${toggleRow(t('Only on the desktop'), 'onlyOnDesktop')}
      ${segments(t('Animation'), 'motion', [['flow', t('Flow')], ['still', t('Still')], ['music', t('Music Sync')]])}
      <div class="music" data-show="music">
        <div class="line"><span class="label grow">${t('Music')}</span><div class="meter">${'<i></i>'.repeat(14)}</div></div>
        ${slider(t('Sensitivity'), 'sensitivity')}${slider(t('Reaction'), 'reaction')}${slider(t('Smoothness'), 'smoothness')}
      </div>
      <div data-still-dims>${slider(t('Tail Length'), 'tailLength')}</div>
      ${slider(t('Thickness'), 'thickness')}${slider(t('Glow'), 'glow')}
      <div data-still-dims>${slider(t('Particles'), 'particles')}</div>`)],
    ['colors', t('Colors'), `
      ${segments(t('Colors'), 'twoColors', [[false, t('1 Color')], [true, t('2 Colors')]])}
      ${toggleRow(t('Use artwork colors'), 'useArtworkColors')}
      <div class="wheels">${wheel(t('Primary'), 'primary')}${wheel(t('Secondary'), 'secondary')}</div>`],
    ['desktop', t('Desktop'), block(t('Desktop Player'), 'desktop.isOn', `
      <div class="line"><span class="grow">${t('Design')}</span>
        <button class="button" data-action="choose-player"><span id="player-name"></span> ${CHEVRON}</button></div>
      ${slider(t('Size'), 'desktop.size')}${slider(t('Tilt'), 'desktop.tilt')}${slider(t('Glass Brightness'), 'desktop.glassBrightness')}${slider(t('Frost'), 'desktop.frost')}
      ${segments(t('Albums each side'), 'desktop.sideCards', [[1, '1'], [2, '2'], [3, '3']])}
      ${lockRow('desktop.locked', 'desktop')}`)],
    ['wallpaper', t('Wallpaper'), `
      ${block(t('Live Wallpaper'), 'wallpaper.isOn', `
        <p class="note">${t("While a song plays, the desktop shows its music video, its album's moving cover or its artist's video from Apple Music. Songs without one keep your desktop video or wallpaper.")}</p>
        <div class="storage"><div class="grow"><div>${t('Saved videos')}</div><div class="note">${t('Up to 500 MB, oldest go first')}</div></div>
          <span class="size" id="clip-size"></span><button class="button" data-action="clear-clips">${t('Clear')}</button></div>`)}
      ${block(t('Desktop Video'), 'wallpaper.videoIsOn', `
        <p class="note">${t("A video of your own on the desktop, playing without sound. A song's video comes over it, and it comes back when the song pauses.")}</p>
        <div class="video"><div class="thumb" id="video-thumb">${icon('<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 6v12M17 6v12"/>')}</div>
          <span class="name" id="video-name"></span><button class="button" data-action="choose-video">${t('Choose…')}</button></div>`, true)}
      <div data-show="dim">${slider(t('Dim'), 'wallpaper.darkness')}</div>`],
    ['lyrics', t('Lyrics'), `<div class="line"><span class="grow">${t('Style')}</span>
        <button class="button" data-action="choose-lyrics"><span id="lyrics-look-name"></span> ${CHEVRON}</button></div>
      <span class="label" id="lyrics-font-label">${t('Font')}</span><div class="fonts">${FACES.map((f) =>
      `<button data-font="${f.key}" style='font: ${f.css.replace('{size}', '17')}'>${escape(f.name)}</button>`).join('')}</div>
      ${block('Lyrics over apps', 'cornerLyrics.isOn', `
        <p class="note">The line being sung, in a corner over your apps. Clicks go through it, and it fades from under the pointer, except on its buttons.</p>
        ${segments('Corner', 'cornerLyrics.corner', [['topLeft', 'Top left'], ['topRight', 'Top right'], ['bottomLeft', 'Bottom left'], ['bottomRight', 'Bottom right'], ['notch', 'Notch']])}
        ${segments('Show', 'cornerLyrics.when', [['covered', 'When apps cover the player'], ['always', 'Always']])}
        ${slider(t('Size'), 'cornerLyrics.size')}
        ${toggleRow('Song, artist and album', 'cornerLyrics.showSong')}${toggleRow('Previous, play and next buttons', 'cornerLyrics.controls')}
        ${toggleRow('Dark backdrop', 'cornerLyrics.backdrop')}${toggleRow(t('Artwork color'), 'cornerLyrics.useArtworkColor')}
        <p class="note">Ctrl+Alt+L moves it to the next corner. Ctrl+Alt+Shift+L turns it on or off.</p>`)}`],
    ['notch', 'Notch', block('Notch', 'notch.isOn', `
      <p class="note">At the top of the screen: the song, a timer or Claude at work. It opens into a player, a shelf for files, notes, sound and more.</p>
      ${segments('Shape', 'notch.shape', [['notch', 'Notch'], ['pill', 'Pill']])}
      ${segments('Opens', 'notch.openOn', [['hover', 'When pointed at'], ['click', 'On a click']])}
      ${slider(t('Size'), 'notch.size')}
      ${toggleRow('Hide in full-screen apps and games', 'notch.hideInFullScreen')}
      <span class="label">Next to the player</span>
      ${toggleRow('Weather', 'notch.weather')}${toggleRow('Next event', 'notch.calendar')}${toggleRow('Focus timer', 'notch.focus')}
      <span class="label">Tabs</span>
      ${toggleRow('Shelf for files', 'notch.shelf')}${toggleRow('Notes and to-dos', 'notch.notes')}${toggleRow('Sound: outputs and each app’s volume', 'notch.sound')}${toggleRow('Claude Code', 'notch.claude')}
      <span class="label">Shows for a moment</span>
      ${toggleRow('A new song', 'notch.tellSongs')}${toggleRow('Claude finished or needs you', 'notch.tellClaude')}
      ${segments('Claude in the notch', 'notch.chatModel', [['haiku', 'Quickest'], ['sonnet', 'Balanced'], ['opus', 'Smartest']])}
      <p class="note">What you ask in the notch goes to Claude through your own Claude Code, with its sign-in and limits. Claude Code is made by Anthropic; Underglow isn’t. Your sessions’ state is only read from the files Claude Code keeps on this PC.</p>`)],
    ['bar', 'Top bar', block('Top bar', 'bar.isOn', `
      <p class="note">Your PC’s menu, the app in front, and the clock, sound and network.${waiting()}</p>
      ${segments('Look', 'bar.look', [['clear', 'See-through'], ['black', 'Black']])}
      ${toggleRow('Match the color of an app that fills the screen', 'bar.match')}
      ${toggleRow('Weather', 'bar.weather')}${toggleRow('Tray icons', 'bar.tray')}${toggleRow('Bluetooth', 'bar.bluetooth')}${toggleRow('Network', 'bar.network')}${toggleRow('Sound (scroll on it for volume)', 'bar.sound')}${toggleRow('Search', 'bar.search')}${toggleRow('Seconds in the clock', 'bar.seconds')}`)],
    ['dock', 'Dock', block('Dock', 'dock.isOn', `
      <p class="note">Your apps at the bottom of the screen. Drag to reorder, drag up to remove, drop a file or folder to add it.${waiting()}</p>
      ${segments('Look', 'dock.look', [['clear', 'See-through'], ['black', 'Black']])}
      ${slider(t('Size'), 'dock.size')}
      ${slider('Grow under the pointer', 'dock.magnify')}
      ${segments('When not used', 'dock.behavior', [['stay', 'Stays'], ['smart', 'Makes way'], ['hide', 'Hides']])}
      <p class="note">It floats over your windows and takes no space from them. “Makes way” slides it off while a window is under it; touch the bottom of the screen to bring it back.</p>
      ${toggleRow('Window previews', 'dock.previews')}${toggleRow('Launchpad', 'dock.launchpad')}${toggleRow('Trash', 'dock.trash')}
      ${toggleRow('Hide Windows’ taskbar', 'dock.hideTaskbar')}
      <p class="note">The taskbar comes back when the dock is turned off or Underglow quits.</p>`)],
    ['clock', t('Clock'), block(t('Desktop Clock'), 'clock.isOn', `
      ${slider(t('Size'), 'clock.size')}${slider(t('Height'), 'clock.stretch')}${slider(t('Weight'), 'clock.weight')}${slider(t('Glass Color'), 'clock.tint')}
      ${toggleRow(t('Artwork color'), 'clock.useArtworkColor')}${toggleRow(t('Show date'), 'clock.showDate')}
      ${lockRow('clock.locked', 'clock')}`)],
    // Underglow's own (main/news.js): its words are Underglow's, so not looked up in iBaila's translations.
    ['news', 'Headlines', block('Desktop Headlines', 'news.isOn', `
      <span class="label">Sources</span>
      <div id="news-sources" class="sources"></div>
      <span class="label">Your own feeds</span>
      <p class="note">Paste a feed’s address, or just a site’s: Underglow finds its feed.</p>
      <div class="chips" id="news-feeds"></div>
      <div class="adder"><input class="field" id="news-feed" placeholder="stereogum.com, or a feed’s address" spellcheck="false">
        <button class="button" data-action="news-add-feed">Add</button></div>
      <p class="note" id="news-feed-note" hidden></p>
      <span class="label">Topics</span>
      <p class="note">Each topic brings headlines from across the web (a Google News search for it), and your sources’ headlines that mention it are marked and moved up.</p>
      <div class="chips" id="news-topics"></div>
      <div class="adder"><input class="field" id="news-topic" placeholder="Formula 1, Frank Ocean, AI…">
        <button class="button" data-action="news-add-topic">Add</button></div>
      ${toggleRow('Only headlines on my topics', 'news.onlyTopics')}
      <span class="label">Hide headlines with</span>
      <div class="chips" id="news-mute"></div>
      <div class="adder"><input class="field" id="news-mute-word" placeholder="A word or a name">
        <button class="button" data-action="news-add-mute">Add</button></div>
      <hr style="margin:2px 0">
      ${segments('Per page', 'news.rows', [[2, '2'], [3, '3'], [4, '4'], [5, '5'], [6, '6']])}
      ${segments('Pages', 'news.pages', [[1, '1'], [3, '3'], [5, '5'], [8, '8']])}
      ${segments('Turn every', 'news.seconds', [[6, '6s'], [10, '10s'], [20, '20s'], [45, '45s']])}
      ${slider(t('Size'), 'news.size')}
      ${toggleRow('Show the time', 'news.showClock')}${toggleRow(t('Show date'), 'news.showDate')}
      ${toggleRow(t('Artwork color'), 'news.useArtworkColor')}
      ${lockRow('news.locked', 'news')}`)],
    ['widgets', 'Widgets', widgetBlocks()],
    ['playlist', t('Playlist'), block(t('Desktop Playlist'), 'playlist.isOn', `
      ${segments('Shows', 'playlist.list', [[null, 'Continue Playing'], ['queue', 'Queue']])}
      <p class="note">Continue Playing: songs like the one playing. Queue: what Spotify plays next. The playlist’s header switches between them too.</p>
      ${segments(t('Side'), 'playlist.side', [['left', t('Left')], ['right', t('Right')]])}
      ${slider(t('Tilt'), 'playlist.tilt')}${slider(t('Size'), 'playlist.size')}
      ${segments(t('Songs shown'), 'playlist.rows', [[4, '4'], [6, '6'], [8, '8'], [10, '10'], [12, '12']])}
      ${lockRow('playlist.locked', 'playlist')}`)],
    ['stickers', t('Stickers'), `<p class="note">${t('Stick any picture on the player, the clock or the playlist: its background is cut away, as on a real sticker. Drag a sticker to move it, onto the clock or the list too; its corner dot turns and resizes it; right-click for more.')}</p>
      <div class="line"><button class="button" data-action="add-sticker">${t('Add Sticker…')}</button><span class="grow"></span>
        <button class="button" data-action="remove-stickers">${t('Remove All')}</button></div>`],
    ['tray', t('Tray Icon'), block(t('Artwork Icon'), 'tray.artworkIcon', `
      ${segments(t('Shape'), 'tray.shape', [['rounded', t('Rounded')], ['circle', t('Circle')]])}
      ${toggleRow(t('Light ring'), 'tray.ring')}
      <div data-show="ring">${slider(t('Ring Thickness'), 'tray.ringThickness')}${slider(t('Ring Glow'), 'tray.ringGlow')}
        ${toggleRow(t('Pulse with the beat'), 'tray.ringPulse')}
        <p class="note" data-show="pulse-note">${t('Beats are heard while the light is set to Music Sync.')}</p></div>`)],
    ['displays', t('Displays'), `<span class="label">${t('Main display')}</span><p class="note">${t('The player, the playlist and the clock open here.')}</p>
      <div id="main-display" style="display:flex;flex-direction:column;gap:8px"></div>
      <span class="label">${t('Light and live wallpaper')}</span><p class="note">${'Underglow lives on the displays you choose: the light and the live wallpaper go with it.'}</p>
      <div id="displays" style="display:flex;flex-direction:column;gap:8px"></div>`],
    ['general', t('General'), `
      <div class="line"><span class="grow">${t('Language')}</span>
        <select class="button language" id="language">${languages.map(([code, name]) =>
          `<option value="${code}"${code === lang ? ' selected' : ''}>${escape(name)}</option>`).join('')}</select></div>
      <p class="note" id="language-note" hidden>${'Underglow starts again in the language chosen.'}</p>
      <hr style="margin:2px 0">
      <span class="label">${t('Energy')}</span>
      ${toggleRow(t('Save energy on battery'), 'energy.saveOnBattery')}
      ${toggleRow(t('Hold still in Energy saver'), 'energy.stillInLowPower')}
      ${toggleRow(t('Rest when I’m away'), 'energy.restWhenAway')}
      ${toggleRow(t('Step aside in full-screen apps'), 'energy.hideInFullScreen')}
      ${toggleRow(t('Optimized mode'), 'energy.optimize')}
      <p class="note">${t('Uses less memory: the light is drawn at a lower resolution, fewer covers are kept and live wallpapers play smaller videos.')}</p>
      <hr style="margin:2px 0">
      ${block('Protect the screen (OLED)', 'screenCare.isOn', `
        <p class="note">Everything Underglow shows drifts slowly, a pixel at a time, and the edge light goes out five minutes after the music stops.</p>
        ${toggleRow('Dim what stands still until the mouse is near', 'screenCare.dim')}
        ${segments('Fade out when away', 'screenCare.away', [[5, '5 min'], [10, '10 min'], [20, '20 min'], [0, 'Never']])}
        <p class="note">Away: no key or mouse for that long. The player and playlist stay, dimmed, while music plays.</p>`)}
      <hr style="margin:2px 0">
      <div class="line"><span class="grow">${t('Start with Windows')}</span><label class="switch"><input type="checkbox" id="login"><i></i></label></div>
      ${toggleRow('Keyboard shortcuts', 'general.shortcuts')}
      <p class="note">Ctrl+Alt+P switches playlist. Ctrl+Alt+L moves the lyrics over apps.</p>
      ${hello?.licensed ? `<hr style="margin:2px 0">
      <div class="line"><span class="grow">${t('License')}<span class="note" style="display:block">${t('Active on this PC')}</span></span>
        <button class="button" data-action="license-move">${t('Deactivate…')}</button></div>` : ''}
      <hr style="margin:2px 0">
      <div class="line"><span class="grow"><span id="version"></span><span class="note" id="update-note" style="display:block" aria-live="polite"></span></span>
        <button class="button" data-action="check-updates" id="update-button">Check for Updates</button></div>
      ${toggleRow('Look for updates once a day', 'general.updates')}
      <div class="foot"><span></span><button class="button" data-action="quit">${'Quit Underglow'}</button></div>`],
  ];
}

function wheel(title, key) {
  return `<div class="wheel" data-wheel="${key}"><span class="label">${title}</span>
    <div class="disc"><canvas width="248" height="248"></canvas><div class="knob"></div></div>
    <div class="bright"><span>☼</span><input type="range" min="0.1" max="1" step="0.01" data-bright="${key}"><span style="font-size:13px">☀</span></div></div>`;
}

// ---- building the panel ----

function build() {
  const open = (() => { try { return localStorage.getItem('openGroup') ?? 'light'; } catch { return 'light'; } })();
  $('#groups').innerHTML = groups().map(([id, title, body]) => `<div class="group${id === open ? ' open' : ''}" data-group="${id}">
    <button class="head"><span class="icon">${ICONS[id]}</span><span class="title">${title}</span><span class="chevron">${CHEVRON}</span></button>
    <div class="body">${body}</div></div>`).join('');
  $$('.wheel canvas').forEach(drawDisc);
  drawDisplays();
  if (groupWanted) { openGroup(groupWanted); groupWanted = null; }
}

/** One group open, the rest closed; kept for next time. */
function openGroup(id) {
  // "widgets:weather": the Widgets group, at the weather's block.
  const [groupId, part] = String(id).split(':');
  const group = $(`.group[data-group="${groupId}"]`);
  if (!group) return;
  $$('.group').forEach((g) => g.classList.toggle('open', g === group));
  try { localStorage.setItem('openGroup', groupId); } catch { /* not kept */ }
  (part && $(`#block-${part}`) || group).scrollIntoView({ block: 'start' });
}

// ---- Underglow's own widgets (main/underglowwidget.js): their words are Underglow's, so not looked up in iBaila's translations ----

/** What every widget has: its size, the song's color, a dark card under it, its place. */
const widgetLook = (part, backdrop = true) => `${slider(t('Size'), `${part}.size`)}
  ${toggleRow(t('Artwork color'), `${part}.useArtworkColor`)}${backdrop ? toggleRow('Dark backdrop', `${part}.backdrop`) : ''}
  ${lockRow(`${part}.locked`, part)}`;

function widgetBlocks() {
  const one = (part, title, inside, backdrop) => `<div id="block-${part}">${block(title, `${part}.isOn`, `${inside}${widgetLook(part, backdrop)}`)}</div>`;
  return [
    one('weather', 'Weather', `
      <div class="line"><span class="grow" id="weather-city"></span></div>
      <div class="adder"><input class="field" id="weather-find" placeholder="Search for your city" spellcheck="false">
        <button class="button" data-action="weather-find">Find</button></div>
      <div class="chips" id="weather-results"></div>
      <p class="note">Only the city you pick is sent, to Open-Meteo for its forecast. Underglow never looks up where your PC is.</p>
      ${segments('Units', 'weather.units', [['auto', 'Auto'], ['f', '°F'], ['c', '°C']])}
      ${toggleRow('Next hours', 'weather.showHours')}${toggleRow('Next days', 'weather.showDays')}`),
    one('calendar', 'Calendar', `
      <span class="label">Calendars</span>
      <div class="chips" id="calendar-list"></div>
      <div class="adder"><input class="field" id="calendar-link" type="password" placeholder="Paste the calendar’s private iCal link" spellcheck="false" autocomplete="off">
        <button class="button" data-action="calendar-add">Add</button></div>
      <p class="note" id="calendar-note" hidden></p>
      <p class="note">Google Calendar: Settings → your calendar → Integrate calendar → “Secret address in iCal format”. Outlook: Settings → Calendar → Shared calendars → Publish a calendar → ICS. Anyone with the link can see that calendar, so keep it to yourself: Underglow keeps it only on this PC and sends it only to the calendar’s own server.</p>
      ${segments('Days ahead', 'calendar.days', [[1, 'Today'], [3, '3'], [7, '7'], [14, '14']])}
      ${segments('Events shown', 'calendar.count', [[3, '3'], [4, '4'], [6, '6'], [8, '8']])}`),
    one('scores', 'Scores', `
      <span class="label">Your teams</span>
      <div class="chips" id="scores-teams"></div>
      <div class="adder"><select class="field" id="scores-league"><option value="">League…</option></select>
        <select class="field" id="scores-team" disabled><option value="">Team…</option></select>
        <button class="button" data-action="scores-add">Add</button></div>
      <p class="note" id="scores-note" hidden></p>
      <p class="note">Scores, records and logos come from ESPN’s public scoreboards. Up to 8 teams; while one plays, its score is read every 30 seconds.</p>`),
    one('listening', 'Your Listening', `
      <p class="note">How long you listen, your top artists this week and your last songs: counted by Underglow while this widget is on, and kept only on this PC, for 90 days.</p>
      <div class="line"><span class="grow note" id="listening-note"></span><button class="button" data-action="listening-clear">Clear History</button></div>`),
    one('visualizer', 'Visualizer', `
      ${segments('Look', 'visualizer.look', [['ribbon', 'Ribbon'], ['bars', 'Bars'], ['line', 'Line']])}
      ${toggleRow('Show the song', 'visualizer.showSong')}
      <p class="note">It moves with the music’s loudness and beat, only while something plays.</p>`, false),
    one('system', 'System', `
      ${toggleRow('Processor', 'system.cpu')}${toggleRow('Memory', 'system.memory')}${toggleRow('Graphics', 'system.gpu')}
      ${toggleRow('Network', 'system.network')}${toggleRow('Disks', 'system.disk')}`),
    one('focus', 'Focus Timer', `
      ${segments('Focus', 'focus.focus', [[15, '15m'], [25, '25m'], [45, '45m'], [50, '50m']])}
      ${segments('Short break', 'focus.short', [[3, '3m'], [5, '5m'], [10, '10m']])}
      ${segments('Long break', 'focus.long', [[10, '10m'], [15, '15m'], [20, '20m'], [30, '30m']])}
      ${segments('Rounds', 'focus.rounds', [[2, '2'], [3, '3'], [4, '4'], [6, '6']])}
      ${toggleRow('Pause music on breaks', 'focus.pauseMusic')}${toggleRow('Chime when time’s up', 'focus.chime')}
      ${toggleRow('Start the next one by itself', 'focus.auto')}`),
  ].join('');
}

const chipsOf = (key, list) => list.map((entry, i) => `<span class="chip">${escape(entry.name || entry.abbr || 'Calendar')}<button class="x" data-remove="${key}" data-index="${i}" title="Remove" aria-label="Remove">×</button></span>`).join('');

function drawWidgets() {
  if (!style || !$('#block-weather')) return;
  const city = style.weather?.city;
  $('#weather-city').textContent = city ? `Showing ${city.name}` : 'No city yet';
  $('#weather-results').innerHTML = cityResults.map((c, i) => `<button class="chip pick" data-city="${i}">${escape([c.name, c.region, c.country].filter(Boolean).join(', '))}</button>`).join('');
  $('#calendar-list').innerHTML = chipsOf('calendar.calendars', style.calendar?.calendars || []);
  $('#scores-teams').innerHTML = chipsOf('scores.teams', (style.scores?.teams || []).map((team) => ({ name: `${team.name}` })));
  const league = $('#scores-league');
  if (leagues && league.options.length === 1) league.insertAdjacentHTML('beforeend', leagues.map((l) => `<option value="${escape(l.id)}">${escape(l.name)}</option>`).join(''));
}

async function findCity() {
  const input = $('#weather-find');
  if (!input.value.trim()) return;
  const answer = await api.invoke('weather-ask', 'find', input.value).catch(() => null);
  cityResults = answer?.found || [];
  drawWidgets();
  if (!cityResults.length) $('#weather-results').innerHTML = `<span class="note">${escape(answer?.error || 'No city by that name')}</span>`;
}

async function addCalendar() {
  const input = $('#calendar-link');
  const note = $('#calendar-note');
  const button = $('[data-action="calendar-add"]');
  if (!input.value.trim()) return;
  button.disabled = true;
  note.hidden = false;
  note.textContent = 'Reading the calendar…';
  const found = await api.invoke('calendar-ask', 'try', input.value).catch(() => null);
  button.disabled = false;
  if (!found || found.error) { note.textContent = found?.error || 'Couldn’t read it'; return; }
  const calendars = style.calendar?.calendars || [];
  if (!calendars.some((c) => c.url === found.url)) change('calendar.calendars', [...calendars, { url: found.url, name: found.name.slice(0, 60) }]);
  input.value = '';
  note.textContent = `Added ${found.name}: ${found.count} events`;
  setTimeout(() => { if (note.textContent.startsWith('Added')) note.hidden = true; }, 4000);
}

async function pickLeague() {
  const team = $('#scores-team');
  team.disabled = true;
  team.innerHTML = '<option value="">Team…</option>';
  const id = $('#scores-league').value;
  if (!id) return;
  const answer = await api.invoke('scores-ask', 'teams', id).catch(() => null);
  leagueTeams = answer?.teams || [];
  team.insertAdjacentHTML('beforeend', leagueTeams.map((t, i) => `<option value="${i}">${escape(t.name)}</option>`).join(''));
  team.disabled = !leagueTeams.length;
  const note = $('#scores-note');
  note.hidden = !answer?.error;
  note.textContent = answer?.error || '';
}

function addTeam() {
  const picked = leagueTeams[Number($('#scores-team').value)];
  if (!picked || $('#scores-team').value === '') return;
  const teams = style.scores?.teams || [];
  const note = $('#scores-note');
  if (teams.length >= 8) { note.hidden = false; note.textContent = 'Up to 8 teams: remove one first'; return; }
  if (!teams.some((t) => t.league === picked.league && t.id === picked.id)) change('scores.teams', [...teams, picked]);
}

// ---- the headlines' lists ----

const NEWS_LISTS = { 'news.feeds': '#news-feeds', 'news.topics': '#news-topics', 'news.mute': '#news-mute' };

/** The sources as chips by group, lit when picked; the feeds, topics and muted words as chips with a ×. */
function drawNews() {
  const news = style?.news;
  if (!news) return;
  const sources = $('#news-sources');
  if (sources && newsCatalog && !sources.children.length) {
    const groups = [...new Set(newsCatalog.map((s) => s.group))];
    sources.innerHTML = groups.map((g) => `<div class="source-group"><span class="note">${escape(g)}</span><div class="chips">${
      newsCatalog.filter((s) => s.group === g).map((s) => `<button class="chip pick" data-source="${escape(s.id)}">${escape(s.name)}</button>`).join('')}</div></div>`).join('');
  }
  const picked = new Set(news.sources || []);
  $$('[data-source]').forEach((b) => b.classList.toggle('on', picked.has(b.dataset.source)));
  for (const [key, selector] of Object.entries(NEWS_LISTS)) {
    const host = $(selector);
    if (!host) continue;
    const list = valueOf(key) || [];
    host.innerHTML = list.map((entry, i) => `<span class="chip">${escape(typeof entry === 'string' ? entry : entry.name || entry.url)}<button class="x" data-remove="${key}" data-index="${i}" title="Remove" aria-label="Remove">×</button></span>`).join('');
  }
}

/** A topic or word added once, whatever its case. */
function addWord(key, input) {
  const word = input.value.trim().replace(/\s+/g, ' ');
  if (!word) return;
  const list = valueOf(key) || [];
  if (!list.some((w) => w.toLowerCase() === word.toLowerCase())) change(key, [...list, word.slice(0, 60)]);
  input.value = '';
}

async function addFeed() {
  const input = $('#news-feed');
  const note = $('#news-feed-note');
  const button = $('[data-action="news-add-feed"]');
  if (!input.value.trim()) return;
  button.disabled = true;
  note.hidden = false;
  note.textContent = 'Looking for its feed…';
  const found = await api.invoke('news-try-feed', input.value).catch(() => ({ error: 'Couldn’t read it' }));
  button.disabled = false;
  if (!found || found.error) { note.textContent = found?.error || 'Couldn’t read it'; return; }
  const feeds = style.news?.feeds || [];
  if (!feeds.some((f) => f.url === found.url)) change('news.feeds', [...feeds, { url: found.url, name: found.name.slice(0, 60) }]);
  input.value = '';
  note.textContent = `Added ${found.name}: ${found.count} headlines`;
  setTimeout(() => { if (note.textContent.startsWith('Added')) note.hidden = true; }, 4000);
}

/** The hue and saturation disc: hue clockwise from three o'clock, saturation climbing quickly away from the white middle. */
function drawDisc(canvas) {
  const g = canvas.getContext('2d');
  const side = canvas.width, r = side / 2;
  const image = g.createImageData(side, side);
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const dx = x - r, dy = y - r, d = Math.hypot(dx, dy) / r;
    const i = (y * side + x) * 4;
    if (d > 1) { image.data[i + 3] = 0; continue; }
    let hue = Math.atan2(dy, dx) / (2 * Math.PI); if (hue < 0) hue += 1;
    const [cr, cg, cb] = hsbToRgb({ hue, saturation: Math.pow(d, 0.55), brightness: 1 });
    image.data[i] = cr * 255; image.data[i + 1] = cg * 255; image.data[i + 2] = cb * 255;
    image.data[i + 3] = d > 0.985 ? (1 - d) / 0.015 * 255 : 255;
  }
  g.putImageData(image, 0, 0);
}

function drawDisplays() {
  const host = $('#displays');
  if (!host || !hello) return;
  const hidden = new Set(style?.hiddenDisplays || []);
  host.innerHTML = hello.displays.map((d) => `<button class="display${hidden.has(d.label) ? '' : ' on'}" data-display="${escape(d.label)}">
    ${MONITOR}<span class="grow" style="text-align:left">${escape(d.label)}</span>${CHECK}</button>`).join('');
  const main = $('#main-display');
  if (!main) return;
  const chosen = hello.displays.find((d) => d.id === style?.mainDisplay?.id) || hello.displays.find((d) => d.label === style?.mainDisplay?.label);
  main.innerHTML = [{ id: '', label: t('Same as Windows'), size: '' }, ...hello.displays].map((d) => `<button class="display${(chosen ? chosen.id === d.id : d.id === '') ? ' on' : ''}" data-main="${d.id}" data-label="${escape(d.label)}">
    ${MONITOR}<span class="grow" style="text-align:left">${escape(d.label)}${d.size ? ` · ${escape(d.size)}` : ''}</span>${CHECK}</button>`).join('');
}

/** Every control shows the setting it stands for. */
function refresh() {
  if (!style) return;
  for (const input of $$('input[data-key]')) {
    const value = valueOf(input.dataset.key);
    if (input.type === 'checkbox') input.checked = Boolean(value);
    else if (document.activeElement !== input || !input.matches(':active')) input.value = String(value ?? 0);
    if (input.type === 'range') input.style.setProperty('--fill', `${((input.value - input.min) / (input.max - input.min)) * 100}%`);
  }
  for (const group of $$('.segments')) {
    const value = valueOf(group.dataset.key);
    for (const b of $$('button', group)) b.classList.toggle('on', JSON.stringify(value) === b.dataset.value);
  }
  for (const b of $$('.block')) b.classList.toggle('off', !valueOf(b.dataset.switch));
  const playerName = $('#player-name');
  if (playerName) playerName.textContent = (PLAYERS.find((p) => p.id === style.desktop?.player) || PLAYERS[0]).name;
  const lightName = $('#light-name');
  if (lightName) lightName.textContent = lookOf(style.look).title;
  $$('[data-show="music"]').forEach((el) => el.classList.toggle('hidden', style.motion !== 'music'));
  $$('[data-still-dims]').forEach((el) => { el.style.opacity = style.motion === 'still' ? 0.4 : 1; el.style.pointerEvents = style.motion === 'still' ? 'none' : ''; });
  $$('[data-show="ring"]').forEach((el) => el.classList.toggle('hidden', style.tray?.ring === false));
  $$('[data-show="pulse-note"]').forEach((el) => el.classList.toggle('hidden', !(style.tray?.ringPulse !== false && style.motion !== 'music')));
  $$('[data-show="dim"]').forEach((el) => el.classList.toggle('hidden', !(style.wallpaper?.isOn || style.wallpaper?.videoIsOn)));
  $('#hidden-player').classList.toggle('hidden', !(style.isEnabled && style.desktop && !style.desktop.isOn));
  for (const w of $$('.wheel')) {
    const color = valueOf(w.dataset.wheel);
    const knob = $('.knob', w);
    const angle = color.hue * 2 * Math.PI, distance = Math.pow(color.saturation, 1 / 0.55) * 62;
    knob.style.left = `${62 + Math.cos(angle) * distance}px`; knob.style.top = `${62 + Math.sin(angle) * distance}px`;
    knob.style.background = `rgb(${hsbToRgb(color).map((v) => Math.round(v * 255)).join(',')})`;
    $('canvas', w).style.filter = `brightness(${color.brightness})`;
    const bright = $('[data-bright]', w);
    if (!bright.matches(':active')) bright.value = color.brightness;
    bright.style.setProperty('--fill', `${((bright.value - 0.1) / 0.9) * 100}%`);
    if (w.dataset.wheel === 'secondary') w.classList.toggle('dimmed', !style.twoColors);
  }
  // Each style keeps its own face.
  const look = lyricLookOf(style.desktop?.lyricsLook);
  const face = lyricFontFor(style.desktop, look.id);
  if ($('#lyrics-look-name')) $('#lyrics-look-name').textContent = look.title;
  if ($('#lyrics-font-label')) {
    $('#lyrics-font-label').textContent = t('Font for {look}', { look: look.title });
    // Reel Studio's looks are set in their own faces.
    $('#lyrics-font-label').style.display = look.film ? 'none' : '';
    if ($('#lyrics-font-label').nextElementSibling) $('#lyrics-font-label').nextElementSibling.style.display = look.film ? 'none' : '';
  }
  $$('[data-font]').forEach((b) => b.classList.toggle('on', b.dataset.font === face));
  drawNews();
  drawWidgets();
  const video = style.wallpaper?.video;
  const name = $('#video-name');
  if (name) {
    name.textContent = video ? video.split('/').pop() : t('No video yet');
    name.classList.toggle('none', !video);
    const thumb = $('#video-thumb');
    if (video && thumb.dataset.video !== video) {
      thumb.dataset.video = video;
      thumb.innerHTML = `<video muted preload="metadata" src="ibaila://app/desktop-video/${video.split('/').map(encodeURIComponent).join('/')}#t=1"></video>`;
    }
  }
  drawDisplays();
}

// ---- what the controls do ----

document.addEventListener('input', (event) => {
  const input = event.target;
  if (input.dataset.key && input.type === 'range') change(input.dataset.key, Number(input.value));
  if (input.dataset.bright) change(input.dataset.bright, { ...valueOf(input.dataset.bright), brightness: Number(input.value) });
});
document.addEventListener('change', (event) => {
  const input = event.target;
  if (input.dataset.key && input.type === 'checkbox') {
    change(input.dataset.key, input.checked);
    // Switched on with no video yet: choosing one is the next thing to do.
    if (input.dataset.key === 'wallpaper.videoIsOn' && input.checked && !style.wallpaper.video) api.send('open-videos');
  }
  if (input.id === 'login') api.invoke('login-item', input.checked);
  if (input.id === 'scores-league') pickLeague();
});
document.addEventListener('click', async (event) => {
  const head = event.target.closest('.group > .head');
  if (head) {
    const group = head.parentElement;
    const opening = !group.classList.contains('open');
    $$('.group').forEach((g) => g.classList.remove('open'));
    if (opening) group.classList.add('open');
    try { localStorage.setItem('openGroup', opening ? group.dataset.group : ''); } catch { /* not kept */ }
    return;
  }
  const segment = event.target.closest('.segments button');
  if (segment) { change(segment.parentElement.dataset.key, JSON.parse(segment.dataset.value)); return; }
  const font = event.target.closest('[data-font]');
  if (font) {
    const look = lyricLookOf(style.desktop?.lyricsLook).id;
    change('desktop.lyricsFonts', { ...(style.desktop?.lyricsFonts || {}), [look]: font.dataset.font });
    return;
  }
  const mainPick = event.target.closest('[data-main]');
  if (mainPick) {
    change('mainDisplay', mainPick.dataset.main ? { id: Number(mainPick.dataset.main), label: mainPick.dataset.label } : null);
    drawDisplays();
    return;
  }
  const display = event.target.closest('[data-display]');
  if (display) {
    const hidden = new Set(style.hiddenDisplays || []);
    const name = display.dataset.display;
    if (hidden.has(name)) hidden.delete(name); else hidden.add(name);
    change('hiddenDisplays', [...hidden]);
    return;
  }
  const source = event.target.closest('[data-source]');
  if (source) {
    const picked = new Set(style.news?.sources || []);
    if (picked.has(source.dataset.source)) picked.delete(source.dataset.source); else picked.add(source.dataset.source);
    change('news.sources', [...picked]);
    return;
  }
  const city = event.target.closest('[data-city]');
  if (city) {
    const c = cityResults[Number(city.dataset.city)];
    if (c) change('weather.city', { name: c.name, region: c.region, country: c.country, lat: c.lat, lon: c.lon });
    cityResults = [];
    $('#weather-find').value = '';
    drawWidgets();
    return;
  }
  const remove = event.target.closest('[data-remove]');
  if (remove) {
    const index = Number(remove.dataset.index);
    change(remove.dataset.remove, (valueOf(remove.dataset.remove) || []).filter((_, i) => i !== index));
    return;
  }
  const action = event.target.closest('[data-action]')?.dataset.action;
  if (action === 'news-add-feed') addFeed();
  if (action === 'news-add-topic') addWord('news.topics', $('#news-topic'));
  if (action === 'news-add-mute') addWord('news.mute', $('#news-mute-word'));
  if (action === 'weather-find') findCity();
  if (action === 'calendar-add') addCalendar();
  if (action === 'scores-add') addTeam();
  if (action === 'listening-clear') {
    await api.invoke('listening-ask', 'clear');
    $('#listening-note').textContent = 'Cleared';
    setTimeout(() => { $('#listening-note').textContent = ''; }, 3000);
  }
  if (action === 'show-player') change('desktop.isOn', true);
  if (action === 'choose-light') api.send('open-light-picker');
  if (action === 'choose-lyrics') api.send('open-lyric-picker');
  if (action === 'choose-player') api.send('open-player-picker');
  if (action === 'reset') api.send('reset-position', event.target.closest('[data-action]').dataset.which);
  if (action === 'choose-video') api.send('open-videos');
  if (action === 'add-sticker') api.send('stickers-add');
  if (action === 'remove-stickers') api.send('stickers-remove-all');
  if (action === 'clear-clips') { const { bytes } = await api.invoke('wall-clear'); showStorage(bytes); }
  if (action === 'quit') api.send('quit');
  if (action === 'close') api.send('settings-close');
  if (action === 'license-move') api.send('license-move');
  if (action === 'check-updates') api.send('check-updates');
  if (action === 'update-get') api.send('update-get');
  if (action === 'install-extension') {
    const { page } = await api.invoke('install-extension');
    const steps = $('#extension-steps');
    steps.textContent = t("Two steps in your browser: paste {page} in the address bar (it's copied) and turn on Developer mode, then drag the “Browser Extension” folder that just opened onto that page.", { page });
    steps.hidden = false;
  }
});

// Another language: iBaila starts again in it.
document.addEventListener('change', (event) => {
  if (event.target.id !== 'language') return;
  $('#language-note').hidden = false;
  setTimeout(() => api.send('set-language', event.target.value), 600);
});

// Dragging on a color wheel picks the color under the pointer.
document.addEventListener('pointerdown', (event) => {
  const disc = event.target.closest('.wheel .disc');
  if (!disc) return;
  const key = disc.parentElement.dataset.wheel;
  const pick = (e) => {
    const box = disc.getBoundingClientRect();
    const dx = e.clientX - box.left - box.width / 2, dy = e.clientY - box.top - box.height / 2;
    let hue = Math.atan2(dy, dx) / (2 * Math.PI); if (hue < 0) hue += 1;
    const saturation = Math.pow(Math.min(Math.hypot(dx, dy) / (box.width / 2), 1), 0.55);
    change(key, { hue, saturation, brightness: valueOf(key).brightness });
  };
  disc.setPointerCapture(event.pointerId);
  pick(event);
  const move = (e) => pick(e);
  disc.addEventListener('pointermove', move);
  disc.addEventListener('pointerup', () => disc.removeEventListener('pointermove', move), { once: true });
});

function showStorage(bytes) {
  const size = $('#clip-size');
  if (!size) return;
  size.textContent = bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`;
  const clear = $('[data-action="clear-clips"]');
  if (clear) clear.disabled = bytes === 0;
}

// The meter jumps with every beat the light hears, after the user's sensitivity, in the light's own colors.
const lit = { value: 0 };
api.onMeter?.((meter) => {
  if (!style || style.motion !== 'music') return;
  lit.value = beatOf(style, meter.punch || 0) * 14;
});
(function drawMeter() {
  requestAnimationFrame(drawMeter);
  const bars = $$('.meter i');
  if (!bars.length || !style) return;
  const from = hsbToRgb(style.primary), to = style.twoColors ? hsbToRgb(style.secondary) : from;
  bars.forEach((bar, i) => {
    const t = i / (bars.length - 1);
    const rgb = from.map((v, k) => Math.round((v + (to[k] - v) * t) * 255));
    bar.style.background = i < lit.value ? `rgb(${rgb.join(',')})` : '';
  });
  lit.value *= 0.9;
})();

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') api.send('settings-close');
  if (event.key !== 'Enter') return;
  if (event.target.id === 'news-feed') addFeed();
  if (event.target.id === 'news-topic') addWord('news.topics', event.target);
  if (event.target.id === 'news-mute-word') addWord('news.mute', event.target);
  if (event.target.id === 'weather-find') findCity();
  if (event.target.id === 'calendar-link') addCalendar();
});
api.listen('settings-group', (id) => { if ($('#groups').children.length) openGroup(id); else groupWanted = id; });

/** Which browsers have the extension now: "On in Chrome", or what it does for someone who hasn't added it. */
function showExtension(browsers) {
  const note = $('#extension-note');
  if (!note) return;
  const names = { chrome: 'Chrome', edge: 'Edge', opera: 'Opera', brave: 'Brave', vivaldi: 'Vivaldi' };
  note.textContent = browsers.length ? t('On in {browsers}', { browsers: list(browsers.map((b) => names[b] || b)) })
    : t('Plays YouTube Music, SoundCloud, Spotify, Amazon Music and Apple Music in your open tab');
  // Added: nothing more to do.
  const install = $('#extension-install');
  if (install) install.hidden = browsers.length > 0;
  if (browsers.length && $('#extension-steps')) $('#extension-steps').hidden = true;
}
api.listen('extension-browsers', showExtension);
api.listen('settings-leaving', () => $('#panel').classList.add('leaving'));
api.listen('settings-arriving', () => { const p = $('#panel'); p.classList.remove('leaving'); p.style.animation = 'none'; void p.offsetWidth; p.style.animation = ''; });
api.onStyle((next) => { style = next; refresh(); });

api.invoke('settings-hello').then((first) => {
  hello = first;
  style = first.style;
  if (first.accent) {
    document.documentElement.style.setProperty('--accent', first.accent);
    // Dark ink on a light accent, white on a dark one.
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(first.accent.slice(i, i + 2), 16));
    document.documentElement.style.setProperty('--accent-ink', 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#0b0b0c' : '#ffffff');
  }
  build();
  refresh();
  api.invoke('news-catalog').then((catalog) => { newsCatalog = catalog || []; drawNews(); });
  api.invoke('scores-ask', 'leagues').then((answer) => { leagues = answer?.leagues || null; drawWidgets(); });
  $('#login').checked = first.openAtLogin;
  showExtension(first.extension || []);
  $('#version').textContent = t('Version {version}', { version: first.version });
  showStorage(first.clipBytes);
  showUpdate(first.update);
});
api.listen('update-state', showUpdate);

/** The version's row under General: what is known of a newer one, and the button that goes with it. */
function showUpdate({ kind, version, percent }) {
  const note = {
    checking: 'Looking…', newest: 'You have the newest version.', unreachable: 'Couldn’t reach the updates page. Try again later.',
    ready: `Underglow ${version} is ready.`, getting: `Getting ${version}: ${percent}%`, failed: 'The download didn’t finish. Nothing was changed.', installing: 'Installing. Underglow opens again by itself.',
  }[kind] || '';
  const button = $('#update-button');
  if (!button) return;
  $('#update-note').textContent = note;
  button.textContent = { ready: 'Update', failed: 'Try Again' }[kind] || 'Check for Updates';
  button.dataset.action = ['ready', 'failed'].includes(kind) ? 'update-get' : 'check-updates';
  button.disabled = ['checking', 'getting', 'installing'].includes(kind);
}
