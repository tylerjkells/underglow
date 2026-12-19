// Turns a picture into a sticker, as the Mac does (StickerMaker.swift; his ask, 2026-10-23): the subject is cut out of its
// background — on this PC, by U²-Net (u2netp, 4.6 MB, Apache-2.0) running in onnxruntime's WebAssembly, no server — given
// the white rim of a die-cut sticker and a soft shadow, and handed back as a PNG with a clear background. A picture with
// no subject to lift (a flat design, a logo) becomes a rounded sticker of the whole picture instead.
import * as ort from '../vendor/ort/ort.wasm.min.mjs';

ort.env.wasm.wasmPaths = 'ibaila://app/vendor/ort/';
ort.env.wasm.numThreads = 1;
const api = window.ibaila;
const LONGEST = 760, SIDE = 320;
let session = null;

const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };

/** The subject's mask, 0…1 for every pixel of a `w`×`h` picture, from the model's 320×320 guess. */
async function mask(picture, w, h) {
  session ??= await ort.InferenceSession.create('ibaila://app/models/u2netp.onnx', { executionProviders: ['wasm'] });
  const small = canvas(SIDE, SIDE), sc = small.getContext('2d');
  sc.drawImage(picture, 0, 0, SIDE, SIDE);
  const rgba = sc.getImageData(0, 0, SIDE, SIDE).data;
  const input = new Float32Array(3 * SIDE * SIDE);
  const mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
  let top = 1;
  for (let i = 0; i < rgba.length; i += 4) top = Math.max(top, rgba[i], rgba[i + 1], rgba[i + 2]);
  for (let p = 0; p < SIDE * SIDE; p++) {
    for (let c = 0; c < 3; c++) input[c * SIDE * SIDE + p] = (rgba[p * 4 + c] / top - mean[c]) / std[c];
  }
  const out = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, SIDE, SIDE]) });
  const guess = out[session.outputNames[0]].data;
  let lo = Infinity, hi = -Infinity;
  for (const v of guess) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  // The guess as a picture, then grown smoothly to the picture's size.
  const m = canvas(SIDE, SIDE), mc = m.getContext('2d');
  const shade = mc.createImageData(SIDE, SIDE);
  for (let p = 0; p < SIDE * SIDE; p++) {
    const v = Math.round(255 * (guess[p] - lo) / Math.max(hi - lo, 1e-6));
    shade.data[p * 4] = shade.data[p * 4 + 1] = shade.data[p * 4 + 2] = 255;
    shade.data[p * 4 + 3] = v;
  }
  mc.putImageData(shade, 0, 0);
  const big = canvas(w, h), bc = big.getContext('2d');
  bc.imageSmoothingQuality = 'high';
  bc.drawImage(m, 0, 0, w, h);
  const alpha = bc.getImageData(0, 0, w, h).data;
  const values = new Float32Array(w * h);
  // Firmer edges than the model's soft guess: a little of the fringe goes, the rest is full.
  for (let p = 0; p < w * h; p++) values[p] = Math.min(1, Math.max(0, (alpha[p * 4 + 3] / 255 - 0.12) / 0.6));
  return values;
}

/** The picture, its background gone, cropped to the subject; null when there's no subject to lift. */
function lift(picture, w, h, values) {
  let solid = 0, x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = values[y * w + x];
    if (v > 0.5) solid++;
    if (v > 0.1) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  }
  const share = solid / (w * h);
  if (share < 0.01 || share > 0.97 || x1 < x0) return null;
  const cut = canvas(w, h), cc = cut.getContext('2d');
  cc.drawImage(picture, 0, 0, w, h);
  const data = cc.getImageData(0, 0, w, h);
  for (let p = 0; p < w * h; p++) data.data[p * 4 + 3] = Math.round(data.data[p * 4 + 3] * values[p]);
  cc.putImageData(data, 0, 0);
  const crop = canvas(x1 - x0 + 1, y1 - y0 + 1);
  crop.getContext('2d').drawImage(cut, -x0, -y0);
  return crop;
}

/** The whole picture with rounded corners, for a picture with no subject. */
function rounded(picture, w, h) {
  const c = canvas(w, h), ctx = c.getContext('2d');
  const r = 0.08 * Math.min(w, h);
  ctx.beginPath();
  ctx.roundRect(0, 0, w, h, r);
  ctx.clip();
  ctx.drawImage(picture, 0, 0, w, h);
  return c;
}

/** The cut-out with its white rim and its shadow, on a clear sheet with room for both. */
function die(cut) {
  const rim = Math.max(7, Math.max(cut.width, cut.height) * 0.03);
  const pad = Math.ceil(rim * 4);
  const W = cut.width + 2 * pad, H = cut.height + 2 * pad;
  // The subject's shape in white, grown by the rim's width all round.
  const white = canvas(cut.width, cut.height), wc = white.getContext('2d');
  wc.drawImage(cut, 0, 0);
  wc.globalCompositeOperation = 'source-in';
  wc.fillStyle = '#fff';
  wc.fillRect(0, 0, cut.width, cut.height);
  const grown = canvas(W, H), gc = grown.getContext('2d');
  for (let ring = 1; ring <= 3; ring++) {
    const r = (rim * ring) / 3, steps = 8 * ring + 8;
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      gc.drawImage(white, pad + Math.cos(a) * r, pad + Math.sin(a) * r);
    }
  }
  gc.drawImage(white, pad, pad);
  // Its edge smoothed, then made crisp again.
  const soft = canvas(W, H), sc = soft.getContext('2d');
  sc.filter = 'blur(1.3px)';
  sc.drawImage(grown, 0, 0);
  const edge = sc.getImageData(0, 0, W, H);
  for (let p = 3; p < edge.data.length; p += 4) edge.data[p] = Math.min(255, Math.max(0, edge.data[p] * 2.4 - 0.7 * 255));
  sc.putImageData(edge, 0, 0);
  // The shadow: the same shape in black, soft, a little below.
  const sheet = canvas(W, H), out = sheet.getContext('2d');
  out.filter = `blur(${rim * 0.7}px)`;
  out.globalAlpha = 0.34;
  out.drawImage(soft, 0, rim * 0.5);
  out.globalCompositeOperation = 'source-in';
  out.filter = 'none';
  out.fillStyle = '#000';
  out.fillRect(0, 0, W, H);
  out.globalCompositeOperation = 'source-over';
  out.globalAlpha = 1;
  out.drawImage(soft, 0, 0);
  out.drawImage(cut, pad, pad);
  return sheet;
}

async function make(bytes) {
  const picture = await createImageBitmap(new Blob([bytes]));
  const scale = Math.min(1, LONGEST / Math.max(picture.width, picture.height));
  const w = Math.round(picture.width * scale), h = Math.round(picture.height * scale);
  let lifted = null;
  try { lifted = lift(picture, w, h, await mask(picture, w, h)); } catch (error) { console.error('[stickers] the cut failed:', error.message); }
  const sheet = die(lifted || rounded(picture, w, h));
  const png = await new Promise((done) => sheet.toBlob(done, 'image/png'));
  return { png: await png.arrayBuffer(), width: sheet.width, height: sheet.height, cutOut: Boolean(lifted) };
}

api.listen('sticker-make', async ({ id, bytes }) => {
  try { api.send('sticker-made', { id, ...(await make(bytes)) }); }
  catch (error) { api.send('sticker-made', { id, error: error.message }); }
});
api.send('sticker-maker-ready');
