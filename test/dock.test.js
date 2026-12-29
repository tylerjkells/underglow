const test = require('node:test');
const assert = require('node:assert');
const Module = require('module');
const load = Module._load;
Module._load = function (name, ...rest) { return name === 'electron' ? { ipcMain: { on() {} },} : load.call(this, name, ...rest); };
const { belongs, appOf } = require('../src/main/shell');
const { dockItems, clickOf } = require('../src/main/dock');
const { appsToShow, favoritesOf, nameOf, Launchpad } = require('../src/main/launchpad');
Module._load = load;

const spotify = { id: 'C:\\S\\Spotify.exe', name: 'Spotify', target: 'C:\\S\\Spotify.exe', args: '' };
const discord = { id: 'com.squirrel.Discord.Discord', name: 'Discord', target: 'C:\\D\\Update.exe', args: '--processStart Discord.exe' };
const brave = { id: 'Brave', name: 'Brave', target: 'C:\\B\\brave.exe', args: '--source-shortcut-location=start-menu' };
const web = { id: 'Brave._crx_abc', name: 'TikTok', target: 'C:\\B\\chrome_proxy.exe', args: '--app-id=abc' };
const explorer = { id: 'Microsoft.Windows.Explorer', name: 'File Explorer', target: '::{52205FD8}' };
const apps = [web, spotify, discord, brave, explorer];
const win = (id, path, app = '', more = {}) => ({ id, path, app, title: `w${id}`, min: false, ...more });

test('whose window it is', () => {
  assert.strictEqual(appOf(win(1, 'c:\\s\\spotify.exe'), apps), spotify);
  assert.strictEqual(appOf(win(1, 'C:\\D\\app-1.0.9\\Discord.exe'), apps), discord);
  assert.strictEqual(appOf(win(1, 'C:\\Windows\\explorer.exe'), apps), explorer);
  assert.strictEqual(appOf(win(1, 'C:\\B\\brave.exe', 'Brave._crx_abc'), apps), web, 'a web app, not its browser');
  assert.strictEqual(appOf(win(1, 'C:\\B\\brave.exe', 'Brave'), apps), brave);
  assert.strictEqual(appOf(win(1, 'C:\\x\\bambu-studio.exe'), apps).name, 'Bambu-studio');
  assert.strictEqual(belongs(win(1, 'C:\\Other\\Discord.exe'), discord), 0);
});

test('the dock: kept apps stay in order, open ones join them or follow, whichever is in front', () => {
  const of = (w) => appOf(w, apps);
  const a = win(1, 'C:\\B\\brave.exe', 'Brave'), b = win(2, 'C:\\x\\zed.exe'), c = win(3, 'C:\\x\\ada.exe');
  const items = dockItems([spotify, brave], [b, a, c], of, 2);
  assert.deepStrictEqual(items.map((i) => [i.name, i.windows.length]), [['Spotify', 0], ['Brave', 1], ['Ada', 1], ['Zed', 1]]);
  assert.deepStrictEqual(dockItems([spotify, brave], [c, b, a], of, 3).map((i) => i.name), items.map((i) => i.name));
});

test('a click: opens, brings forward, puts away, goes round', () => {
  const item = (...windows) => ({ windows });
  assert.deepStrictEqual(clickOf(item()), { launch: true });
  assert.deepStrictEqual(clickOf(item({ id: 1, min: true }, { id: 2, min: false })), { activate: 2 });
  assert.deepStrictEqual(clickOf(item({ id: 1, isFront: true })), { minimize: 1 });
  assert.deepStrictEqual(clickOf(item({ id: 1, isFront: true }, { id: 2 }, { id: 3 })), { activate: 3 });
});

test('the launchpad leaves out what is no app', () => {
  const list = appsToShow([{ id: 'b', name: 'Zed', target: '' }, { id: 'u', name: 'Uninstall Zed', target: 'u.exe' }, { id: 'h', name: 'Notes', target: 'x.html' }, { id: 'a', name: 'Ada', target: 'a.exe' }, { id: 'c', name: 'Ada', target: 'c.exe' }]);
  assert.deepStrictEqual(list.map((a) => a.id), ['a', 'b']);
});

test('favorites: anything that opens, once, whatever the settings hold', () => {
  const game = { name: 'My Game', path: 'D:\\Games\\G\\game.exe' };
  assert.deepStrictEqual(favoritesOf([game, { ...game, name: 'Again', path: 'd:\\games\\g\\GAME.exe' }, { name: 'Spotify', id: 'S', target: 'x' }, { name: 'x', path: 'game.exe' }, { path: 'D:\\a.exe' }, null]), [game, { name: 'Spotify', id: 'S' }]);
  assert.deepStrictEqual(favoritesOf('?'), []);
  assert.deepStrictEqual(['D:\\G\\game-win64.exe', 'D:\\G\\Half.Life.lnk', 'D:\\Roms', 'D:\\'].map(nameOf), ['game-win64', 'Half.Life', 'Roms', 'D:\\']);
});

test('favorites are added, named, put in order and removed', () => {
  let kept = [];
  const forgotten = [];
  const pad = new Launchpad({ panels: { handle() {} }, shell: { apps: [spotify], forgetIcon: (f) => forgotten.push(f) }, settings: { get: () => ({ dock: { favorites: kept } }), set: (s) => { kept = s.dock.favorites; } } });
  pad.addFiles(['D:\\Games\\one.exe', 'relative.exe', 7, 'E:\\Two']);
  pad.add([spotify]);
  assert.deepStrictEqual(kept.map((f) => f.name), ['one', 'Two', 'Spotify']);
  assert.deepStrictEqual(forgotten, ['D:\\Games\\one.exe', 'E:\\Two']);
  pad.rename('d:\\games\\one.exe', '  First Game '); pad.rename('e:\\two', '  ');
  pad.order(['c:\\s\\spotify.exe', 'd:\\games\\one.exe']);
  assert.deepStrictEqual(kept.map((f) => f.name), ['Spotify', 'First Game', 'Two']);
  pad.remove('c:\\s\\spotify.exe');
  assert.deepStrictEqual(kept.map((f) => f.name), ['First Game', 'Two']);
});
