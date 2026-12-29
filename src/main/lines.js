// Lines of text between Underglow and the processes it runs, over pipes. The other side can end at any moment, a write
// then fails a little later, and an error no one listens for stops the whole app with a dialog. Node's line reader hands
// its stream's errors on, so it needs a listener of its own. Whoever starts a process sees to its exit: that is
// where an end is noticed, not here.
const readline = require('readline');

const ignore = () => {};

/** Each line that comes, till the stream ends. */
function readLines(stream, onLine) {
  stream.on('error', ignore);
  return readline.createInterface({ input: stream }).on('error', ignore).on('line', onLine);
}

/** A line sent, if the stream still takes any. */
function writeLine(stream, text) {
  if (!stream || stream.destroyed || stream.writableEnded) return false;
  stream.write(`${text}\n`);
  return true;
}

/** A child process's input and output, safe to lose. */
function openChild(child, onLine) {
  child.stdin.on('error', ignore);
  child.stderr?.on('error', ignore);
  return readLines(child.stdout, onLine);
}

module.exports = { readLines, writeLine, openChild };
