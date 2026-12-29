const test = require('node:test');
const assert = require('node:assert');
const Module = require('module');
const path = require('path');

// Electron stands in: only what the notch touches as it is made and as the pointer moves.
const load = Module._load;
const pointer = { x: 0, y: 0 };
Module._load = function (name, ...rest) {
  if (name !== 'electron') return load.call(this, name, ...rest);
  return {
    app: { getPath: () => path.join(__dirname, 'nowhere') }, ipcMain: { handle() {}, on() {} }, nativeImage: {}, dialog: {}, shell: {},
    screen: { on() {}, getCursorScreenPoint: () => pointer }, BrowserWindow: class {},
  };
};
const { Notch, keptOf } = require('../src/main/notch');
const { readSession, claudeLink } = require('../src/main/claude');
Module._load = load;

const lines = (...parts) => parts.map((p) => JSON.stringify(p)).join('\n');
const said = (stop, content = []) => ({ type: 'assistant', cwd: 'C:\\work\\shop', message: { stop_reason: stop, content } });

test('a Claude session: working, done, asking, interrupted', () => {
  assert.strictEqual(readSession(lines(said('tool_use', [{ type: 'tool_use', name: 'Bash' }]))).state, 'working');
  assert.strictEqual(readSession(lines(said('end_turn'))).state, 'done');
  assert.strictEqual(readSession(lines(said('tool_use', [{ type: 'tool_use', name: 'AskUserQuestion' }]))).state, 'asks');
  assert.strictEqual(readSession(lines(said('end_turn'), { type: 'user', message: { content: 'more' } })).state, 'working');
  assert.strictEqual(readSession(lines({ type: 'user', message: { content: [{ type: 'text', text: '[Request interrupted by user]' }] } })).state, 'idle');
});

test('a Claude session: its latest name, its folder, helpers and cut lines passed over', () => {
  const text = `ut line"}\n${lines({ type: 'ai-title', aiTitle: 'Old' }, said('end_turn'), { type: 'ai-title', aiTitle: 'New' }, { ...said('tool_use'), isSidechain: true })}\n`;
  const { state, title, cwd } = readSession(text);
  assert.deepStrictEqual({ state, title, cwd }, { state: 'done', title: 'New', cwd: 'C:\\work\\shop' });
});

test('a Claude session followed as its file grows: step, task list, since when', () => {
  const use = (name, input) => said('tool_use', [{ type: 'tool_use', name, input }]);
  const asked = { type: 'user', timestamp: '2026-12-29T10:00:00Z', message: { content: 'please' } };
  const result = { type: 'user', timestamp: '2026-12-29T10:05:00Z', message: { content: [{ type: 'tool_result' }] } };
  const items = ['in_progress', 'pending', 'pending', 'pending'].map((status) => ({ content: 'x', status }));
  let s = readSession(lines(asked, use('mcp__ccd_turn__update_plan', { items }), use('Bash'), result));
  assert.deepStrictEqual([s.state, s.step, s.since], ['working', 'Running a command', Date.parse(asked.timestamp)]);
  s = readSession(lines(use('mcp__ccd_turn__update_plan', { advance: true }), use('Edit')), s);
  assert.deepStrictEqual([s.step, ...s.plan], ['Editing files', 'completed', 'in_progress', 'pending', 'pending']);
  s = readSession(lines(use('mcp__ccd_turn__update_plan', { done: [2, 3], start: 4 }), { type: 'pr-link', prNumber: 7, prUrl: 'https://github.com/a/b/pull/7' }), s);
  assert.deepStrictEqual([...s.plan, s.pr.number], ['completed', 'completed', 'completed', 'in_progress', 7]);
  s = readSession(lines(said('end_turn'), asked), s);
  assert.deepStrictEqual([s.state, s.plan, s.step], ['working', null, null]);
  s = readSession(lines(use('TaskCreate', {}), use('TaskCreate', {}), use('TaskUpdate', { taskId: '1', status: 'completed' })), s);
  assert.deepStrictEqual(s.plan, ['completed', 'pending']);
});

test('links into the Claude app', () => {
  assert.strictEqual(claudeLink('chat'), 'claude://claude.ai/new');
  assert.strictEqual(claudeLink('chat', ' a & b? ', 'C:\\x'), 'claude://claude.ai/new?q=a%20%26%20b%3F');
  assert.strictEqual(claudeLink('code', 'fix', 'C:\\my work'), 'claude://code/new?q=fix&folder=C%3A%5Cmy%20work');
});

test('notes and shelf: whatever the file holds', () => {
  assert.deepStrictEqual(keptOf(null), { shelf: [], todos: [], note: '' });
  const kept = keptOf({ shelf: ['C:\\a.txt', 'b.txt', 3], todos: [{ id: 5, text: 'x', done: 1 }, { text: '' }, null], note: 7 });
  assert.deepStrictEqual(kept, { shelf: ['C:\\a.txt'], todos: [{ id: 5, text: 'x', done: true }], note: '' });
});

test('the pointer: opens when it rests there, not when it passes; closes once it is well away; stays while writing', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'] });
  const notch = new Notch({ panels: { handle() {} }, settings: { get: () => ({ notch: { openOn: 'hover', size: 0.4 } }) }, ownWidgets: [], desk: { display: () => ({ bounds: { x: 0, y: 0, width: 1000, height: 600 } }) } });
  let through = true;
  notch.win = { isDestroyed: () => false, getBounds: () => ({ x: 100, y: 0, width: 760, height: 380 }), setBounds() {}, setIgnoreMouseEvents: (on) => { through = on; }, moveTop() {}, setFocusable() {}, focus() {}, setAlwaysOnTop() {}, webContents: { send() {} } };
  notch.hearSound = () => {};
  notch.shape = { x: 320, y: 0, width: 120, height: 28 };
  const rest = (x, y, ms) => { Object.assign(pointer, { x, y }); for (let i = 0; i <= ms; i += 40) { notch.feelPointer(); t.mock.timers.tick(40); } };
  rest(480, 200, 400); assert.ok(!notch.open && through);
  rest(480, 10, 40); rest(480, 200, 80); assert.ok(!notch.open);
  rest(480, 10, 200); assert.ok(notch.open && !through);
  notch.shape = { x: 42, y: 0, width: 676, height: 186 };
  rest(480, 195, 600); assert.ok(notch.open, 'just outside');
  notch.keys(true); rest(480, 350, 600); assert.ok(notch.open, 'writing');
  notch.keys(false); rest(480, 350, 600); assert.ok(!notch.open && through);
});
