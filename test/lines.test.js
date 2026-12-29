const test = require('node:test');
const assert = require('node:assert');
const net = require('net');
const { spawn } = require('child_process');
const { readLines, writeLine, openChild } = require('../src/main/lines');
const { Helper } = require('../src/main/helper');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** What reached Node's last resort while `during` ran: in Underglow, an error dialog. */
async function uncaught(during) {
  const seen = [];
  const hear = (error) => seen.push(error.code || error.message);
  const others = process.listeners('uncaughtException');
  process.removeAllListeners('uncaughtException');
  process.on('uncaughtException', hear);
  try { await during(); await wait(150); } finally { process.removeListener('uncaughtException', hear); for (const other of others) process.on('uncaughtException', other); }
  return seen;
}
const pipeName = () => (process.platform === 'win32' ? `\\\\.\\pipe\\underglow-test-${process.pid}-${Math.random()}` : `/tmp/underglow-test-${process.pid}-${Math.random()}`);

test('a pipe closed under a late message brings no error', async () => {
  assert.deepStrictEqual(await uncaught(() => new Promise((resolve) => {
    const name = pipeName();
    const server = net.createServer((socket) => {
      readLines(socket, () => {});
      assert.strictEqual(writeLine(socket, 'one'), true);
      socket.end();
      assert.strictEqual(writeLine(socket, 'late'), false);
      socket.write('later still\n');   // even one that slips by
      server.close();
      resolve();
    }).listen(name, () => net.connect(name).on('error', () => {}));
  })), []);
});

test('a process that ended with much still to be told brings no error', async () => {
  assert.deepStrictEqual(await uncaught(async () => {
    const child = spawn(process.execPath, ['-e', 'console.log("up")']);
    await new Promise((resolve) => openChild(child, resolve));
    for (let i = 0; i < 200; i++) writeLine(child.stdin, 'x'.repeat(20000));
    await new Promise((resolve) => child.on('close', resolve));
    assert.strictEqual(writeLine(child.stdin, 'late'), false);
  }), []);
});

test('nothing to write to is no error either', () => { assert.strictEqual(writeLine(null, 'x'), false); });

test('once Underglow closes, no helper is started for a late question', async () => {
  Helper.closing();
  const helper = new Helper('test', 'none.ps1');
  assert.deepStrictEqual(await helper.ask({ do: 'x' }), { ok: false, error: 'closing' });
  helper.write('x');
  assert.strictEqual(helper.child, null);
});
