// What Claude Code is doing on this PC, for the notch: read, never written, from the session files it keeps in
// ~/.claude/projects. Taken are a session's name, its folder, branch and pull request, whether it works, has finished or
// waits for an answer, what kind of step it is on and how far its task list is. What was said in it is not kept, shown or
// logged, and nothing is sent anywhere.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');

const LOOK_MS = 3000;
const RECENT_MS = 12 * 3600 * 1000;     // sessions touched since
const SILENT_MS = 10 * 60 * 1000;       // working, but nothing written for so long: it was closed, or a command runs very long
const TAIL = 8 * 1024 * 1024;           // read of a session first seen, and at most at once of one that grew
const TOLD = /"type":\s*"(user|assistant|custom-title|ai-title|pr-link)"/;   // the lines worth taking apart
const ASKS = new Set(['AskUserQuestion', 'ExitPlanMode']);
const ENDS = ['end_turn', 'stop_sequence', 'max_tokens', 'refusal'];
const STEPS = [
  [/^(Bash|PowerShell|Monitor)$|terminal/i, 'Running a command'], [/^(Edit|Write|NotebookEdit|MultiEdit)$/, 'Editing files'], [/^(Read|Glob|Grep|LS)$/, 'Reading files'],
  [/^Web(Search|Fetch)$/, 'Searching the web'], [/^(Agent|Task|Workflow)$/, 'Working with helpers'], [/browser|chrome/i, 'Using the browser'], [/computer-use/i, 'Using the PC'], [/^mcp__(?!ccd_)/, 'Using a connector'],
];

const blank = () => ({ state: null, title: null, cwd: null, branch: null, pr: null, step: null, plan: null, since: null, tokens: null });

/** Its task list after one of the tools that keep it; `plan` is each task's state, in order. */
function planAfter(plan, name, input = {}) {
  const states = (list) => list.map((item) => item?.status);
  if (name === 'TodoWrite' && Array.isArray(input.todos)) return states(input.todos);
  if (name === 'TaskCreate') return plan?.every((s) => s === 'completed') ? ['pending'] : [...(plan || []), 'pending'];
  if (name === 'TaskUpdate') { const at = Number(input.taskId) - 1; return plan && input.status && at in plan ? plan.map((s, i) => (i === at ? input.status : s)) : plan; }
  if (!/update_plan$/.test(name)) return plan;
  if (Array.isArray(input.items)) return states(input.items);
  if (!plan) return plan;
  let next = plan;
  if (input.advance) { next = next.map((s) => (s === 'in_progress' ? 'completed' : s)); const to = next.indexOf('pending'); if (to >= 0) next[to] = 'in_progress'; }
  if (Array.isArray(input.done)) next = next.map((s, i) => (input.done.includes(i + 1) ? 'completed' : s));
  if (input.start) next = next.map((s, i) => (i === input.start - 1 ? 'in_progress' : s));
  return next;
}

/** `session` after more lines of its file; a cut first line and lines of other kinds are passed over. */
function readSession(text, session = blank()) {
  const out = { ...session };
  for (const raw of text.split('\n')) {
    if (!TOLD.test(raw)) continue;
    let line;
    try { line = JSON.parse(raw); } catch { continue; }
    if (line.type === 'custom-title') out.title = line.customTitle || out.title;
    else if (line.type === 'ai-title') out.title = line.aiTitle || out.title;
    else if (line.type === 'pr-link' && /^https:\/\//.test(line.prUrl || '')) out.pr = { url: line.prUrl, number: Number(line.prNumber) || null };
    if (line.isSidechain || (line.type !== 'user' && line.type !== 'assistant')) continue;
    if (line.cwd) out.cwd = line.cwd;
    if (line.gitBranch) out.branch = line.gitBranch === 'HEAD' ? null : line.gitBranch;
    const { message } = line;
    const content = Array.isArray(message?.content) ? message.content : [];
    const at = Date.parse(line.timestamp) || null;
    if (line.type === 'assistant') {
      const tools = content.filter((part) => part.type === 'tool_use');
      const isOver = ENDS.includes(message?.stop_reason);
      const before = out.state;
      out.state = tools.some((part) => ASKS.has(part.name)) ? 'asks' : isOver ? 'done' : 'working';
      if (out.state !== 'working' && out.state !== before) out.since = at;
      for (const { name, input } of tools) {
        out.plan = planAfter(out.plan, name, input);
        const step = STEPS.find(([is]) => is.test(name));
        if (step) [, out.step] = step;
      }
      if (!tools.length) out.step = null;
      const u = message?.usage;
      if (u) out.tokens = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0) || out.tokens;
      continue;
    }
    const first = typeof message?.content === 'string' ? message.content : content.find((part) => part.type === 'text')?.text;
    const isStopped = String(first || '').startsWith('[Request interrupted');
    const isAnswer = content.some((part) => part.type === 'tool_result');
    if (isStopped) { out.state = 'idle'; out.since = at; continue; }
    if (out.state !== 'working') { out.since = at; if (!isAnswer) out.plan = null; }   // a turn begins, or its question was answered
    out.state = 'working';
    if (!isAnswer) out.step = null;
  }
  return out;
}

const nameOf = (session) => session.title || folderOf(session) || 'Claude Code';
/** The folder's name; the ones the Claude app makes for a session without a project have none worth showing. */
function folderOf({ cwd }) { const name = cwd ? path.win32.basename(cwd) : null; return name && !/^scratch-\d{4}-\d\d-\d\d/.test(name) ? name : null; }

