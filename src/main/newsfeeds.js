// The headlines' sources: news sites' own RSS and Atom feeds (public, no account or key), the user's own feeds, and
// their topics, each a Google News search. Feeds are read here, in the main process, as plain text: nothing from them
// ever runs, and the widget shows their words as text only.
const crypto = require('crypto');
const { app, net } = require('electron');

const AGENT = 'Underglow/0.1 (personal desktop music app)';
const TIMEOUT_MS = 15000;
const MAX_BYTES = 6 * 1024 * 1024;
const MAX_ITEMS = 60;           // per feed: the newest
const SUMMARY_CHARS = 240;

/** The sources to pick from: [id, name, short name shown on a headline, group, feed]. */
const SOURCES = [
  ['nyt', 'The New York Times', 'NYT', 'Top stories', 'https://rss.nytimes.com/services/xml/rss/nyt/HomePage.xml'],
  ['npr', 'NPR News', 'NPR', 'Top stories', 'https://feeds.npr.org/1001/rss.xml'],
  ['bbc', 'BBC News', 'BBC', 'Top stories', 'https://feeds.bbci.co.uk/news/rss.xml'],
  ['abc', 'ABC News', 'ABC', 'Top stories', 'https://abcnews.go.com/abcnews/topstories'],
  ['cbs', 'CBS News', 'CBS', 'Top stories', 'https://www.cbsnews.com/latest/rss/main'],
  ['pbs', 'PBS NewsHour', 'PBS', 'Top stories', 'https://www.pbs.org/newshour/feeds/rss/headlines'],
  ['axios', 'Axios', 'Axios', 'Top stories', 'https://api.axios.com/feed/'],
  ['google', 'Google News', 'Google News', 'Top stories', 'https://news.google.com/rss?hl=en-US&gl=US&ceid=US:en'],
  ['nyt-us', 'NYT U.S.', 'NYT', 'U.S. & world', 'https://rss.nytimes.com/services/xml/rss/nyt/US.xml'],
  ['nyt-politics', 'NYT Politics', 'NYT', 'U.S. & world', 'https://rss.nytimes.com/services/xml/rss/nyt/Politics.xml'],
  ['guardian-us', 'Guardian US', 'Guardian', 'U.S. & world', 'https://www.theguardian.com/us-news/rss'],
  ['nyt-world', 'NYT World', 'NYT', 'U.S. & world', 'https://rss.nytimes.com/services/xml/rss/nyt/World.xml'],
  ['bbc-world', 'BBC World', 'BBC', 'U.S. & world', 'https://feeds.bbci.co.uk/news/world/rss.xml'],
  ['guardian-world', 'Guardian World', 'Guardian', 'U.S. & world', 'https://www.theguardian.com/world/rss'],
  ['aljazeera', 'Al Jazeera', 'Al Jazeera', 'U.S. & world', 'https://www.aljazeera.com/xml/rss/all.xml'],
  ['verge', 'The Verge', 'Verge', 'Tech', 'https://www.theverge.com/rss/index.xml'],
  ['ars', 'Ars Technica', 'Ars', 'Tech', 'https://feeds.arstechnica.com/arstechnica/index'],
  ['wired', 'Wired', 'Wired', 'Tech', 'https://www.wired.com/feed/rss'],
  ['techcrunch', 'TechCrunch', 'TechCrunch', 'Tech', 'https://techcrunch.com/feed/'],
  ['engadget', 'Engadget', 'Engadget', 'Tech', 'https://www.engadget.com/rss.xml'],
  ['nyt-tech', 'NYT Technology', 'NYT', 'Tech', 'https://rss.nytimes.com/services/xml/rss/nyt/Technology.xml'],
  ['bbc-tech', 'BBC Technology', 'BBC', 'Tech', 'https://feeds.bbci.co.uk/news/technology/rss.xml'],
  ['hn', 'Hacker News', 'HN', 'Tech', 'https://hnrss.org/frontpage'],
  ['pitchfork', 'Pitchfork', 'Pitchfork', 'Music & culture', 'https://pitchfork.com/feed/feed-news/rss'],
  ['rollingstone', 'Rolling Stone', 'Rolling Stone', 'Music & culture', 'https://www.rollingstone.com/music/music-news/feed/'],
  ['billboard', 'Billboard', 'Billboard', 'Music & culture', 'https://www.billboard.com/feed/'],
  ['stereogum', 'Stereogum', 'Stereogum', 'Music & culture', 'https://www.stereogum.com/feed/'],
  ['nme', 'NME', 'NME', 'Music & culture', 'https://www.nme.com/news/music/feed'],
  ['consequence', 'Consequence', 'Consequence', 'Music & culture', 'https://consequence.net/feed/'],
  ['npr-music', 'NPR Music', 'NPR', 'Music & culture', 'https://feeds.npr.org/1039/rss.xml'],
  ['guardian-music', 'Guardian Music', 'Guardian', 'Music & culture', 'https://www.theguardian.com/music/rss'],
  ['nyt-arts', 'NYT Arts', 'NYT', 'Music & culture', 'https://rss.nytimes.com/services/xml/rss/nyt/Arts.xml'],
  ['espn', 'ESPN', 'ESPN', 'Sports', 'https://www.espn.com/espn/rss/news'],
  ['bbc-sport', 'BBC Sport', 'BBC', 'Sports', 'https://feeds.bbci.co.uk/sport/rss.xml'],
  ['nyt-science', 'NYT Science', 'NYT', 'Science', 'https://rss.nytimes.com/services/xml/rss/nyt/Science.xml'],
  ['nasa', 'NASA', 'NASA', 'Science', 'https://www.nasa.gov/news-release/feed/'],
  ['sciencedaily', 'ScienceDaily', 'ScienceDaily', 'Science', 'https://www.sciencedaily.com/rss/top.xml'],
  ['quanta', 'Quanta Magazine', 'Quanta', 'Science', 'https://api.quantamagazine.org/feed/'],
  ['nyt-business', 'NYT Business', 'NYT', 'Business', 'https://rss.nytimes.com/services/xml/rss/nyt/Business.xml'],
  ['cnbc', 'CNBC', 'CNBC', 'Business', 'https://www.cnbc.com/id/100003114/device/rss/rss.html'],
  ['ign', 'IGN', 'IGN', 'Games', 'https://feeds.feedburner.com/ign/all'],
  ['polygon', 'Polygon', 'Polygon', 'Games', 'https://www.polygon.com/rss/index.xml'],
].map(([id, name, short, group, url]) => ({ id, name, short, group, url }));

