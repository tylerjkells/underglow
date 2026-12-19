// Cassette: Underglow's own player design. The song is a tape in a smoky shell tinted with its colors: its name written on
// the label by hand, the cover stuck on beside it, the reels turning in the window while it plays, and the tape
// winding from one reel to the other as the song goes on. A press on the label's band seeks. Under it, a deck's keys.
import { loadStyle, keys, follow, songPlace, clockText, seekOn, paintTint, dockInto } from './underglow-kit.js';

// The tape packs' sizes (radius in the shell's 500 × 316 drawing): full and empty, round the hubs.
const FULL = 62;
const EMPTY = 25;
/** A pack's radius when `share` of the tape is on it: the tape's area, not its radius, goes with the time. */
const radiusOf = (share) => Math.sqrt(EMPTY * EMPTY + (FULL * FULL - EMPTY * EMPTY) * share);

const SHELL = `
  <svg class="cs-shell" viewBox="0 0 500 316" aria-hidden="true">
    <defs>
      <linearGradient id="cs-plastic" x1="0" y1="0" x2="0.3" y2="1">
        <stop offset="0" stop-color="var(--tint, #6b6b75)" stop-opacity="0.55"/>
        <stop offset="0.55" stop-color="#16161b" stop-opacity="0.92"/>
        <stop offset="1" stop-color="#0d0d10" stop-opacity="0.95"/>
      </linearGradient>
    </defs>
    <rect x="1" y="1" width="498" height="314" rx="22" fill="url(#cs-plastic)" stroke="rgba(255,255,255,0.14)" stroke-width="1.5"/>
    <path d="M132 315 L152 258 H348 L368 315" fill="rgba(0,0,0,0.35)" stroke="rgba(255,255,255,0.1)" stroke-width="1.2"/>
    <circle cx="196" cy="290" r="7" fill="#08080a"/><circle cx="304" cy="290" r="7" fill="#08080a"/>
    <rect x="236" y="280" width="28" height="16" rx="3" fill="#08080a"/>
    ${[[16, 16], [484, 16], [16, 300], [484, 300], [250, 270]].map(([x, y]) => `<g transform="translate(${x} ${y})"><circle r="6" fill="#2a2a30" stroke="rgba(255,255,255,0.18)"/><path d="M-3.4 0H3.4M0 -3.4V3.4" stroke="rgba(255,255,255,0.35)" stroke-width="1.2"/></g>`).join('')}
  </svg>`;

const LABEL = `
  <svg class="cs-label" viewBox="0 0 500 316" aria-hidden="true">
    <defs>
      <pattern id="cs-ruled" width="8" height="15" patternUnits="userSpaceOnUse"><path d="M0 14.5H8" stroke="rgba(60,50,40,0.13)" stroke-width="1"/></pattern>
      <linearGradient id="cs-paper" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6efdf"/><stop offset="1" stop-color="#e9dfc8"/></linearGradient>
    </defs>
    <path fill-rule="evenodd" fill="url(#cs-paper)" d="M40 22 H460 A14 14 0 0 1 474 36 V208 A14 14 0 0 1 460 222 H40 A14 14 0 0 1 26 208 V36 A14 14 0 0 1 40 22 Z
      M156 84 H344 A31 31 0 0 1 344 146 H156 A31 31 0 0 1 156 84 Z"/>
    <path fill-rule="evenodd" fill="url(#cs-ruled)" d="M40 22 H460 V82 H40 Z"/>
    <path class="cs-band" d="M26 166 H474 V208 A14 14 0 0 1 460 222 H40 A14 14 0 0 1 26 208 Z"/>
    <path fill="none" stroke="rgba(0,0,0,0.25)" stroke-width="2" d="M156 84 H344 A31 31 0 0 1 344 146 H156 A31 31 0 0 1 156 84 Z"/>
    <circle cx="66" cy="115" r="17" fill="none" stroke="#2a241c" stroke-width="2"/>
    <text x="66" y="122" text-anchor="middle" class="cs-side">A</text>
    <text x="434" y="109" text-anchor="middle" class="cs-small">NR</text>
    <text x="434" y="126" text-anchor="middle" class="cs-small" textLength="58" lengthAdjust="spacingAndGlyphs">UNDERGLOW</text>
  </svg>`;

