// Told { picture } and to close or open: closing, the curtain comes in and says so, for the clip's own window to come over
// it (cleardesk.js) and the live wallpaper behind to hold still; opening, it goes and says so, for its window to go too.
const api = window.ibaila;
const curtain = document.getElementById('curtain');
const picture = document.getElementById('picture');
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
let turn = 0;
api.listen('curtain-close', async ({ picture: url }) => {
  const mine = ++turn;
  if (url) { picture.src = url; await picture.decode().catch(() => {}); }
  if (mine !== turn) return;
  curtain.classList.add('shown');
  await wait(700);
  if (mine !== turn) return;
  api.send('curtain-closed');
});
api.listen('curtain-open', async () => {
  const mine = ++turn;
  curtain.classList.remove('shown');
  await wait(700);
  if (mine !== turn) return;
  api.send('curtain-opened');
});
