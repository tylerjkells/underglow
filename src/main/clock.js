// The desktop clock: the time and date in large glass digits, tinted with the playing song's colors (clock/clock.html,
// iBaila's page). It measures itself and says its size (clock-size); it is moved by dragging (clock-drag).
const { ipcMain } = require('electron');
const { DeskWidget } = require('./widget');

class Clock extends DeskWidget {
  constructor(underglow) {
    super(underglow, { part: 'clock', page: 'clock/clock.html', size: { width: 400, height: 420 }, defaultPlace: [0.5, 0.26] });
    ipcMain.handle('clock-hello', (event) => ({ style: this.style(), now: underglow.desk.now() }));
    ipcMain.on('clock-size', (event, size) => { if (this.owns(event)) this.resize(size || {}); });
    ipcMain.on('clock-drag', (event, phase, grab) => { if (this.owns(event)) this.dragging(phase, grab); });
  }

  style() { return { ...this.settings(), fit: this.fit() }; }

  restyle() { this.send('clock-style', this.style()); }
}

module.exports = { Clock };
