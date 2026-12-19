// Told { picture, clip } and to close or open: closing, the curtain comes in, then the clip over it; opening, the
// clip goes back to the curtain, then the curtain goes — and says so, for its window to go too. All the way in, it
// says that too: the live wallpaper behind it holds still meanwhile.
const api = window.ibaila;
const curtain = document.getElementById('curtain');
const picture = document.getElementById('picture');
const clip = document.getElementById('clip');
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
let turn = 0;
api.listen('curtain-close', async ({ picture: url, clip: video }) => {
  const mine = ++turn;
  if (url) { picture.src = url; await picture.decode().catch(() => {}); }
  if (mine !== turn) return;
  curtain.classList.add('shown');
  if (video) clip.src = video;
  await wait(700);
  if (mine !== turn) return;
  api.send('curtain-closed');
  if (!video) return;
  await clip.play().catch(() => {});
  clip.classList.add('shown');
});
api.listen('curtain-open', async () => {
  const mine = ++turn;
  if (clip.classList.contains('shown')) { clip.classList.remove('shown'); await wait(450); }
  if (mine !== turn) return;
  curtain.classList.remove('shown');
  await wait(700);
  if (mine !== turn) return;
  clip.pause();
  clip.removeAttribute('src');
  api.send('curtain-opened');
});
