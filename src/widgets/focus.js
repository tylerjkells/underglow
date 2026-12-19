// The focus timer's page (Underglow's own; main/focus.js keeps the time). The ring and the minutes move once a second,
// only while the page can be seen; a soft chime, made here, says when a round or a break is over.
import { mount, $, el, spanOf } from './kit.js';

const RING = 2 * Math.PI * 46;
const PLAY = 'M8 5.5v13l10.5-6.5z';
const PAUSE = 'M7.5 5.5h3v13h-3zM13.5 5.5h3v13h-3z';

let data = null;
let heardChimes = null;
let ticking = null;

function leftOf() {
  if (!data) return 0;
  return Math.max(0, data.running ? data.endsAt - Date.now() : data.leftMs);
}

function tick() {
  const left = leftOf();
  const seconds = Math.ceil(left / 1000);
  $('#time').textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  const ring = $('#left');
  ring.style.strokeDasharray = `${RING}`;
  ring.style.strokeDashoffset = `${RING * (1 - left / Math.max(1, data.totalMs))}`;
}

function draw() {
  if (!data) return;
  const widget = $('#widget');
  widget.classList.toggle('paused', !data.running);
  $('#ring').classList.toggle('break', data.phase !== 'focus');
  $('#phase').textContent = data.running || leftOf() < data.totalMs ? data.label : `${data.label} · ready`;
  $('#toggle-shape').setAttribute('d', data.running ? PAUSE : PLAY);
  $('#toggle').title = data.running ? 'Pause' : 'Start';
  $('#dots').replaceChildren(...Array.from({ length: data.rounds }, (_, i) => {
    const done = i < data.round - 1 || (i === data.round - 1 && data.phase !== 'focus');
    return el('i', done ? 'done' : i === data.round - 1 ? 'now' : '');
  }));
  $('#today').textContent = data.today ? `${data.today} ${data.today === 1 ? 'round' : 'rounds'} today · ${spanOf(data.todayMinutes * 60)}` : '';
  tick();
  clearInterval(ticking);
  if (data.running && !document.hidden) ticking = setInterval(tick, 1000);
}

/** Two soft notes, the second higher: done. */
function chime() {
  const context = new AudioContext();
  const start = context.currentTime + 0.05;
  [[659.25, 0], [987.77, 0.22]].forEach(([pitch, after]) => {
    const tone = context.createOscillator();
    const level = context.createGain();
    tone.type = 'sine';
    tone.frequency.value = pitch;
    level.gain.setValueAtTime(0, start + after);
    level.gain.linearRampToValueAtTime(0.16, start + after + 0.02);
    level.gain.exponentialRampToValueAtTime(0.0001, start + after + 1.4);
    tone.connect(level).connect(context.destination);
    tone.start(start + after);
    tone.stop(start + after + 1.5);
  });
  setTimeout(() => context.close(), 2200);
}

mount('focus', {
  onData: (next) => {
    data = next;
    if (!data) return;
    if (heardChimes != null && data.chimes > heardChimes) chime();
    heardChimes = data.chimes;
    draw();
  },
  onShow: (shown) => { if (shown) draw(); else clearInterval(ticking); },
});
