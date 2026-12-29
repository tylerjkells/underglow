const test = require('node:test');
const assert = require('node:assert');
const { movedOn, readAgain } = require('../src/main/queueorder');

const isSame = (a, b) => a.title === b.title;
const songs = (...titles) => titles.map((title) => ({ id: title, title, cover: null }));
const titles = (list) => list.map((s) => s.title).join('');

test('the next song playing moves the list on', () => assert.equal(titles(movedOn(songs('a', 'b', 'c'), { title: 'b' }, isSame)), 'bc'));
test('a song further down passes over the ones before it', () => assert.equal(titles(movedOn(songs('a', 'b', 'c', 'd'), { title: 'd' }, isSame)), 'd'));
test('a song from elsewhere is no part of the queue', () => assert.equal(movedOn(songs('a', 'b'), { title: 'x' }, isSame), null));
test('a new reading keeps the covers found', () => {
  const old = songs('a', 'b', 'c'); old[1].cover = 'cover-b';
  const list = readAgain(old, songs('a')[0], songs('n', 'b', 'c'), isSame);
  assert.equal(titles(list), 'anbc');
  assert.equal(list[2].cover, 'cover-b');
});
test('songs known past the end of the reading stay, unless the queue changed', () => {
  assert.equal(titles(readAgain(songs('a', 'b', 'c', 'd'), songs('a')[0], songs('b', 'c'), isSame)), 'abcd');
  assert.equal(titles(readAgain(songs('a', 'b', 'c', 'd'), songs('a')[0], songs('b', 'x'), isSame)), 'abx');
  assert.equal(titles(readAgain(songs('a', 'b', 'c'), songs('a')[0], [], isSame)), 'a');
});
test('another song playing starts the list over', () => assert.equal(titles(readAgain(songs('a', 'b'), songs('z')[0], songs('y'), isSame)), 'zy'));
