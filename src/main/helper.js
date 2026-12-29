// One of iBaila's PowerShell helpers (src/helpers/*.ps1), kept running: JSON lines in, JSON lines out. A question
// carries a `seq` and its answer echoes it. Started on the first question; a helper that ends is started again on the
// next one.
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const { openChild, writeLine } = require('./lines');

let isClosing = false;

class Helper extends EventEmitter {
  /** Underglow closes: none is started any more, whatever still asks. */
  static closing() { isClosing = true; }

  constructor(name, script, args = []) {
    super();
    this.name = name;
    this.script = script;
    this.args = args;
    this.child = null;
    this.seq = 0;
    this.waiting = new Map();   // seq → { resolve, timer }
  }

  start() {
    if (this.child || isClosing) return;
    const child = this.child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', this.script, ...this.args], {
      windowsHide: true,
    });
    openChild(child, (text) => {
      let line;
      try { line = JSON.parse(text); } catch { return; }
      const waiter = line.seq != null && this.waiting.get(line.seq);
      if (waiter) { this.waiting.delete(line.seq); clearTimeout(waiter.timer); waiter.resolve(line); return; }
      if (this.child === child) this.emit('line', line);   // told to stop: its last answers count, its news don't
    });
    child.stderr.on('data', (data) => console.warn(`[${this.name}]`, String(data).trim()));
    child.on('exit', (code) => {
      if (this.child === child) this.child = null;
      for (const [seq, waiter] of this.waiting) { clearTimeout(waiter.timer); waiter.resolve({ ok: false, error: `helper ended (${code})` }); this.waiting.delete(seq); }
      this.emit('ended', code);
    });
  }

  /** Sends a command and waits for its answer, at most `timeoutMs`. Never rejects: a failure is an answer too. */
  ask(command, timeoutMs = 15000) {
    this.start();
    if (!this.child) return Promise.resolve({ ok: false, error: 'closing' });
    const seq = ++this.seq;
    return new Promise((resolve) => {
      const timer = setTimeout(() => { this.waiting.delete(seq); resolve({ ok: false, error: 'timed out' }); }, timeoutMs);
      this.waiting.set(seq, { resolve, timer });
      this.write(JSON.stringify({ seq, ...command }));
    });
  }

  write(text) {
    this.start();
    writeLine(this.child?.stdin, text);
  }

  stop() {
    const child = this.child;
    this.child = null;
    if (child) { child.stdin.end(); setTimeout(() => child.kill(), 500); }
  }
}

module.exports = { Helper };
