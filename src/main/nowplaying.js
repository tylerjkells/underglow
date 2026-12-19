// What Windows says is playing (Spotify, Apple Music, a browser tab...), from iBaila's helper (helpers/smtc.ps1): it
// prints one JSON line whenever something changes, and the artwork once per song. Events: 'playing' (bool),
// 'song' ({ title, artist }), 'artwork' (a data: URL, or null).
const { spawn } = require('child_process');
const readline = require('readline');
const { EventEmitter } = require('events');

// A new song's artwork can come a moment after its title; until then the old colors stay, then they go.
const ARTWORK_GRACE_MS = 2500;

class NowPlaying extends EventEmitter {
  constructor(script) {
    super();
    this.script = script;
    this.state = { playing: false, title: '', artist: '', artwork: null };
    this.song = null;          // the helper's last word on the song, with `at`, when it was said
    this.energySaver = false;
    this.child = null;
    this.stopped = false;
    this.artworkTimer = null;
    this.owner = null;         // Underglow's own player (the user's songs): while it holds, it says what plays, not Windows
    this.outside = null;       // the helper's last song line, kept while the owner holds
    this.preferLine = '';
  }

  start() {
    this.stopped = false;
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', this.script], {
      windowsHide: true,
    });
    this.child = child;
    readline.createInterface({ input: child.stdout }).on('line', (text) => this.read(text));
    child.stderr.on('data', (data) => console.warn('[now playing]', String(data).trim()));
    child.on('exit', (code) => {
      if (this.child === child) this.child = null;
      if (this.stopped) return;
      console.warn(`[now playing] helper exited (${code}); starting it again`);
      setTimeout(() => this.start(), 2000);
    });
    // A new helper knows nothing of what it was told: told again.
    setImmediate(() => this.emit('started'));
  }

  read(text) {
    let line;
    try { line = JSON.parse(text); } catch { return; }
    this.emit('line', line);
    // The helper's news besides the song: an app filling a display, Energy saver, the desktop in front.
    if ('fullscreen' in line) { this.emit('fullscreen', line.fullscreen || []); return; }
    if ('energySaver' in line) { this.energySaver = Boolean(line.energySaver); this.emit('energySaver', this.energySaver); return; }
    if ('cover' in line) { this.emit('cover', line.cover || []); return; }
    if ('desktopFront' in line) { this.emit('desktopFront', Boolean(line.desktopFront)); return; }
    if (!line.none && typeof line.title !== 'string') return;
    // Another app starting to play takes over from Underglow's own songs; till then the rest of Windows' news waits.
    const wasPlaying = Boolean(this.outside?.playing) && this.outside.app === line.app;
    this.outside = line.none ? null : line;
    if (this.owner?.holding) {
      if (line.playing && !wasPlaying && !this.owner.isOwn(line.app)) this.owner.outsideStarted();
      if (this.owner.holding) return;
    }
    this.take(line);
  }

  /** A line from Underglow's own player, in the helper's words. */
  fromOwner(line) { this.take(line); }

  /** The helper says everything again, artwork too (after Underglow's own player let go). */
  resync() { this.command(this.preferLine || 'prefer'); }

  take(line) {
    if (line.none) { this.song = null; this.update({ playing: false }); this.emit('heard', null); return; }

    // Everything the helper said about the song, for the desktop's pages: the place in it is kept with when it was.
    const { thumb, thumbType, changed, ...song } = line;
    this.song = { ...song, at: Date.now() };
    const next = { playing: Boolean(line.playing), title: line.title, artist: line.artist || '' };
    if (line.thumb) {
      clearTimeout(this.artworkTimer);
      next.artwork = `data:${line.thumbType || 'image/jpeg'};base64,${line.thumb}`;
    } else if (line.changed) {
      clearTimeout(this.artworkTimer);
      this.artworkTimer = setTimeout(() => this.update({ artwork: null }), ARTWORK_GRACE_MS);
    }
    this.update(next);
    this.emit('heard', this.song);
  }

  /** A cover found elsewhere, for a song whose player gave Windows none; taken only while that song still plays
   *  without one. */
  fallbackArtwork(key, dataUrl) {
    if (dataUrl && !this.state.artwork && this.songKey() === key) this.update({ artwork: dataUrl });
  }

  songKey() {
    return this.song ? `${this.song.title}|${this.song.artist}|${this.song.album}` : '';
  }

  update(next) {
    const before = this.state;
    this.state = { ...before, ...next };
    if (this.state.playing !== before.playing) this.emit('playing', this.state.playing);
    if (this.state.title !== before.title || this.state.artist !== before.artist) this.emit('song', this.state);
    if (this.state.artwork !== before.artwork) this.emit('artwork', this.state.artwork);
  }

  /** Commands the helper takes, one per line: toggle, play, pause, next, previous, seek <seconds>... */
  command(text) {
    if (text.startsWith('prefer')) this.preferLine = text;
    if (this.owner?.holding && this.owner.command(text)) return;
    if (this.child?.stdin.writable) this.child.stdin.write(`${text}\n`);
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.artworkTimer);
    if (this.child) { this.child.stdin.end(); this.child.kill(); this.child = null; }
  }
}

module.exports = { NowPlaying };
