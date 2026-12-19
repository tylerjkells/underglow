// Answers for what the pages ask about that Underglow doesn't have, so no page waits on a question nobody answers.
// iBaila's paid packs and license are never part of Underglow: the pages are told they aren't owned, and so never load them.
// The rest are features not built yet: each is answered here until its own module answers it (it then takes the
// channel: `taken` below keeps the stub out of its way).
const { ipcMain } = require('electron');

const PAID = {
  'stylish-owned': () => false,
  'lyrical-owned': () => false,
};

const NOT_YET = {
  'desk-extension': () => null,
  'wall-status': () => ({ isOn: false, state: 'off', fraction: 0 }),
  'effects-model': () => ({ on: false }),
  'stickers-get': () => ({ items: [], selected: null }),
  'stickers-drop': () => false,
};

/** Registers every answer whose channel no module has taken. */
function registerStubs(taken = new Set()) {
  for (const [channel, answer] of Object.entries({ ...PAID, ...NOT_YET })) {
    if (!taken.has(channel)) ipcMain.handle(channel, answer);
  }
  // Sent as well as asked (shared/stickers.js): heard and let go.
  if (!taken.has('stickers-drop')) ipcMain.on('stickers-drop', () => {});
}

module.exports = { registerStubs };
