const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { PassThrough } = require('stream');
const { ClaudeChat, findClaude } = require('../src/main/claudechat');
const { linkOf } = require('../src/main/claude');

/** A chat whose Claude Code is this test: `runs` holds each start's arguments, what it was told, and `say`. */
function chatOf() {
  const runs = [];
  const start = (program, args, options) => {
    const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough(), stdin: new PassThrough(), kill() { run.isOver = true; }, unref() {} });
    const run = { program, args, options, child, told: [], say: async (...parts) => { for (const p of parts) child.stdout.write(`${JSON.stringify(p)}\n`); await new Promise((r) => setTimeout(r, 15)); } };
    child.stdin.on('data', (d) => run.told.push(...String(d).trim().split('\n').map((l) => JSON.parse(l).message.content)));
    runs.push(run);
    return child;
  };
  return { runs, chat: new ClaudeChat({ folder: path.join(os.tmpdir(), 'underglow-chat-test'), model: () => 'haiku', start, find: () => 'claude.exe' }) };
}
const text = (t) => ({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: t } } });
const begins = (type, name) => ({ type: 'stream_event', event: { type: 'content_block_start', content_block: { type, name } } });
const after = (args, name) => args[args.indexOf(name) + 1];

test('an answer arrives as it is written, and the talk goes on in the same process', async () => {
  process.env.ANTHROPIC_API_KEY = 'x';
  const { runs, chat } = chatOf();
  let answered = '';
  chat.on('answered', (t) => { answered = t; });
  chat.ask('  how far is the moon ');
  assert.deepStrictEqual([chat.busy, chat.doing], [true, 'Thinking']);
  const [run] = runs;
  await run.say(begins('tool_use', 'WebSearch'));
  assert.strictEqual(chat.doing, 'Searching the web');
  await run.say(begins('text'), text('384,400'), text(' km.'));
  assert.strictEqual(chat.messages[1].text, '384,400 km.');
  await run.say({ type: 'result', subtype: 'success', is_error: false, result: '384,400 km.' });
  assert.deepStrictEqual([chat.busy, answered], [false, '384,400 km.']);
  chat.ask('in miles?');
  assert.strictEqual(runs.length, 1);
  await run.say();
  assert.deepStrictEqual(run.told, ['how far is the moon', 'in miles?']);
  // Only the web, none of the user's settings, and never an account billed by use.
  assert.deepStrictEqual([after(run.args, '--tools'), after(run.args, '--model'), run.args.includes('--safe-mode'), 'ANTHROPIC_API_KEY' in run.options.env], ['WebSearch,WebFetch', 'haiku', true, false]);
  delete process.env.ANTHROPIC_API_KEY;
  chat.end();
});

test('left alone it ends, and the next question picks the conversation up', async () => {
  const { runs, chat } = chatOf();
  chat.ask('a');
  await runs[0].say(text('b'), { type: 'result', subtype: 'success', result: 'b' });
  chat.end();
  chat.ask('c');
  assert.strictEqual(after(runs[1].args, '--resume'), after(runs[0].args, '--session-id'));
  await runs[1].say(text('half'));
  chat.stop();
  assert.deepStrictEqual([chat.busy, runs[1].isOver, chat.messages.at(-1).text], [false, true, 'half']);
  chat.fresh();
  assert.deepStrictEqual(chat.state(), { messages: [], busy: false, doing: null, problem: null });
});

test('signed out: said so, and the question is kept to ask again', async () => {
  const { runs, chat } = chatOf();
  chat.ask('hello');
  await runs[0].say({ type: 'result', subtype: 'success', is_error: true, result: 'Failed to authenticate: OAuth session expired and could not be refreshed' });
  assert.deepStrictEqual([chat.problem, chat.busy, chat.messages.map((m) => m.text)], ['signin', false, ['hello']]);
  chat.again();
  assert.deepStrictEqual([chat.problem, chat.messages.map((m) => m.text), runs.length], [null, ['hello', ''], 2]);
  runs[1].child.emit('exit', 1);
  assert.strictEqual(chat.problem, 'failed');
  chat.find = () => null;
  chat.ask('hello');
  assert.strictEqual(chat.problem, 'missing');
});

test('where Claude Code is', () => {
  const at = path.join('C:\\R', 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
  assert.strictEqual(findClaude({ APPDATA: 'C:\\R', PATH: '' }, (p) => p === at), at);
  assert.strictEqual(findClaude({ PATH: 'relative' }, () => false), null);
});

test('a session’s own link in the Claude app', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'underglow-links-'));
  fs.mkdirSync(path.join(root, 'a', 'b'), { recursive: true });
  fs.writeFileSync(path.join(root, 'a', 'b', 'local_12-ab.json'), JSON.stringify({ sessionId: 'local_12-ab', cliSessionId: '7f28e78f-b3e2' }));
  assert.strictEqual(await linkOf('7f28e78f-b3e2', [root]), 'claude://claude.ai/epitaxy/local_12-ab');
  assert.strictEqual(await linkOf('7f28e78f-0000', [root, path.join(root, 'none')]), null);
  assert.strictEqual(await linkOf('.*......', [root]), null);
  fs.rmSync(root, { recursive: true });
});
