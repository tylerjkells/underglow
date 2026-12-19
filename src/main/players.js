// The player's designs, as the page lists them (desktop/players/registry.js): Albums, and Underglow's own Turntable and
// Cassette. Every one keeps the Albums window's size. iBaila's paid Stylish designs are not part of Underglow.
const PLAYERS = [
  { id: 'albums', name: 'Albums' },
  { id: 'turntable', name: 'Turntable' },
  { id: 'cassette', name: 'Cassette' },
];
const playerOf = (id) => (PLAYERS.some((p) => p.id === id) ? id : 'albums');

module.exports = { PLAYERS, playerOf };
