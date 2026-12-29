// An app's icon in an <img>, unseen until it is there. One drawn in black alone (made for a light background) gets a
// light plate behind it, or it would be lost on a dark dock.
export async function showIcon(img, icon) {
  img.style.visibility = 'hidden';
  const url = await window.ibaila.invoke('shell-icon', icon);
  if (!url) return;
  img.src = url;
  await img.decode().catch(() => {});
  img.style.visibility = '';
  const side = 24;
  const g = Object.assign(document.createElement('canvas'), { width: side, height: side }).getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, side, side);
  const { data } = g.getImageData(0, 0, side, side);
  let filled = 0, bright = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 128) { filled++; bright += Math.max(data[i], data[i + 1], data[i + 2]); }
  if (filled && bright / filled < 48 && filled < side * side * 0.7) img.classList.add('plated');
}
