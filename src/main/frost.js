// The frost: a small copy of the desktop's picture, which the glass of the playlist panel blurs behind itself. It is
// Windows' own wallpaper (the copy Windows keeps of it), made 640 wide; the live wallpaper's still replaces it while
// one shows.
const fs = require('fs');
const path = require('path');
const { nativeImage } = require('electron');

const WIDTH = 640;
const WALLPAPER = path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Themes', 'TranscodedWallpaper');

let made = { version: 0, jpeg: null };
let still = null;   // { version, jpeg } from the live wallpaper

function wallpaperVersion() {
  try { return Math.round(fs.statSync(WALLPAPER).mtimeMs); } catch { return 0; }
}

/** The frost's bytes (JPEG), or null when there's no picture. */
function frostJpeg() {
  if (still) return still.jpeg;
  const version = wallpaperVersion();
  if (!version) return null;
  if (made.version !== version) {
    const image = nativeImage.createFromBuffer(fs.readFileSync(WALLPAPER));
    const jpeg = image.isEmpty() ? null : image.resize({ width: WIDTH, quality: 'good' }).toJPEG(82);
    made = { version, jpeg };
  }
  return made.jpeg;
}

/** The URL the pages load it from; its version changes with the picture, so they load it again. */
function frostUrl(pageUrl) {
  const version = still ? still.version : wallpaperVersion();
  return version ? `${pageUrl('frost.jpg')}?v=${version}` : null;
}

/** The Windows wallpaper itself, for the live wallpaper to draw beneath its videos. */
function wallpaperFile() {
  return wallpaperVersion() ? WALLPAPER : null;
}

function wallpaperUrl(pageUrl) {
  const version = wallpaperVersion();
  return version ? `${pageUrl('wallpaper.jpg')}?v=${version}` : null;
}

/** The live wallpaper's still (a JPEG data: URL), or null when it stops. */
function setStill(dataUrl) {
  const base64 = typeof dataUrl === 'string' && dataUrl.split(',')[1];
  still = base64 ? { version: Date.now(), jpeg: Buffer.from(base64, 'base64') } : null;
}

module.exports = { frostJpeg, frostUrl, setStill, wallpaperFile, wallpaperUrl, WALLPAPER };