const reel = (side) => `
  <div class="cs-pack cs-pack-${side}"></div>
  <div class="cs-reel cs-reel-${side}"><svg viewBox="-30 -30 60 60" aria-hidden="true">
    <circle r="25" fill="#f1ede4"/><circle r="12" fill="#1a1a1e"/>
    ${[0, 60, 120, 180, 240, 300].map((a) => `<rect x="-2.6" y="-14.5" width="5.2" height="6" rx="1" fill="#f1ede4" transform="rotate(${a})"/>`).join('')}
    ${[30, 150, 270].map((a) => `<circle cx="0" cy="-19" r="3.3" fill="#c9c3b6" transform="rotate(${a})"/>`).join('')}
  </svg></div>`;

export default class Cassette {
  constructor(ctx, { stage, bar }) {
    this.ctx = ctx;
    this.view = null;
    this.ready = Promise.all([loadStyle('./underglow-kit.css'), loadStyle('./cassette.css')]);
    this.root = document.createElement('div');
    this.root.className = 'cs-room';
    this.root.dataset.clear = '';
    this.root.innerHTML = `
      <div class="cs-tape">
        ${SHELL}
        <div class="cs-window">${reel('left')}${reel('right')}<div class="cs-ribbon"></div></div>
        ${LABEL}
        <div class="cs-sticker"></div>
        <div class="cs-writing"><div class="cs-title"></div><div class="cs-artist"></div></div>
        <div class="cs-strip" data-press><span class="cs-at">0:00</span><span class="cs-line"><span class="cs-fill"></span></span><span class="cs-left"></span></div>
      </div>
      <div class="cs-words"></div>`;
    stage.appendChild(this.root);
    this.bar = bar;
    this.keys = keys(ctx, { variant: 'deck', labels: { previous: 'REW', toggle: 'PLAY', next: 'FF', repeat: 'LOOP', lyrics: 'WORDS' }, latch: true });
    bar.appendChild(this.keys.el);
    const $ = (s) => this.root.querySelector(s);
    this.el = { sticker: $('.cs-sticker'), title: $('.cs-title'), artist: $('.cs-artist'), packL: $('.cs-pack-left'), packR: $('.cs-pack-right'),
      strip: $('.cs-strip'), fill: $('.cs-fill'), at: $('.cs-at'), left: $('.cs-left'), words: $('.cs-words') };
    // The packs are drawn FULL big and scaled down: a scale stays on the compositor as it changes.
    const share = (u) => (u == null ? 0.5 : u);
    this.followLeft = follow(this.el.packL, (u) => ({ scale: String(radiusOf(1 - share(u)) / FULL) }));
    this.followRight = follow(this.el.packR, (u) => ({ scale: String(radiusOf(share(u)) / FULL) }));
    this.followFill = follow(this.el.fill, (u) => ({ scale: `${u ?? 0} 1` }));
    this.unseek = seekOn(ctx, this.el.strip, () => this.view);
    this.ticker = null;
    this.ready.then(() => this.root.classList.add('cs-ready'));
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
      this.el.title.textContent = track?.title || 'Blank tape';
      this.el.artist.textContent = track ? [track.artist, track.album].filter(Boolean).join(' · ') : 'Play a song to record it here';
      this.el.sticker.style.backgroundImage = now.artwork ? `url("${String(now.artwork).replace(/"/g, '%22')}")` : '';
      this.el.sticker.classList.toggle('cs-gone', !now.artwork);
      this.root.classList.toggle('cs-empty', !track);
      // A long name is written smaller, as you'd squeeze it onto the label.
      const length = (track?.title || '').length;
      this.el.title.style.setProperty('--fit', length > 34 ? '0.72' : length > 22 ? '0.86' : '1');
    }
    this.root.classList.toggle('cs-turning', Boolean(now.playing && track) && !view.resting);
    this.root.classList.toggle('cs-words-out', Boolean(view.showsLyrics));
    this.followLeft(this.ctx, view);
    this.followRight(this.ctx, view);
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
    this.root.classList.toggle('cs-resting', Boolean(on));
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
  return `<div style="position:relative;width:220px;height:124px;border-radius:14px;background:#141418;overflow:hidden">
    <div style="position:absolute;left:30px;top:12px;width:160px;height:100px;border-radius:10px;background:linear-gradient(170deg,#7a5c8c,#18181d 60%)">
      <div style="position:absolute;left:8px;right:8px;top:7px;height:62px;border-radius:5px;background:#f2ead8"></div>
      <div style="position:absolute;left:50px;top:30px;width:60px;height:20px;border-radius:10px;background:#1a1a1e"></div>
      <div style="position:absolute;left:14px;top:12px;width:70px;height:6px;border-radius:3px;background:#3a3026"></div></div></div>`;
}
