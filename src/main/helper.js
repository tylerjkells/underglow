// One of iBaila's PowerShell helpers (src/helpers/*.ps1), kept running: JSON lines in, JSON lines out. A question
// carries a `seq` and its answer echoes it. Started on the first question; a helper that ends is started again on the
// next one.
const { spawn } = require('child_process');
const readline = require('readline');
const { EventEmitter } = require('events');

class Helper extends EventEmitter {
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
    if (this.child) return;
    const child = this.child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', this.script, ...this.args], {
      windowsHide: true,
    });
    readline.createInterface({ input: child.stdout }).on('line', (text) => {
      let line;
      try { line = JSON.parse(text); } catch { return; }
      const waiter = line.seq != null && this.waiting.get(line.seq);
      if (waiter) { this.waiting.delete(line.seq); clearTimeout(waiter.timer); waiter.resolve(line); return; }
      this.emit('line', line);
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
    const seq = ++this.seq;
    return new Promise((resolve) => {
      const timer = setTimeout(() => { this.waiting.delete(seq); resolve({ ok: false, error: 'timed out' }); }, timeoutMs);
      this.waiting.set(seq, { resolve, timer });
      this.write(JSON.stringify({ seq, ...command }));
    });
  }

  write(text) {
    this.start();
    if (this.child?.stdin.writable) this.child.stdin.write(`${text}\n`);
  }

  stop() {
    const child = this.child;
    this.child = null;
    if (child) { child.stdin.end(); setTimeout(() => child.kill(), 500); }
  }
}

module.exports = { Helper };
