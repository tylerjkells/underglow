// What Underglow's own player designs (turntable.js, cassette.js) share: their style sheets, the song's clock, the keys
// under the design, and moves that follow the song as it plays. Each design is Underglow's own, written for Underglow.

/** A design's style sheet, added once; resolves when it has loaded, so nothing shows unstyled. */
export function loadStyle(href) {
  const url = new URL(href, import.meta.url).href;
  let link = [...document.querySelectorAll('link[data-design]')].find((l) => l.href === url);
  if (link) return link.loaded;
  link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = url;
  link.dataset.design = '1';
  link.loaded = new Promise((resolve) => { link.onload = resolve; link.onerror = resolve; });
  document.head.appendChild(link);
  return link.loaded;
}

/** m:ss */
export const clockText = (seconds) => {
  const whole = Math.max(0, Math.floor(seconds || 0));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};

/** Where the song is: how far through (0…1), seconds in and left, and whether it's moving. */
export function songPlace(ctx, view) {
  const duration = view.now.track?.duration || 0;
  const at = ctx.clockSeconds(view.now.clock);
  const u = duration > 0 ? Math.min(Math.max(at / duration, 0), 1) : 0;
  const running = Boolean(view.now.playing && view.now.clock?.running && duration > 0 && u < 1);
  return { duration, at: Math.min(at, duration || at), left: Math.max(duration - at, 0), u, running };
}

/** A key of what the song's clock says, to tell when the moves that follow it must start again. */
export const placeKey = (view) => {
  const c = view.now.clock;
  return `${view.now.track?.id || ''}|${c ? `${c.seconds}|${c.at}|${c.running}` : ''}|${view.now.playing}|${view.resting}`;
};

/**
 * Moves `el` along with the song: `frame(u)` gives the keyframe for a place `u` (0…1) in it. While the song plays, the
 * browser runs it from where the song is now to its end over the time left (on the compositor, nothing redrawn);
 * stopped, it stands still where the song is. Answers a function to call with each view.
 */
export function follow(el, frame, { steps = 12 } = {}) {
  let animation = null;
  let key = null;
  return (ctx, view) => {
    const next = placeKey(view);
    if (next === key) return;
    key = next;
    animation?.cancel();
    animation = null;
    const place = songPlace(ctx, view);
    if (!view.now.track) { Object.assign(el.style, frame(null)); return; }
    Object.assign(el.style, frame(place.u));
    if (!place.running || view.resting) return;
    const frames = [];
    for (let i = 0; i <= steps; i++) frames.push({ ...frame(place.u + ((1 - place.u) * i) / steps), offset: i / steps });
    animation = el.animate(frames, { duration: place.left * 1000, easing: 'linear', fill: 'forwards' });
  };
}

/** A press on a line `rail` seeks the song to that place along it. */
export function seekOn(ctx, rail, getView) {
  const handler = (event) => {
    const view = getView();
    if (!view?.now.track?.duration) return;
    const r = rail.getBoundingClientRect();
    const u = Math.min(Math.max((event.clientX - r.left) / Math.max(r.width, 1), 0), 1);
    ctx.control('seek', u);
  };
  rail.addEventListener('click', handler);
  return () => rail.removeEventListener('click', handler);
}

/**
 * The keys under a design: where the music plays (the source menu), back, play or pause, forward, repeat, and the
 * lyrics. `labels` gives each key a small word under it (the cassette's deck keys); `latch`: the play key stays a play
 * key, held down while the song plays, as a deck's is (pressed again, it lets go: the song pauses). Answers
 * { el, update(view), destroy() }.
 */
export function keys(ctx, { variant = '', labels = null, latch = false } = {}) {
  const el = document.createElement('div');
  el.className = `hk-keys ${variant}`;
  const key = (action, glyph, extra = '') => `<button class="hk-key ${extra}" data-action="${action}" aria-label="${action}">
      <span class="hk-glyph">${glyph}</span>${labels?.[action] ? `<span class="hk-word">${labels[action]}</span>` : ''}</button>`;
  el.innerHTML = `
    <button class="source-button hk-source" data-press></button>
    <div class="hk-transport">
      ${key('previous', ctx.icons.backward)}${key('toggle', ctx.icons.play, 'hk-main')}${key('next', ctx.icons.forward)}
    </div>
    <div class="hk-side">${key('repeat', ctx.icons.repeat, 'hk-quiet')}${key('lyrics', ctx.icons.lyrics, 'hk-quiet')}</div>`;
  const source = el.querySelector('.hk-source');
  const onClick = (event) => {
    const button = event.target.closest('button');
    if (!button || !el.contains(button)) return;
    if (button === source) { ctx.sourceMenu(source); return; }
    const action = button.dataset.action;
    if (action === 'lyrics') ctx.lyrics();
    else ctx.control(action);
  };
  el.addEventListener('click', onClick);
  let painted = '';
  return {
    el,
    update(view) {
      const { now } = view;
      const sig = `${now.playing}|${now.repeat}|${view.showsLyrics}|${now.mark?.kind || ''}|${now.choice || ''}|${Boolean(now.track)}`;
      if (sig === painted) return;
      painted = sig;
      el.querySelector('[data-action="toggle"] .hk-glyph').innerHTML = now.playing && !latch ? ctx.icons.pause : ctx.icons.play;
      el.querySelector('[data-action="toggle"]').classList.toggle('hk-down', latch && Boolean(now.playing));
      const repeat = el.querySelector('[data-action="repeat"]');
      repeat.querySelector('.hk-glyph').innerHTML = now.repeat === 'one' ? ctx.icons.repeatOne : ctx.icons.repeat;
      repeat.classList.toggle('hk-on', now.repeat && now.repeat !== 'off');
      el.querySelector('[data-action="lyrics"]').classList.toggle('hk-on', Boolean(view.showsLyrics));
      const logo = now.mark?.kind && ctx.logos[now.mark.kind];
      source.innerHTML = logo ? `<span class="hk-logo">${logo}</span>` : `<span class="hk-neutral">${ctx.icons.waveform}</span>`;
      source.title = now.mark?.name ? `Playing in ${now.mark.name}` : 'Choose where you listen';
      el.classList.toggle('hk-idle', !now.track);
    },
    destroy() { el.removeEventListener('click', onClick); el.remove(); },
  };
}

/** Sets the song's colors as CSS variables on `el`: --tint (its main color), --tint-2, and soft versions of both. */
export function paintTint(el, view) {
  const { tint } = view;
  const sig = `${tint.first}|${tint.second}`;
  if (el.dataset.tint === sig) return;
  el.dataset.tint = sig;
  el.style.setProperty('--tint', tint.first);
  el.style.setProperty('--tint-2', tint.second);
  el.style.setProperty('--tint-soft', tint.css(tint.firstHSB, 0.35));
  el.style.setProperty('--tint-faint', tint.css(tint.firstHSB, 0.14));
}

/** The lyrics set into `room` (an element of the design) while they're shown, given back when they're not. */
export function dockInto(ctx, room, view) {
  if (!view.showsLyrics) { ctx.dockLyrics(null); return; }
  const r = room.getBoundingClientRect();
  const p = document.getElementById('player').getBoundingClientRect();
  if (r.width < 4 || r.height < 4) return;
  ctx.dockLyrics({ x: Math.round(r.left - p.left), y: Math.round(r.top - p.top), width: Math.round(r.width), height: Math.round(r.height), scale: 0.9 });
}
