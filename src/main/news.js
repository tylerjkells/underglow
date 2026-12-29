// The headlines on the desktop (news/news.html, Underglow's own): the time and date, and beneath them the news from the
// sources and topics the user picked, a few at a time, turning like a wheel. Feeds are read every 15 minutes, while
// the widget is on and someone is at the PC; what was read is kept (news.json), so the headlines are there at once
// on the next start, and while offline. A headline opens in the browser: the page names it by its id, and only links
// read from the feeds, to web pages, are opened.
const fs = require('fs');
const path = require('path');
const { app, ipcMain, powerMonitor, shell } = require('electron');
const { DeskWidget } = require('./widget');
const feeds = require('./newsfeeds');

const REFRESH_MS = 15 * 60 * 1000;
const RETRY_MS = 2 * 60 * 1000;            // a feed that failed (offline, or the site down) is tried again sooner
const KEEP_MS = 7 * 24 * 3600 * 1000;      // a feed no longer wanted is forgotten after a week
const SAVE_DELAY_MS = 2000;

const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };

class News extends DeskWidget {
  constructor(underglow) {
    super(underglow, { part: 'news', page: 'news/news.html', size: { width: 600, height: 380 }, defaultPlace: [0.2, 0.2] });
    this.file = path.join(app.getPath('userData'), 'news.json');
    this.kept = this.load();        // feed url → { title, items, etag, modified, checkedAt, error }
    this.shown = [];
    this.lastSent = '';
    this.wantKey = null;
    this.timer = null;
    this.fetching = null;
    this.again = false;
    this.saveTimer = null;

    const fromSettings = (event) => event.sender === underglow.settingsWin?.win?.webContents;
    ipcMain.handle('news-hello', (event) => (this.owns(event) ? this.model() : null));
    ipcMain.on('news-size', (event, size) => { if (this.owns(event)) this.resize(size || {}); });
    ipcMain.on('news-drag', (event, phase, grab) => { if (this.owns(event)) this.dragging(phase, grab); });
    ipcMain.on('news-open', (event, id) => { if (this.owns(event)) this.openStory(id); });
    ipcMain.on('news-menu', (event) => { if (this.owns(event)) this.menu(); });
    ipcMain.handle('news-catalog', (event) => (fromSettings(event) ? this.catalog() : null));
    ipcMain.handle('news-try-feed', (event, url) => (fromSettings(event) ? this.tryFeed(url) : null));
    // Back from sleep, or at the PC again: the news is likely old.
    for (const name of ['resume', 'unlock-screen']) {
      powerMonitor.on(name, () => { if (this.win) this.schedule(10000); });
    }
  }

  // ---- the window ----

  style() { return { ...this.settings(), fit: this.fit() }; }

  restyle() { this.send('news-style', this.style()); }

  sync() {
    super.sync();
    if (!this.win) { clearTimeout(this.timer); this.timer = null; this.wantKey = null; return; }
    const key = this.wanted().map((f) => f.url).join('\n');
    if (key !== this.wantKey) { this.wantKey = key; this.refresh(); return; }
    this.publish();
  }

  model() { return { style: this.style(), now: this.underglow.desk.now(), ...this.headlines() }; }

  // ---- the feeds ----

  /** The feeds the settings ask for: the sources picked, the user's own feeds, and a search for each topic. */
  wanted() {
    const s = this.settings();
    const out = new Map();
    for (const id of s.sources || []) {
      const source = feeds.SOURCE_BY_ID.get(id);
      if (source) out.set(source.url, { url: source.url, short: source.short });
    }
    for (const feed of s.feeds || []) {
      if (feeds.isWebLink(feed?.url)) out.set(feed.url, { url: feed.url, short: feed.name || hostOf(feed.url) });
    }
    for (const topic of s.topics || []) {
      const words = String(topic || '').trim();
      if (words) { const url = feeds.topicUrl(words); out.set(url, { url, short: 'Google News', topic: words }); }
    }
    return [...out.values()];
  }

