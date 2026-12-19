// The system widget's page (Underglow's own; main/system.js reads the PC's load every two seconds).
import { mount, $, el } from './kit.js';

const KEEP = 60;   // two minutes of readings, drawn beside the busy ones
const history = { cpu: [], gpu: [], down: [], up: [] };
let data = null;
let lastAt = 0;
let tint = [255, 255, 255];

const gigabytes = (bytes) => (bytes >= 1e12 ? `${(bytes / 1e12).toFixed(1)} TB` : `${Math.round(bytes / 1e9)} GB`);
function speedOf(bytes) {
  if (bytes == null) return '–';
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB/s`;
  if (bytes >= 1e3) return `${Math.round(bytes / 1e3)} KB/s`;
  return `${Math.round(bytes)} B/s`;
}

function keep(name, value) {
  const list = history[name];
  list.push(value ?? 0);
  if (list.length > KEEP) list.shift();
}

/** The last two minutes as a line with a soft fill under it; `top` is what reaches the top (100%, or the busiest). */
function drawLine(canvas, lists, top) {
  const ratio = devicePixelRatio || 1;
  const w = canvas.clientWidth * ratio, h = canvas.clientHeight * ratio;
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, w, h);
  lists.forEach((list, k) => {
    if (list.length < 2) return;
    const x = (i) => w - (list.length - 1 - i) * (w / (KEEP - 1));
    const y = (v) => h - 1.5 * ratio - (Math.min(v, top) / top) * (h - 3 * ratio);
    g.beginPath();
    list.forEach((v, i) => (i ? g.lineTo(x(i), y(v)) : g.moveTo(x(i), y(v))));
    const color = k === 0 ? tint : [255, 255, 255];
    g.lineWidth = 1.4 * ratio;
    g.strokeStyle = `rgba(${color.join(',')}, ${k === 0 ? 0.95 : 0.55})`;
    g.stroke();
    if (k === 0) {
      g.lineTo(x(list.length - 1), h);
      g.lineTo(x(0), h);
      g.closePath();
      const fill = g.createLinearGradient(0, 0, 0, h);
      fill.addColorStop(0, `rgba(${color.join(',')}, 0.32)`);
      fill.addColorStop(1, `rgba(${color.join(',')}, 0)`);
      g.fillStyle = fill;
      g.fill();
    }
  });
}

function row(name, value, unit, extra) {
  const line = el('div', 'row');
  const shown = el('div', 'value', value);
  if (unit) shown.append(el('small', '', unit));
  line.append(el('div', 'name', name), shown, extra || el('div'));
  return line;
}

function bar(fraction) {
  const track = el('div', `bar${fraction > 0.9 ? ' full' : ''}`);
  const fill = el('i');
  fill.style.width = `${Math.round(Math.min(1, Math.max(0, fraction)) * 100)}%`;
  track.append(fill);
  return track;
}

/** Each reading is kept, seen or not, so the lines are whole when the widget shows again. */
function record(next) {
  data = next;
  if (!data || data.at === lastAt) return;
  lastAt = data.at;
  keep('cpu', data.cpu); keep('gpu', data.gpu); keep('down', data.net?.down); keep('up', data.net?.up);
}

function draw() {
  if (!data) return;
  const tintText = getComputedStyle(document.documentElement).getPropertyValue('--tint').trim();
  tint = tintText.split(',').map((v) => Number(v) || 255);
  const rows = [];
  const graphs = [];
  const graph = (lists, top) => { const canvas = el('canvas'); graphs.push([canvas, lists, top]); return canvas; };
  const { show } = data;
  if (show.cpu) rows.push(row('CPU', data.cpu == null ? '–' : `${Math.round(data.cpu)}%`, `${data.cores} cores`, graph([history.cpu], 100)));
  if (show.memory) {
    const { used, total } = data.memory;
    rows.push(row('Memory', `${(used / 1e9).toFixed(1)}`, `of ${Math.round(total / 1e9)} GB`, bar(used / total)));
  }
  if (show.gpu && data.gpu != null) rows.push(row('GPU', `${Math.round(data.gpu)}%`, '', graph([history.gpu], 100)));
  if (show.network && data.net) {
    const top = Math.max(64 * 1024, ...history.down, ...history.up);
    rows.push(row('Network', `↓ ${speedOf(data.net.down)}`, `↑ ${speedOf(data.net.up)}`, graph([history.down, history.up], top)));
  }
  if (show.disk) {
    for (const disk of data.disks.slice(0, 3)) rows.push(row(disk.name, gigabytes(disk.free), 'free', bar(1 - disk.free / disk.total)));
  }
  $('#rows').replaceChildren(...rows);
  for (const [canvas, lists, top] of graphs) drawLine(canvas, lists, top);
}

mount('system', {
  onStyle: () => draw(),
  onData: (next) => { record(next); if (!document.hidden) draw(); },
  onShow: (shown) => { if (shown) draw(); },
  onNow: () => setTimeout(draw, 50),
});
