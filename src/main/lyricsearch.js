// "Which song is this?" (lyricsearch/, iBaila's page): when the words found don't belong to the song, the user picks
// the right one from LRCLIB's songs, or searches their own words. Opened by the lyrics card's "Search lyrics" and
// "Other lyrics" buttons.
const { BrowserWindow, ipcMain } = require('electron');
const lyrics = require('./lyrics');

const WIDTH = 420;
const HEIGHT = 470;

class LyricSearch {
  constructor(underglow) {
    this.underglow = underglow;
    this.win = null;
    this.track = null;   // the song the window was opened for: a pick is for it, whatever plays by then
    this.answers();
  }

  open() {
    const track = this.underglow.desk.now().track;
    if (!track) return;
    this.track = track;
    const query = lyrics.queryFor(track);
    if (this.win && !this.win.isDestroyed()) {
      this.win.webContents.send('lyrics-search-open', query);
      this.win.show();
      this.win.focus();
      return;
    }
    const area = this.underglow.desk.display().workArea;
    const win = this.win = new BrowserWindow({
      width: WIDTH, height: HEIGHT,
      x: Math.round(area.x + (area.width - WIDTH) / 2), y: Math.round(area.y + (area.height - HEIGHT) / 2),
      frame: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true,
      alwaysOnTop: true, show: false, title: 'Which song is this?', backgroundColor: '#141418',
      webPreferences: { preload: this.underglow.preload, sandbox: true, contextIsolation: true },
    });
    win.once('ready-to-show', () => {
      win.webContents.send('lyrics-search-open', query);
      win.show();
      win.focus();
    });
    win.on('closed', () => { if (this.win === win) { this.win = null; this.track = null; } });
    win.loadURL(this.underglow.pageUrl('lyricsearch/search.html'));
  }

  close() {
    const win = this.win;
    this.win = null;
    if (win && !win.isDestroyed()) win.close();
  }

  owns(event) { return this.win && event.sender === this.win.webContents; }

  answers() {
    ipcMain.on('desk-search-lyrics', () => this.open());
    ipcMain.handle('lyrics-search', async (event, text) => {
      if (!this.owns(event) || !this.track) return [];
      try {
        return text == null ? await lyrics.candidates(this.track) : await lyrics.search(text);
      } catch (error) {
        console.warn('[lyrics search]', error.message);
        return null;   // the page keeps the list it has
      }
    });
    ipcMain.on('lyrics-search-pick', (event, url) => {
      if (!this.owns(event)) return;
      const track = this.track;
      this.close();
      if (lyrics.choose(track, url)) { this.underglow.desk.send('desk-lyrics-again'); this.underglow.cornerLyrics?.again(); }
    });
    ipcMain.on('lyrics-search-close', (event) => { if (this.owns(event)) this.close(); });
  }
}

module.exports = { LyricSearch };
