// The user's desktop videos (VideoLibrary.swift): a row each — a frame of it, its name, its length and when it came —
// the one on the desktop marked. A click puts a video on the desktop; the bin on a hovered row takes it out of the list.
import { t } from '../shared/i18n.js';

const api = window.ibaila;
const $ = (s) => document.querySelector(s);
const list = $('#list');
let current = null;
const frames = new Map(); // name → data URL of a frame, made once

const url = (name) => `ibaila://app/desktop-video/${name.split(/[\\/]/).map(encodeURIComponent).join('/')}`;
const shown = (name) => name.split(/[\\/]/).pop();
const BIN = '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg>';

/** A frame from its first second and how long it is, read by a video element of its own; one video at a time. */
let reading = Promise.resolve();
function look(name) {
  reading = reading.then(() => new Promise((done) => {
    const video = document.createElement('video');
    video.muted = true;
    video.preload = 'auto';
    const finish = (result) => { video.removeAttribute('src'); video.load(); done(result); };
    video.addEventListener('loadedmetadata', () => { video.currentTime = Math.min(1, (video.duration || 2) / 2); }, { once: true });
    video.addEventListener('seeked', () => {
      const canvas = document.createElement('canvas');
      canvas.width = 256; canvas.height = 144;
      const ctx = canvas.getContext('2d');
      const scale = Math.max(256 / video.videoWidth, 144 / video.videoHeight);
      const w = video.videoWidth * scale, h = video.videoHeight * scale;
      ctx.drawImage(video, (256 - w) / 2, (144 - h) / 2, w, h);
      finish({ frame: canvas.toDataURL('image/jpeg', 0.8), seconds: video.duration });
    }, { once: true });
    video.addEventListener('error', () => finish({ frame: null, seconds: 0 }), { once: true });
    setTimeout(() => finish({ frame: null, seconds: 0 }), 8000);
    video.src = url(name);
  }));
  return reading;
}

const length = (seconds) => {
  if (!seconds || !isFinite(seconds)) return '';
  const s = Math.round(seconds), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
};
const added = (ms) => (ms ? t('Added {date}', { date: new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) }) : '');

async function show() {
  const { videos, current: on, accent } = await api.invoke('videos-list');
  if (accent) document.documentElement.style.setProperty('--accent', accent);
  current = on;
  $('#count').textContent = videos.length === 1 ? t('1 video · pick one for your desktop')
    : videos.length ? t('{count} videos · pick one for your desktop', { count: videos.length }) : t('Videos you add stay here');
  $('#empty').hidden = videos.length > 0;
  list.replaceChildren(...videos.map((video) => {
    const row = document.createElement('div');
    row.className = `row${video.name === current ? ' on' : ''}`;
    row.innerHTML = `<div class="thumb"></div><div class="text"><div class="name"></div><div class="meta"></div>
      ${video.name === current ? `<span class="pill">${t('On Desktop')}</span>` : ''}</div><button class="bin" title="${t('Remove from the list')}">${BIN}</button>`;
    row.querySelector('.name').textContent = shown(video.name);
    const meta = row.querySelector('.meta'), thumb = row.querySelector('.thumb');
    const fill = ({ frame, seconds }) => {
      if (frame) thumb.style.backgroundImage = `url("${frame}")`;
      meta.textContent = [length(seconds), added(video.added)].filter(Boolean).join(' · ');
    };
    meta.textContent = added(video.added);
    if (frames.has(video.name)) fill(frames.get(video.name));
    else look(video.name).then((result) => { frames.set(video.name, result); fill(result); });
    row.addEventListener('click', () => { api.send('videos-pick', video.name); current = video.name; show(); });
    row.querySelector('.bin').addEventListener('click', (event) => {
      event.stopPropagation();
      row.style.transition = 'opacity 0.2s ease';
      row.style.opacity = '0';
      api.send('videos-remove', video.name);
      setTimeout(show, 220);
    });
    return row;
  }));
}

$('#add').addEventListener('click', async () => { if (await api.invoke('videos-add')) show(); });
$('#close').addEventListener('click', () => api.send('videos-close'));
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') api.send('videos-close'); });
window.addEventListener('focus', show);
show();
