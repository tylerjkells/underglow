// Newer versions of Underglow, from its releases on GitHub (electron-updater does the fetching, and checks the installer
// against the release's own checksum). Looked for shortly after starting and once a day; nothing is downloaded or
// installed until the user says so. With no releases page to be seen (a private repo, no network) it stays quiet.
// `state`: { kind, version, percent }, kind one of
//   none | checking | newest | unreachable   (nothing to offer; the last three are told only in Settings)
//   ready | getting | failed | installing    (a version to offer, or on its way)
const fs = require('fs');
const { EventEmitter } = require('events');

const FIRST_MS = 45 * 1000;
const LOOK_MS = 30 * 60 * 1000;            // how often it's considered: a PC asleep misses timers
const SOONER_MS = 4 * 60 * 60 * 1000;      // after a look that failed
const DAY_MS = 24 * 60 * 60 * 1000;
const PAGE = 'https://github.com/tylerjkells/underglow/releases';
const OFFERED = ['ready', 'getting', 'failed', 'installing'];

class Updates extends EventEmitter {
  /** `file` keeps what was put off; `isOn()`: may it look by itself; `quit(then)`: quits the app, then calls `then`. */
  constructor({ updater, version, file, isOn, quit, now = Date.now }) {
    super();
    Object.assign(this, { updater, version, file, isOn, quit, now, state: { kind: 'none', version: null, percent: 0 }, checkedAt: 0, isAsked: false });
    try { this.kept = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { this.kept = {}; }
    updater.autoDownload = false;
    updater.autoInstallOnAppQuit = false;
    updater.allowPrerelease = false;
    updater.allowDowngrade = false;
    updater.disableWebInstaller = true;
    updater.requestHeaders = { 'User-Agent': 'Underglow/0.1 (personal desktop music app)' };
    updater.on('update-available', (info) => this.set({ kind: 'ready', version: String(info.version), percent: 0 }));
    updater.on('update-not-available', () => this.set({ kind: this.isAsked ? 'newest' : 'none', version: null }));
    updater.on('download-progress', (p) => { const percent = Math.floor(p.percent || 0); if (percent !== this.state.percent) this.set({ percent }); });
    updater.on('update-downloaded', () => this.install());
    updater.on('error', (error) => this.failed(error));
  }

  start() {
    // Just updated: said once.
    const { ranLast } = this.kept;
    if (ranLast !== this.version) this.keep({ ranLast: this.version });
    if (ranLast && ranLast !== this.version) this.emit('updated', this.version);
    this.first = setTimeout(() => this.look(), FIRST_MS);
    this.timer = setInterval(() => this.look(), LOOK_MS);
  }

  stop() { clearTimeout(this.first); clearInterval(this.timer); }

  /** By itself: once a day, if allowed. */
  look() { if (this.isOn() && this.now() - this.checkedAt >= DAY_MS) this.check(); }

  async check(isAsked = false) {
    const { kind } = this.state;
    if (['checking', 'getting', 'installing'].includes(kind)) return;
    this.isAsked = isAsked;
    this.checkedAt = this.now();
    if (isAsked) { this.keep({ later: null }); this.set({ kind: 'checking' }); }
    try { await this.updater.checkForUpdates(); } catch (error) { this.failed(error); }
    if (this.state.kind === 'checking') this.set({ kind: 'unreachable', version: null });   // run from the code: there's nothing to update
  }

  failed(error) {
    const { kind } = this.state;
    console.warn('[updates]', String(error?.message || error).split('\n')[0].slice(0, 200));
    if (kind === 'getting' || kind === 'installing') this.set({ kind: 'failed' });
    else if (kind === 'checking') this.set({ kind: 'unreachable', version: null });
    if (kind === 'none') this.checkedAt = this.now() - DAY_MS + SOONER_MS;
  }

  async get() {
    if (!['ready', 'failed'].includes(this.state.kind)) return;
    this.keep({ later: null });
    this.set({ kind: 'getting', percent: 0 });
    try { await this.updater.downloadUpdate(); } catch (error) { this.failed(error); }
  }

  /** The app closes as always (the music app's sound put back, the taskbar given back), and the installer starts it again. */
  install() {
    if (this.state.kind !== 'getting') return;
    this.set({ kind: 'installing' });
    this.quit(() => this.updater.install(true, true));
  }

  /** Not now: not brought up again for a day. Settings and the tray still offer it. */
  later() { if (this.state.version) { this.keep({ later: { version: this.state.version, until: this.now() + DAY_MS } }); this.emit('change'); } }

  get isOffered() { return OFFERED.includes(this.state.kind); }
  get isPutOff() { const { later } = this.kept; return Boolean(later && later.version === this.state.version && this.now() < later.until); }
  /** What the notch shows: null when there's nothing to say, or it was put off. */
  get prompt() { return this.isOffered && !(['ready', 'failed'].includes(this.state.kind) && this.isPutOff) ? this.state : null; }
  get page() { return this.state.version ? `${PAGE}/tag/v${this.state.version}` : PAGE; }

  set(change) {
    const before = this.state;
    this.state = { ...before, ...change };
    this.emit('change');
    if (this.state.kind === 'ready' && !this.isPutOff && !this.isAsked) this.emit('offer', this.state.version);
  }

  keep(change) {
    this.kept = { ...this.kept, ...change };
    try { fs.writeFileSync(this.file, JSON.stringify(this.kept)); } catch (error) { console.warn('[updates] not kept:', error.code); }
  }
}

module.exports = { Updates };
