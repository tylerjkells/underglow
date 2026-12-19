// A sticker being carried from one window to another: its picture, turned as it was, under the pointer.
const query = new URLSearchParams(location.search);
const img = document.getElementById('sticker');
const width = Number(query.get('w')) || 80;
const height = Number(query.get('h')) || 80;
img.style.width = `${width}px`;
img.style.height = `${height}px`;
img.style.transform = `translate(-50%, -50%) rotate(${Number(query.get('angle')) || 0}rad)`;
img.src = `../sticker/${encodeURIComponent(query.get('file') || '')}`;
