// The tray icon: a glowing ring in the light's two colors, drawn pixel by pixel (no image file needed).
const { nativeImage } = require('electron');

/** `from` and `to` are [r, g, b] 0–255; the ring blends between them around its circle. */
function ringIcon(from, to, size = 32) {
  const pixels = Buffer.alloc(size * size * 4);
  const center = (size - 1) / 2;
  const radius = size * 0.32;
  const halfWidth = size * 0.085;
  const glowReach = size * 0.28;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - center, dy = y - center;
      const off = Math.abs(Math.hypot(dx, dy) - radius);
      const ring = Math.min(Math.max(halfWidth + 0.75 - off, 0), 1);
      const glow = 0.35 * Math.max(0, 1 - off / glowReach) ** 2;
      const alpha = Math.min(ring + glow * (1 - ring), 1);
      const around = 0.5 - 0.5 * Math.cos(Math.atan2(dy, dx) + Math.PI);
      const rgb = [0, 1, 2].map((i) => from[i] + (to[i] - from[i]) * around);
      // BGRA, premultiplied, as Chromium keeps bitmaps.
      const i = (y * size + x) * 4;
      pixels[i] = Math.round(rgb[2] * alpha);
      pixels[i + 1] = Math.round(rgb[1] * alpha);
      pixels[i + 2] = Math.round(rgb[0] * alpha);
      pixels[i + 3] = Math.round(alpha * 255);
    }
  }
  return nativeImage.createFromBitmap(pixels, { width: size, height: size, scaleFactor: 2 });
}

module.exports = { ringIcon };
