// The calendar widget (widgets/calendar.html): what's next, from the calendars the user added by their private iCal
// links (Google Calendar: Settings → the calendar → Integrate calendar → "Secret address in iCal format"). No sign-in.
// A private link lets anyone who has it read the calendar: it is kept only in Underglow's settings file, sent only to the
// calendar's own server, and never written to the log (only its host is). Read every 15 minutes while open.
const { UnderglowWidget } = require('./underglowwidget');
const { getText, isWebLink, hostOf } = require('./web');
const { parseCalendar, happenings } = require('./ical');

const EVERY_MS = 15 * 60 * 1000;
const RETRY_MS = 3 * 60 * 1000;
const COLORS = ['#7cc4ff', '#ffab7c', '#9be39b', '#d7a6ff', '#ffd36e', '#ff8fb8'];

const linkOf = (text) => String(text || '').trim().replace(/^webcals?:\/\//i, 'https://');

class CalendarWidget extends UnderglowWidget {
  constructor(underglow) {
    super(underglow, { part: 'calendar', title: 'Calendar', size: { width: 400, height: 320 }, defaultPlace: [0.07, 0.2] });
    this.read = new Map();   // link → { name, events }
    this.failed = new Set();
    this.key = '';
  }

  links() { return (this.settings().calendars || []).map((c) => linkOf(c?.url)).filter(isWebLink); }

  start() {
    this.refresh();
    // What's next moves with the clock.
    this.minute = setInterval(() => this.publish(), 60 * 1000);
  }

  stop() { super.stop(); clearInterval(this.minute); }

  changed() { if (this.links().join('\n') !== this.key) this.refresh(); else this.publish(); }

  async refresh() {
    const links = this.links();
    const key = this.key = links.join('\n');
    const results = await Promise.allSettled(links.map((url) => getText(url).then(parseCalendar)));
    if (this.key !== key) return;
    this.failed.clear();
    results.forEach((result, i) => {
      if (result.status === 'fulfilled') this.read.set(links[i], result.value);
      else { this.failed.add(links[i]); console.warn(`[calendar] ${hostOf(links[i])}: ${result.reason?.message}`); }
    });
    for (const url of [...this.read.keys()]) if (!links.includes(url)) this.read.delete(url);
    this.publish();
    this.every(this.failed.size ? RETRY_MS : EVERY_MS, () => this.refresh());
  }

  data() {
    const s = this.settings();
    const calendars = s.calendars || [];
    if (!calendars.length) return { setup: 'Add your calendar in Settings' };
    const now = Date.now();
    const days = Math.max(1, Number(s.days) || 7);
    const end = new Date(); end.setHours(0, 0, 0, 0); end.setDate(end.getDate() + days);
    const read = calendars.map((c) => this.read.get(linkOf(c.url)) || { events: [] });
    const items = happenings(read, now, end.getTime())
      .slice(0, Math.max(1, Number(s.count) || 6))
      .map((h) => ({ ...h, color: COLORS[h.calendar % COLORS.length], from: calendars[h.calendar]?.name || '' }));
    const reached = calendars.some((c) => this.read.has(linkOf(c.url)));
    return {
      items,
      days,
      waiting: !reached && !this.failed.size,
      error: this.failed.size && !reached ? 'Can’t reach your calendar right now' : '',
    };
  }

  menuItems() { return (this.settings().calendars || []).length ? [{ label: 'Refresh Now', click: () => this.refresh() }] : []; }

  /** The settings page tries a link the user pasted: { url, name, count } or { error }. */
  async ask(action, value) {
    if (action !== 'try') return null;
    const url = linkOf(value);
    if (!isWebLink(url)) return { error: 'Paste the calendar’s iCal link (it ends in .ics)' };
    try {
      const calendar = parseCalendar(await getText(url));
      if (!calendar.events.length && !calendar.name) return { error: 'That link has no calendar in it' };
      this.read.set(url, calendar);
      return { url, name: calendar.name || hostOf(url), count: calendar.events.length };
    } catch (error) {
      console.warn(`[calendar] ${hostOf(url)}: ${error.message}`);
      return { error: `Couldn’t read it (${error.message})` };
    }
  }
}

module.exports = { CalendarWidget };