class ClaudeSessions extends EventEmitter {
  constructor(folder = path.join(os.homedir(), '.claude', 'projects')) {
    super();
    this.folder = folder;
    this.known = new Map();   // file → { size, at, read: how far, session }
    this.list = [];
    this.timer = null;
    this.looking = false;
  }

  start() { if (!this.timer) { this.timer = setInterval(() => this.look(), LOOK_MS); this.look(); } }
  stop() { clearInterval(this.timer); this.timer = null; this.known.clear(); this.list = []; }

  async look() {
    if (this.looking) return;
    this.looking = true;
    try { await this.read(); } catch { /* Claude Code isn't here */ } finally { this.looking = false; }
  }

  async read(now = Date.now()) {
    const seen = new Set();
    for (const project of await fs.promises.readdir(this.folder, { withFileTypes: true })) {
      if (!project.isDirectory() || this.passOver?.(project.name)) continue;
      const folder = path.join(this.folder, project.name);
      for (const name of await fs.promises.readdir(folder)) {
        if (!name.endsWith('.jsonl')) continue;
        const file = path.join(folder, name);
        const stat = await fs.promises.stat(file).catch(() => null);
        if (!stat || now - stat.mtimeMs > RECENT_MS) continue;
        seen.add(file);
        const old = this.known.get(file);
        if (old?.size === stat.size && old.at === stat.mtimeMs) continue;
        const { text, end } = await partOf(file, old && old.read <= stat.size ? old.read : 0, stat.size);
        const session = readSession(text, old?.session);
        this.known.set(file, { size: stat.size, at: stat.mtimeMs, read: end, session });
        // Told only of what changes while Underglow looks, not of how things were when it began.
        if (old && old.session.state !== session.state && (session.state === 'done' || session.state === 'asks')) this.emit('news', { id: name.slice(0, -6), state: session.state, title: nameOf(session) });
      }
    }
    for (const file of [...this.known.keys()]) if (!seen.has(file)) this.known.delete(file);
    const rank = { asks: 0, working: 1 };
    const list = [...this.known].filter(([, k]) => k.session.state).map(([file, { at, session: s }]) => {
      const state = s.state === 'working' && now - at > SILENT_MS ? 'idle' : s.state;
      const isBusy = state === 'working' || state === 'asks';
      return {
        id: path.basename(file, '.jsonl'), title: nameOf(s), folder: folderOf(s), cwd: s.cwd, branch: s.branch, pr: s.pr, tokens: s.tokens, at, state, since: s.since || at,
        step: state === 'working' ? s.step : null, plan: isBusy && s.plan?.length ? { done: s.plan.filter((p) => p === 'completed').length, all: s.plan.length } : null,
      };
    }).sort((a, b) => (rank[a.state] ?? 2) - (rank[b.state] ?? 2) || b.at - a.at).slice(0, 12);
    if (JSON.stringify(list) !== JSON.stringify(this.list)) { this.list = list; this.emit('change', list); }
  }

  /** The folders worked in lately, the latest first. */
  folders() { return [...new Set([...this.list].sort((a, b) => b.at - a.at).filter((s) => s.cwd && s.folder).map((s) => s.cwd))]; }
}

/** The file's whole lines from `from`, or its last TAIL bytes; and how far that came. */
async function partOf(file, from, size) {
  const handle = await fs.promises.open(file, 'r');
  try {
    const start = Math.max(from, size - TAIL, 0);
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(size - start), 0, size - start, start);
    const last = buffer.lastIndexOf(10, bytesRead - 1) + 1;   // a line still being written waits for its end
    return { text: buffer.toString('utf8', 0, last), end: start + last };
  } finally { await handle.close(); }
}

// ---- the Claude app ----

const MOST = 14000;   // a link's prompt is cut there
/** The Claude app's own links (support.claude.com, "Open Claude Desktop with a link"): the prompt is filled in, not sent. */
function claudeLink(kind, prompt = '', folder = null) {
  const parts = [];
  const text = String(prompt || '').trim().slice(0, MOST);
  if (text) parts.push(`q=${encodeURIComponent(text)}`);
  if (kind === 'code' && folder) parts.push(`folder=${encodeURIComponent(folder)}`);
  return `claude://${kind === 'code' ? 'code/new' : 'claude.ai/new'}${parts.length ? `?${parts.join('&')}` : ''}`;
}

/** The Claude app's link to one of its Code sessions, or null: the app keeps a file per session, named by its own id, with
 *  Claude Code's id inside. Only that id is looked for. */
async function linkOf(id, roots = appFolders()) {
  if (!/^[\w-]{8,64}$/.test(id)) return null;
  const has = new RegExp(`"cliSessionId"\\s*:\\s*"${id}"`);
  for (const root of roots) {
    const files = await fs.promises.readdir(root, { recursive: true }).catch(() => []);
    for (const file of files.filter((f) => /(^|[\\/])local_[\w-]+\.json$/.test(f))) {
      const text = await fs.promises.readFile(path.join(root, file), 'utf8').catch(() => '');
      if (has.test(text)) return `claude://claude.ai/epitaxy/${path.basename(file, '.json')}`;
    }
  }
  return null;
}
function appFolders() {
  const { APPDATA, LOCALAPPDATA } = process.env, inside = ['Claude', 'claude-code-sessions'];
  let packages = [];
  try { packages = fs.readdirSync(path.join(LOCALAPPDATA, 'Packages')).filter((n) => /^Claude_/.test(n)).map((n) => path.join(LOCALAPPDATA, 'Packages', n, 'LocalCache', 'Roaming', ...inside)); } catch { /* not from the Store */ }
  return [...(APPDATA ? [path.join(APPDATA, ...inside)] : []), ...packages];
}

module.exports = { ClaudeSessions, readSession, claudeLink, linkOf };
