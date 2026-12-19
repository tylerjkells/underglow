// The player designs. Albums is iBaila's own; Turntable and Cassette are Underglow's own, written for Underglow (players/*.js).
// iBaila's paid Stylish designs are not part of Underglow. Kept in iBaila's shape, as desktop.js reads it (DeskMetrics:
// change main/desk.js's table together). The main process lists the same designs (main/players.js).

export const PLAYERS = [
  { id: 'albums', name: 'Albums' },
  { id: 'turntable', name: 'Turntable' },
  { id: 'cassette', name: 'Cassette' },
];

/** The design, in its own points (times s). `carousel` null: the albums' cards' room (cardHeight + 44). Underglow's own
 *  designs keep the albums' window, so the player stays the same size whichever is picked. */
const SAME_ROOM = { width: 900, carousel: null, bar: 64, search: 42, toolsAbove: 10, controls: 690 };
export const LOOKS = {
  albums: { ...SAME_ROOM },
  turntable: { ...SAME_ROOM },
  cassette: { ...SAME_ROOM },
};

export const lookOf = (player) => (LOOKS[player] ? player : 'albums');

export const EMBEDS_PLAYLIST = new Set();
export const SEARCHES_IN_PANEL = new Set();
export const WORDS_IN_PANEL = new Set();
export const KEYS_IN_PANEL = new Set();

export const MODULES = {
  turntable: () => import('./turntable.js'),
  cassette: () => import('./cassette.js'),
};
