// A chat with Claude in the notch. Claude Code, as the user installed it and signed in to it, does the talking: it is run
// without a window (claude -p) on the user's own plan, with none of their projects, files, connectors or settings, and may
// only look things up on the web. Its words arrive as they are written. It ends when left alone, and picks the same
// conversation up again with the next question.
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');

const IDLE_MS = 10 * 60 * 1000;
const LONGEST = 20000;
const TOOLS = 'WebSearch,WebFetch';
const MODELS = ['haiku', 'sonnet', 'opus'];
const PROMPT = 'You are Claude, answering in a small chat box at the top of the user\'s screen. Be warm, direct and brief: a few sentences unless more is asked for. Light Markdown (bold, lists, code) is shown; tables and images are not. Search the web when the answer may have changed lately. You cannot see or change anything on this computer.';
const GONE = /no conversation found/i;
const SIGNED_OUT = /authenticat|not logged in|log ?in|oauth|invalid api key|\b401\b/i;

/** Where Claude Code is, or null. */
function findClaude(env = process.env, exists = fs.existsSync) {
  const places = [
    path.join(os.homedir(), '.local', 'bin', 'claude.exe'),
    env.APPDATA && path.join(env.APPDATA, 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'),
    ...String(env.PATH || env.Path || '').split(path.delimiter).filter((p) => path.isAbsolute(p)).map((p) => path.join(p, 'claude.exe')),
  ];
  return places.find((p) => p && exists(p)) || null;
}

class ClaudeChat extends EventEmitter {
  /** `folder`: an empty one to run in; `model()`: which to ask. */
  constructor({ folder, model, start = spawn, find = findClaude }) {
    super();
    Object.assign(this, { folder, model, startProcess: start, find, child: null, isKnown: false, id: null });
    this.fresh();
  }

  fresh() {
    this.end();
    Object.assign(this, { messages: [], busy: false, doing: null, problem: null, id: crypto.randomUUID(), isKnown: false });
    this.emit('change');
  }

  state() { return { messages: this.messages, busy: this.busy, doing: this.doing, problem: this.problem }; }

  ask(words) {
    const text = String(words || '').trim().slice(0, LONGEST);
    if (!text || this.busy) return;
    if (this.problem) this.messages = this.messages.filter((m) => !m.isLost);
    this.messages = [...this.messages, { role: 'user', text }, { role: 'claude', text: '' }];
    Object.assign(this, { busy: true, doing: 'Thinking', problem: null });
    this.emit('change');
    if (this.child && this.asked !== this.modelNow()) this.end();   // another was chosen: it goes on with the same conversation
    if (!this.child && !this.begin()) return;
    clearTimeout(this.idle);
    this.child.stdin.write(`${JSON.stringify({ type: 'user', message: { role: 'user', content: text } })}\n`);
  }

  modelNow() { return MODELS.includes(this.model()) ? this.model() : 'sonnet'; }

  begin() {
    const program = this.find();
    if (!program) { this.fail('missing'); return false; }
    const model = this.asked = this.modelNow();
    const env = { ...process.env };
    for (const name of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN']) delete env[name];   // the user's plan, never an account billed by use
    fs.mkdirSync(this.folder, { recursive: true });
    const child = this.child = this.startProcess(program, [
      '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
      '--safe-mode', '--strict-mcp-config', '--tools', TOOLS, '--allowed-tools', TOOLS, '--model', model,
      '--system-prompt', `${PROMPT} Today is ${new Date().toDateString()}.`, this.isKnown ? '--resume' : '--session-id', this.id,
    ], { cwd: this.folder, env, windowsHide: true });
    readline.createInterface({ input: child.stdout }).on('line', (line) => { if (this.child === child) { let m; try { m = JSON.parse(line); } catch { return; } this.heard(m); } });
    let said = '';
    child.stderr.on('data', (data) => { said = `${said}${data}`.slice(-2000); });
    child.stdin.on('error', () => {});
    child.on('error', () => { if (this.child === child) { this.child = null; this.fail('failed'); } });
    child.on('exit', () => { if (this.child !== child) return; this.child = null; if (GONE.test(said)) this.isKnown = false; if (this.busy) this.fail(SIGNED_OUT.test(said) ? 'signin' : 'failed'); });
    return true;
  }

  last(change) {
    const at = this.messages.length - 1;
    this.messages = [...this.messages.slice(0, at), { ...this.messages[at], ...change }];
  }

  heard(m) {
    if (!this.busy) return;
    if (m.type === 'stream_event') {
      const { event } = m;
      const now = this.messages.at(-1).text;
      if (event?.type === 'content_block_start' && event.content_block?.type === 'text' && now) this.last({ text: `${now.trimEnd()}\n\n` });   // more, after a search
      else if (event?.type === 'content_block_start' && /tool_use/.test(event.content_block?.type || '')) this.doing = /fetch/i.test(event.content_block.name || '') ? 'Reading a page' : 'Searching the web';
      else if (event?.delta?.type === 'text_delta') { this.doing = null; this.last({ text: now + event.delta.text }); } else return;
      this.emit('change');
    } else if (m.type === 'result') {
      if (GONE.test(`${m.result || ''} ${m.errors || ''}`)) this.isKnown = false;
      if (m.is_error || (m.subtype && m.subtype !== 'success')) { this.fail(SIGNED_OUT.test(m.result || '') ? 'signin' : /limit/i.test(m.result || '') ? 'limit' : 'failed'); return; }
      if (!this.messages.at(-1).text.trim()) this.last({ text: String(m.result || '') });
      Object.assign(this, { busy: false, doing: null, isKnown: true });
      this.rest();
      this.emit('change');
      this.emit('answered', this.messages.at(-1).text);
    }
  }

  /** The question stays to be asked again; an answer begun stays too. */
  fail(problem) {
    this.end();
    const isEmpty = this.messages.at(-1)?.role === 'claude' && !this.messages.at(-1).text;
    if (isEmpty) this.messages = this.messages.slice(0, -1).map((m, i, all) => (i === all.length - 1 ? { ...m, isLost: true } : m));
    Object.assign(this, { busy: false, doing: null, problem });
    // A conversation it never heard of can't be picked up.
    if (!this.isKnown) this.id = crypto.randomUUID();
    this.emit('change');
  }

  again() { const lost = this.messages.findLast((m) => m.role === 'user'); if (lost && this.problem) this.ask(lost.text); }

  stop() {
    if (!this.busy) return;
    this.end();
    const { text } = this.messages.at(-1);
    if (!text) this.messages = this.messages.slice(0, -1);
    Object.assign(this, { busy: false, doing: null, isKnown: this.isKnown || Boolean(text) });   // once it answers, it has kept the question
    if (!this.isKnown) this.id = crypto.randomUUID();
    this.emit('change');
  }

  rest() { clearTimeout(this.idle); this.idle = setTimeout(() => this.end(), IDLE_MS); this.idle.unref?.(); }

  end() {
    clearTimeout(this.idle);
    const { child } = this;
    this.child = null;
    if (child) { try { child.stdin.end(); child.kill(); } catch { /* ended */ } }
  }

  /** Claude Code's own sign-in, in a window of its own: it opens the browser. */
  signIn() {
    const program = this.find();
    if (program) this.startProcess('cmd.exe', ['/d', '/c', 'start', 'Sign in to Claude', program, 'auth', 'login'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  }
}

module.exports = { ClaudeChat, findClaude };
