// The playing song's words, followed as they're sung: found once for each song, then told line by line and word by word.
// They keep the timing set by hand on the desktop player ("Lyrics Timing"), which its page keeps in the storage they
// share. Nothing runs between changes: each time, the next one is worked out and waited for.
import { sungAt } from './lines.js';

const api = window.ibaila;
const RETRIES = [3000, 8000, 20000];
const LONGEST_WAIT_MS = 5000;

const textOf = (line) => (line ? line.text || (line.adlibs || []).map((w) => w.text).join(' ') : '');

function span(text, className) {
  const s = document.createElement('span');
  s.textContent = text;
  if (className) s.className = className;
  return s;
}
function words(line) {
  const spans = (line.words || []).map((w) => span(w.text));
  if (line.adlibs?.length) spans.push(span(line.adlibs.map((w) => w.text).join(' '), 'adlib'));
  return spans.flatMap((s, i) => (i ? [document.createTextNode(' '), s] : [s]));
}

/** `line` is the element the words are written in; `onLine({ kind, found, next, isSynced })` follows each new line, and
 *  `onFound(bool)` whether the song has words. */
export function follow({ line: lineEl, onLine, onFound = () => {} }) {
  let now = { track: null, clock: null };
  let found = null;         // { songID, title, artist, lyrics: { isSynced, lines } }
  let findingFor = null;
  let tries = 0;
  let timer = null;
  let drawn = '';
  let shown = false;

  const tell = () => onFound(Boolean(found));

  async function find() {
    const id = now.track?.id;
    if (!id) { findingFor = null; found = null; tell(); return; }
    if (findingFor === id) return;
    findingFor = id;
    found = null;
    tell();
    const answer = await api.invoke('desk-lyrics').catch(() => null);
    if (findingFor !== id) return;
    if (!answer || answer.status === 'failed') {
      if (tries < RETRIES.length) setTimeout(() => { if (now.track?.id === id && findingFor === id) { findingFor = null; find(); } }, RETRIES[tries++]);
      return;
    }
    if (answer.songID !== id) { findingFor = null; find(); return; }   // the song changed on the way
    found = answer.lyrics?.lines?.length ? answer : null;
    tell();
    draw();
  }

  function delay() {
    try {
      const key = `${String(found.title || '').toLowerCase().trim()}|${String(found.artist || '').toLowerCase().trim()}`;
      return (Number(localStorage.getItem('lyricsTimingAll')) || 0) + (JSON.parse(localStorage.getItem('lyricsTiming') || '{}')[key] || 0);
    } catch { return 0; }
  }

  /** Where the song is, in its words' own seconds. */
  function place() {
    const { clock } = now;
    if (!clock) return 0;
    return clock.seconds + (clock.running ? Date.now() / 1000 - clock.at : 0) - delay();
  }

  function draw() {
    clearTimeout(timer);
    if (!found || !shown) return;
    const { lines, isSynced } = found.lyrics;
    const t = place();
    const at = sungAt(lines, t);
    const key = `${found.songID}|${at.index}|${at.kind}`;
    if (key !== drawn) {
      drawn = key;
      const isLine = at.kind === 'line';
      lineEl.classList.toggle('quiet', !isLine);
      if (isLine) lineEl.replaceChildren(...words(lines[at.index])); else lineEl.textContent = '♪';
      onLine({ kind: at.kind, found, next: textOf(lines[at.index + 1]), isSynced });
    }
    // Words with a guessed time aren't followed one by one: the whole line is lit.
    [...lineEl.querySelectorAll('span')].forEach((s, i, all) => s.classList.toggle('sung', !isSynced || i < at.sung || (s.className.includes('adlib') && at.sung >= all.length - 1)));
    if (now.clock?.running && at.changesAt < Infinity) timer = setTimeout(draw, Math.min(Math.max((at.changesAt - t) * 1000, 15), LONGEST_WAIT_MS));
  }

  window.addEventListener('storage', (event) => { if (event.key?.startsWith('lyricsTiming')) draw(); });
  return {
    heard(next) { if (next.track?.id !== now.track?.id) tries = 0; now = next; find(); draw(); },
    show(on) { shown = on; drawn = ''; draw(); },
    again() { findingFor = null; tries = 0; find(); },
    redraw() { drawn = ''; draw(); },
  };
}
