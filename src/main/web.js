// Reading from the web for Underglow's widgets: Underglow's own user-agent, a time limit, and nothing large.
const { net } = require('electron');

const AGENT = 'Underglow/0.1 (personal desktop music app)';
const TIMEOUT_MS = 15000;
const MAX_BYTES = 6 * 1024 * 1024;
const MAX_PICTURE_BYTES = 512 * 1024;

const isWebLink = (text) => {
  try { const url = new URL(text); return url.protocol === 'https:' || url.protocol === 'http:'; } catch { return false; }
};

async function fetchOk(url, headers = {}) {
  if (!isWebLink(url)) throw new Error('not a web address');
  const response = await net.fetch(url, { headers: { 'user-agent': AGENT, ...headers }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`answered ${response.status}`);
  if (Number(response.headers.get('content-length')) > MAX_BYTES) throw new Error('too large');
  return response;
}

async function getText(url, headers) {
  const text = await (await fetchOk(url, headers)).text();
  if (text.length > MAX_BYTES) throw new Error('too large');
  return text;
}

async function getJson(url) { return JSON.parse(await getText(url, { accept: 'application/json' })); }

/** A small picture (a team's logo) as a data: URL, so the widget's page loads nothing from the web itself. */
async function pictureOf(url) {
  const response = await fetchOk(url);
  const type = (response.headers.get('content-type') || '').split(';')[0].trim();
  if (!type.startsWith('image/')) throw new Error('not a picture');
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > MAX_PICTURE_BYTES) throw new Error('too large');
  return `data:${type};base64,${bytes.toString('base64')}`;
}

/** The host alone, for the log: a private link (a calendar's) is never written out whole. */
const hostOf = (url) => { try { return new URL(url).hostname; } catch { return 'a link'; } };

module.exports = { AGENT, getText, getJson, pictureOf, isWebLink, hostOf };