const SOURCE_BY_ID = new Map(SOURCES.map((s) => [s.id, s]));

/** Google News names its publishers in full: the well-known ones, shortened as the sources above are. */
const PUBLISHERS = {
  'The New York Times': 'NYT', 'The Washington Post': 'Washington Post', 'The Wall Street Journal': 'WSJ',
  'Associated Press': 'AP', 'AP News': 'AP', 'The Associated Press': 'AP', 'BBC': 'BBC', 'BBC News': 'BBC',
  'NPR': 'NPR', 'The Guardian': 'Guardian', 'Los Angeles Times': 'LA Times', 'USA Today': 'USA Today',
  'CNN': 'CNN', 'NBC News': 'NBC', 'CBS News': 'CBS', 'ABC News': 'ABC', 'Fox News': 'Fox News', 'Bloomberg': 'Bloomberg',
  'Bloomberg.com': 'Bloomberg', 'Reuters': 'Reuters', 'The Verge': 'Verge', 'Ars Technica': 'Ars', 'Formula 1': 'F1',
  'Formula1.com': 'F1', 'ESPN': 'ESPN', 'The Athletic': 'The Athletic', 'Rolling Stone': 'Rolling Stone',
};

/** A topic's feed: a Google News search for the last two days, in the PC's country. */
function topicUrl(topic) {
  const country = (app.getLocaleCountryCode() || 'US').toUpperCase();
  const q = encodeURIComponent(`${topic} when:2d`);
  return `https://news.google.com/rss/search?q=${q}&hl=en-${country}&gl=${country}&ceid=${country}:en`;
}

const isWebLink = (text) => {
  try { const url = new URL(text); return url.protocol === 'https:' || url.protocol === 'http:'; } catch { return false; }
};

