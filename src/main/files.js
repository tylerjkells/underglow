// Files served to Underglow's pages, whole or in byte ranges (a <video> asks for ranges to seek and loop).
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');

const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.ttf': 'font/ttf', '.onnx': 'application/octet-stream',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac', '.wav': 'audio/wav',
  '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.wma': 'audio/x-ms-wma', '.aiff': 'audio/aiff', '.aif': 'audio/aiff',
};

const notFound = () => new Response('Not found', { status: 404 });

/** `relative` resolved under `root`, or null if it would leave it. */
function inside(root, relative) {
  const file = path.normalize(path.join(root, relative));
  return file.startsWith(path.normalize(root) + path.sep) ? file : null;
}

async function serveFile(file, request, type = null) {
  let stat;
  try { stat = await fs.promises.stat(file); } catch { return notFound(); }
  if (!stat.isFile()) return notFound();
  const headers = { 'content-type': type || TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'accept-ranges': 'bytes' };
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') || '');
  if (!range) {
    headers['content-length'] = String(stat.size);
    return new Response(Readable.toWeb(fs.createReadStream(file)), { status: 200, headers });
  }
  let start = range[1] === '' ? stat.size - Number(range[2]) : Number(range[1]);
  let end = range[1] !== '' && range[2] !== '' ? Number(range[2]) : stat.size - 1;
  start = Math.max(0, start);
  end = Math.min(end, stat.size - 1);
  if (start > end || start >= stat.size) {
    return new Response(null, { status: 416, headers: { 'content-range': `bytes */${stat.size}` } });
  }
  headers['content-range'] = `bytes ${start}-${end}/${stat.size}`;
  headers['content-length'] = String(end - start + 1);
  return new Response(Readable.toWeb(fs.createReadStream(file, { start, end })), { status: 206, headers });
}

module.exports = { serveFile, inside, notFound, TYPES };