  /** Every wanted feed read again unless read in the last 15 minutes (or all of them, `force`); then shown. */
  async refresh(force = false) {
    clearTimeout(this.timer);
    if (this.fetching) { this.again = this.again || force; return this.fetching; }
    this.reading = true;
    this.fetching = (async () => {
      const list = this.wanted();
      const fresh = (url) => this.kept[url]?.checkedAt && Date.now() - this.kept[url].checkedAt < REFRESH_MS - 30000;
      const due = list.filter((f) => force || !fresh(f.url));
      this.publish();
      const results = await Promise.allSettled(due.map((f) => feeds.fetchFeed(f.url, this.kept[f.url])));
      let failed = 0;
      results.forEach((result, i) => {
        const { url } = due[i];
        if (result.status === 'fulfilled') { this.kept[url] = { ...result.value, usedAt: Date.now() }; return; }
        failed++;
        this.kept[url] = { ...(this.kept[url] || {}), error: result.reason?.message || 'failed', usedAt: Date.now() };
        console.warn(`[news] ${hostOf(url)}: ${this.kept[url].error}`);
      });
      if (due.length) console.log(`[news] read ${due.length - failed} of ${due.length} feeds`);
      this.saveSoon();
      this.reading = false;
      this.publish();
      return failed;
    })();
    let failed = 0;
    try { failed = await this.fetching; } catch (error) { console.warn('[news] refresh failed:', error.message); } finally { this.fetching = null; this.reading = false; }
    if (this.again) { const forced = this.again; this.again = false; return this.refresh(forced); }
    this.schedule(failed ? RETRY_MS : REFRESH_MS);
    return failed;
  }

  /** The next reading: skipped while no one is at the PC, or the widget is closed. */
  schedule(ms) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      if (!this.win) return;
      if (this.underglow.away) { this.schedule(REFRESH_MS); return; }
      this.refresh();
    }, ms);
  }

  /** What the widget shows now, and why there is nothing if so. */
  headlines() {
    const s = this.settings();
    const list = this.wanted();
    const read = list.map((f) => ({ ...f, items: this.kept[f.url]?.items || [], checkedAt: this.kept[f.url]?.checkedAt }));
    const count = Math.max(1, Number(s.rows) || 3) * Math.max(1, Number(s.pages) || 5);
    this.shown = feeds.arrange(read, { topics: s.topics || [], mute: s.mute || [], onlyTopics: Boolean(s.onlyTopics), count });
    const reached = list.filter((f) => this.kept[f.url]?.items).length;
    let empty = '';
    if (!this.shown.length) {
      if (!list.length) empty = 'Pick some sources or topics in Settings';
      else if (this.reading && !reached) empty = 'Fetching headlines…';
      else if (!reached) empty = 'Can’t reach the news right now';
      else if (s.onlyTopics) empty = 'Nothing new on your topics';
      else empty = 'No headlines right now';
    }
    return { headlines: this.shown.map(({ link, ...rest }) => rest), empty };
  }

  publish() {
    if (!this.win) return;
    const next = this.headlines();
    const text = JSON.stringify(next);
    if (text === this.lastSent) return;
    this.lastSent = text;
    this.send('news-headlines', next);
  }

  openStory(id) {
    const story = this.shown.find((h) => h.id === id);
    if (story && feeds.isWebLink(story.link)) shell.openExternal(story.link);
  }

  menu() {
    const s = this.settings();
    this.popup([
      { label: 'Refresh Now', click: () => this.refresh(true) },
      { label: 'Headlines Settings…', click: () => this.underglow.openSettings?.('news') },
      { type: 'separator' },
      { label: 'Lock Position', type: 'checkbox', checked: Boolean(s.locked), click: (item) => this.underglow.settings.set({ news: { locked: item.checked } }) },
      { label: 'Hide Headlines', click: () => this.underglow.settings.set({ news: { isOn: false } }) },
    ]);
  }

  // ---- for the settings ----

  catalog() { return feeds.SOURCES.map(({ id, name, group }) => ({ id, name, group })); }

  /** An address the user pasted: a feed, or a site whose page names its feed. { url, name } or { error }. */
  async tryFeed(text) {
    let url = String(text || '').trim();
    if (!url) return { error: 'Paste a feed or a site’s address' };
    if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
    if (!feeds.isWebLink(url)) return { error: 'That isn’t a web address' };
    try {
      const found = await feeds.findFeed(url);
      this.kept[found.url] = { ...found.record, usedAt: Date.now() };
      this.saveSoon();
      return { url: found.url, name: found.record.title || hostOf(found.url), count: found.record.items.length };
    } catch (error) {
      return { error: error.message === 'no feed' ? 'No feed found there' : `Couldn’t read it (${error.message})` };
    }
  }

  // ---- what was read, kept ----

  load() {
    try {
      const kept = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return kept && typeof kept === 'object' ? kept : {};
    } catch { return {}; }
  }

  saveSoon() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      const wanted = new Set(this.wanted().map((f) => f.url));
      for (const [url, record] of Object.entries(this.kept)) {
        if (!wanted.has(url) && Date.now() - (record.usedAt || 0) > KEEP_MS) delete this.kept[url];
      }
      try { fs.writeFileSync(this.file, JSON.stringify(this.kept)); } catch (error) { console.warn('[news] could not keep the headlines:', error.message); }
    }, SAVE_DELAY_MS);
  }

  close() {
    clearTimeout(this.timer);
    this.timer = null;
    super.close();
  }
}

module.exports = { News };