// ---- reading a feed ------------------------------------------------------------------------------------------------

const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', lsquo: '‘',
  rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', middot: '·', bull: '•', copy: '©', reg: '®', trade: '™',
  eacute: 'é', egrave: 'è', aacute: 'á', agrave: 'à', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', ccedil: 'ç',
  uuml: 'ü', ouml: 'ö', auml: 'ä', szlig: 'ß', euro: '€', pound: '£', deg: '°', prime: '′', times: '×', shy: '',
};

function decode(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : whole;
    }
    return NAMED[code.toLowerCase()] ?? whole;
  });
}

/** An element's words: out of CDATA, its entities read (twice: many feeds escape their HTML's own), its tags dropped. */
function words(raw) {
  const text = decode(raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1'));
  return decode(text.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function element(block, names) {
  for (const name of names) {
    const found = new RegExp(`<${name}(?:\\s[^>]*)?(?<!/)>([\\s\\S]*?)</${name}>`, 'i').exec(block);
    if (found && found[1].trim()) return found[1];
  }
  return '';
}

/** RSS has <link>…</link>; Atom <link rel="alternate" href="…"/>. */
function linkOf(block) {
  const plain = element(block, ['link']);
  if (plain) return words(plain);
  const links = [...block.matchAll(/<link\b([^>]*)>/gi)].map((m) => m[1]);
  const chosen = links.find((a) => /rel\s*=\s*["']alternate["']/i.test(a)) || links.find((a) => !/rel\s*=/i.test(a)) || links[0];
  const href = chosen && /href\s*=\s*["']([^"']+)["']/i.exec(chosen);
  if (href) return decode(href[1]);
  const guid = element(block, ['guid', 'id']);
  return guid ? words(guid) : '';
}

const idOf = (link) => crypto.createHash('sha1').update(link).digest('hex').slice(0, 12);

/** A feed's text read into its title and items, newest first: { title, items: [{ id, title, link, at, summary, by }] }. */
function parseFeed(xml) {
  const blocks = [...xml.matchAll(/<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi)].map((m) => m[2]);
  const head = xml.slice(0, xml.search(/<(item|entry)[\s>]/i) >>> 0);
  const items = [];
  for (const block of blocks) {
    let title = words(element(block, ['title']));
    const link = linkOf(block).trim();
    if (!title || !isWebLink(link)) continue;
    const when = Date.parse(words(element(block, ['pubDate', 'published', 'updated', 'dc:date', 'a10:updated'])));
    // Google News: "Headline - Publisher", and the publisher in <source>.
    const by = words(element(block, ['source']));
    if (by && title.endsWith(` - ${by}`)) title = title.slice(0, -(by.length + 3)).trim();
    const summary = words(element(block, ['description', 'summary', 'content:encoded', 'content']));
    items.push({
      id: idOf(link),
      title,
      link,
      at: Number.isFinite(when) ? when : 0,
      summary: summary && summary !== title && !by ? summary.slice(0, SUMMARY_CHARS) : '',
      by: by ? (PUBLISHERS[by] || by) : '',
    });
  }
  items.sort((a, b) => b.at - a.at);
  return { title: words(element(head, ['title'])), items: items.slice(0, MAX_ITEMS) };
}

/** A feed fetched afresh, or kept as it was if unchanged since `kept` (its ETag or date): the kept record, updated. */
async function fetchFeed(url, kept = {}) {
  if (!isWebLink(url)) throw new Error('not a web address');
  const headers = { 'user-agent': AGENT, accept: 'application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.9, */*;q=0.5' };
  if (kept.etag) headers['if-none-match'] = kept.etag;
  if (kept.modified) headers['if-modified-since'] = kept.modified;
  const response = await net.fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (response.status === 304 && kept.items) return { ...kept, checkedAt: Date.now(), error: null };
  if (!response.ok) throw new Error(`answered ${response.status}`);
  if (Number(response.headers.get('content-length')) > MAX_BYTES) throw new Error('too large');
  const text = await response.text();
  if (text.length > MAX_BYTES) throw new Error('too large');
  if (!/<(rss|feed|rdf:RDF)[\s>]/i.test(text)) throw new Error('not a feed');
  const { title, items } = parseFeed(text);
  return {
    title, items,
    etag: response.headers.get('etag') || null,
    modified: response.headers.get('last-modified') || null,
    checkedAt: Date.now(),
    error: null,
  };
}

/** A feed at `url`, or the one a site's page names (<link rel="alternate" type="application/rss+xml" href="…">). */
async function findFeed(url) {
  try { return { url, record: await fetchFeed(url) }; } catch (error) { if (error.message !== 'not a feed') throw error; }
  const response = await net.fetch(url, { headers: { 'user-agent': AGENT, accept: 'text/html' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  const html = (await response.text()).slice(0, MAX_BYTES);
  const tag = [...html.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0])
    .find((t) => /rel\s*=\s*["']?alternate/i.test(t) && /type\s*=\s*["']application\/(rss|atom)\+xml/i.test(t));
  const href = tag && /href\s*=\s*["']([^"']+)["']/i.exec(tag);
  if (!href) throw new Error('no feed');
  const found = new URL(decode(href[1]), response.url || url).href;
  if (!isWebLink(found)) throw new Error('no feed');
  return { url: found, record: await fetchFeed(found) };
}

// ---- choosing what to show -------------------------------------------------------------------------------------------

/** A word or phrase as a whole-word pattern: "AI" finds "AI" but not "said". */
function wordPattern(text) {
  const escaped = text.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  return escaped ? new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'iu') : null;
}

const plainWords = (title) => new Set(title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').split(' ').filter((w) => w.length > 2));
function alike(a, b) {
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  return shared / Math.max(1, Math.min(a.size, b.size)) >= 0.75;
}

const HOUR = 3600 * 1000;
const STALE_MS = 3 * 24 * HOUR;
const SPREAD_HOURS = 1;     // each further headline from the same feed counts as an hour older: every feed gets a turn
const TOPIC_BOOST_HOURS = 1.5;   // a headline on one of the topics counts as this much newer

/**
 * The headlines to show, best first: `feeds` [{ key, short, topic, items }], from the sources picked, the user's own
 * feeds and their topics. Muted words take a headline out; a topic's words mark it, and raise it; the same story from
 * two places is shown once. At most `count`.
 */
function arrange(feeds, { topics = [], mute = [], onlyTopics = false, count = 15, now = Date.now() }) {
  const muted = mute.map(wordPattern).filter(Boolean);
  const marks = topics.map((topic) => [topic, wordPattern(topic)]).filter(([, p]) => p);
  const candidates = [];
  for (const feed of feeds) {
    let rank = 0;
    for (const item of feed.items || []) {
      const at = item.at || feed.checkedAt || now;
      if (now - at > STALE_MS) continue;
      if (muted.some((p) => p.test(item.title))) continue;
      const topic = feed.topic || marks.find(([, p]) => p.test(item.title) || p.test(item.summary || ''))?.[0] || '';
      if (onlyTopics && !topic) continue;
      const hours = Math.max(0, now - at) / HOUR;
      candidates.push({
        ...item,
        at,
        topic,
        short: item.by || feed.short,
        fromTopic: Boolean(feed.topic),
        score: hours + rank * SPREAD_HOURS - (topic ? TOPIC_BOOST_HOURS : 0),
      });
      rank++;
    }
  }
  // A story the user's own sources carry is kept over the same one found by a topic search.
  candidates.sort((a, b) => (a.fromTopic - b.fromTopic) || (a.score - b.score));
  const kept = [];
  const seenLinks = new Set();
  for (const item of candidates) {
    if (seenLinks.has(item.link)) continue;
    const bag = plainWords(item.title);
    const twin = kept.find((k) => alike(k.bag, bag));
    if (twin) { if (!twin.topic && item.topic) twin.topic = item.topic; continue; }
    seenLinks.add(item.link);
    kept.push({ ...item, bag });
  }
  kept.sort((a, b) => a.score - b.score);
  return kept.slice(0, count).map(({ id, title, link, at, summary, topic, short }) => ({ id, title, link, at, summary, topic, short }));
}

module.exports = { SOURCES, SOURCE_BY_ID, topicUrl, fetchFeed, findFeed, parseFeed, arrange, isWebLink };
