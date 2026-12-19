// Turntable: Underglow's own player design. The song's record turns on a deck of smoked glass, its cover the label; the
// tonearm rides in from the edge as the song goes on, and beside it the song's name, its artist and how far it's got.
// With the lyrics shown, the deck makes room and they're set in beside the record.
import { loadStyle, keys, follow, songPlace, clockText, seekOn, paintTint, dockInto } from './underglow-kit.js';

const ARM_REST = -24;    // degrees: off the record
const ARM_START = 2;     // over the first groove
const ARM_END = 21;      // over the last

export default class Turntable {
  constructor(ctx, { stage, bar }) {
    this.ctx = ctx;
    this.view = null;
    this.ready = Promise.all([loadStyle('./underglow-kit.css'), loadStyle('./turntable.css')]);
    this.root = document.createElement('div');
    this.root.className = 'tt-room';
    this.root.dataset.clear = '';
    this.root.innerHTML = `
      <div class="tt-deck">
        <div class="tt-platter">
          <div class="tt-record"><div class="tt-grooves"></div><div class="tt-label"><div class="tt-art"></div></div></div>
          <div class="tt-sheen"></div><div class="tt-spindle"></div>
        </div>
        <div class="tt-arm">
          <svg viewBox="0 0 120 260" aria-hidden="true">
            <circle cx="88" cy="30" r="21" class="tt-arm-base"/>
            <circle cx="88" cy="30" r="11" class="tt-arm-cap"/>
            <rect x="100" y="8" width="14" height="22" rx="4" class="tt-arm-weight"/>
            <path d="M88 30 L82 176 Q80 204 62 222" class="tt-arm-tube"/>
            <path d="M54 214 L74 226 L64 246 L44 234 Z" class="tt-arm-head"/>
          </svg>
        </div>
        <div class="tt-info">
          <div class="tt-eyebrow">Now spinning</div>
          <div class="tt-title"></div>
          <div class="tt-artist"></div>
          <div class="tt-album"></div>
          <div class="tt-progress" data-press>
            <div class="tt-rail"><div class="tt-fill"></div></div>
            <div class="tt-times"><span class="tt-at">0:00</span><span class="tt-left"></span></div>
          </div>
        </div>
        <div class="tt-words"></div>
      </div>`;
    stage.appendChild(this.root);
    this.bar = bar;
    this.keys = keys(ctx, { variant: 'tt' });
    bar.appendChild(this.keys.el);
    const $ = (s) => this.root.querySelector(s);
    this.el = { record: $('.tt-record'), art: $('.tt-art'), arm: $('.tt-arm'), title: $('.tt-title'), artist: $('.tt-artist'),
      album: $('.tt-album'), fill: $('.tt-fill'), at: $('.tt-at'), left: $('.tt-left'), rail: $('.tt-progress'), words: $('.tt-words') };
    const angle = (u) => (u == null ? ARM_REST : ARM_START + (ARM_END - ARM_START) * u);
    this.followArm = follow(this.el.arm, (u) => ({ rotate: `${angle(u)}deg` }));
    this.followFill = follow(this.el.fill, (u) => ({ scale: `${u ?? 0} 1` }));
    this.unseek = seekOn(ctx, this.el.rail, () => this.view);
    this.ticker = null;
    this.ready.then(() => this.root.classList.add('tt-ready'));
  }

  update(view) {
    this.view = view;
    const { now } = view;
    const track = now.track;
    paintTint(this.root, view);
    paintTint(this.bar, view);
    this.keys.update(view);
    const sig = `${track?.id || ''}|${now.artwork || ''}`;
    if (sig !== this.shownSong) {
      this.shownSong = sig;
      this.el.title.textContent = track?.title || 'Nothing playing';
      this.el.artist.textContent = track?.artist || 'Play a song and its record goes on here';
      this.el.album.textContent = track?.album || '';
      this.el.art.style.backgroundImage = now.artwork ? `url("${String(now.artwork).replace(/"/g, '%22')}")` : '';
      this.root.classList.toggle('tt-empty', !track);
    }
    // The record turns while the song plays; the arm stays off it with nothing playing.
    this.root.classList.toggle('tt-turning', Boolean(now.playing && track) && !view.resting);
    this.root.classList.toggle('tt-words-out', Boolean(view.showsLyrics));
    this.followArm(this.ctx, view);
    this.followFill(this.ctx, view);
    this.times();
    clearInterval(this.ticker);
    this.ticker = now.playing && track && !view.resting ? setInterval(() => this.times(), 1000) : null;
    dockInto(this.ctx, this.el.words, view);
  }

  times() {
    if (!this.view) return;
    const place = songPlace(this.ctx, this.view);
    this.el.at.textContent = clockText(place.at);
    this.el.left.textContent = place.duration ? `-${clockText(place.left)}` : '';
  }

  rest(on) {
    this.root.classList.toggle('tt-resting', Boolean(on));
    if (on) { clearInterval(this.ticker); this.ticker = null; }
  }

  destroy() {
    clearInterval(this.ticker);
    this.unseek();
    this.keys.destroy();
    this.ctx.dockLyrics(null);
    this.root.remove();
  }
}

/** Drawn small (220 × 124) for a chooser. */
export function preview() {
  return `<div style="position:relative;width:220px;height:124px;border-radius:14px;background:linear-gradient(160deg,#2b2b31,#141418);overflow:hidden">
    <div style="position:absolute;left:14px;top:12px;width:100px;height:100px;border-radius:50%;background:repeating-radial-gradient(circle,#0c0c0e 0 1px,#19191c 1.5px 2.2px);box-shadow:0 0 0 3px #5a5a61">
      <div style="position:absolute;inset:34%;border-radius:50%;background:#d9c7a3"></div></div>
    <div style="position:absolute;left:128px;top:34px;width:70px;height:9px;border-radius:5px;background:#eee"></div>
    <div style="position:absolute;left:128px;top:50px;width:48px;height:7px;border-radius:4px;background:#888"></div>
    <div style="position:absolute;left:128px;top:84px;width:76px;height:3px;border-radius:2px;background:#555"><div style="width:40%;height:100%;background:#e8b86b"></div></div></div>`;
}
