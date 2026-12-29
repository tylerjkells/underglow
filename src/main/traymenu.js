// The system tray's icons in a menu of Underglow's own (tray/tray.html), under the bar's arrow. Windows' own tray sits on
// the taskbar, which the dock puts away; helpers/tray.ps1 hears of the icons itself.
const path = require('path');
const { ipcMain, screen } = require('electron');
const { Helper } = require('./helper');

const WIDTH = 392;
const HEIGHT = 560;
const AGAIN_MS = 3000;
const LEAVE_MS = 130;

class TrayMenu {
  constructor(underglow) {
    this.underglow = underglow;
    this.win = null;
    this.icons = [];
    this.isOn = false;
    this.helper = new Helper('tray', path.join(underglow.src, 'helpers', 'tray.ps1'));
    this.helper.on('line', (line) => { if (Array.isArray(line.tray)) { this.icons = line.tray; this.win?.webContents.send('tray-icons', this.icons); } });
    this.helper.on('ended', () => { this.works = false; if (this.isOn) setTimeout(() => this.isOn && this.begin(), AGAIN_MS); });
    const mine = (event) => this.win && event.sender === this.win.webContents;
    underglow.panels.handle('tray-hello', (event) => (mine(event) ? this.icons : null));
    ipcMain.on('tray-click', (event, what) => { if (mine(event)) this.click(what || {}); });
    ipcMain.on('tray-close', (event) => { if (mine(event)) this.close(); });
  }

  /** Listens as long as the bar shows its arrow: an app tells of its icon once, as it starts. */
  sync(on) {
    if (on === this.isOn) return;
    this.isOn = on;
    if (on) this.begin(); else { this.close(); this.works = false; this.helper.stop(); }
  }

  async begin() {
    const answer = await this.helper.ask({ do: 'start', parent: process.pid });
    this.works = this.isOn && answer.ok;
    if (this.isOn && !answer.ok) console.warn('[tray]', answer.error);
  }

  /** Opens under `x`, across the display. Says whether it can. */
  toggle(x) {
    if (this.win) { this.close(); return true; }
    if (!this.works) return false;
    const { bounds, workArea } = this.underglow.desk.display();
    const left = Math.min(Math.max(bounds.x + Math.round(x - WIDTH / 2), bounds.x + 4), bounds.x + bounds.width - WIDTH - 4);
    const win = this.win = this.underglow.panels.make({ page: 'tray/tray.html', bounds: { x: left, y: Math.max(workArea.y, bounds.y + 28), width: WIDTH, height: Math.min(HEIGHT, workArea.height) }, focusable: true, title: 'Underglow Tray Menu' });
    this.helper.ask({ do: 'show', on: true });
    win.once('ready-to-show', () => { if (this.win === win) { win.show(); win.focus(); } });
    win.on('blur', () => { if (this.win === win) this.close(); });
    win.on('closed', () => { if (this.win === win) this.win = null; });
    return true;
  }

  async click({ key, button, x, y }) {
    if (!this.icons.some((i) => i.key === key)) return;
    const { win } = this;
    const b = win.getBounds();
    const at = screen.dipToScreenPoint({ x: Math.round(b.x + (Number(x) || 0)), y: Math.round(b.y + (Number(y) || 0)) });
    await this.helper.ask({ do: 'click', key, button: button === 'right' || button === 'double' ? button : 'left', x: Math.round(at.x), y: Math.round(at.y) }, 4000);
    // After a right click it stays till the app's own menu takes over (blur): that one opens beside its icon.
    if (button !== 'right') setTimeout(() => { if (this.win === win) this.close(); }, 120);
  }

  close() {
    const { win } = this;
    this.win = null;
    if (!win || win.isDestroyed()) return;
    if (this.helper.child) this.helper.ask({ do: 'show', on: false });
    win.webContents.send('tray-leave');
    setTimeout(() => { if (!win.isDestroyed()) win.destroy(); }, LEAVE_MS);
  }

  stop() { this.sync(false); }
}

module.exports = { TrayMenu };
