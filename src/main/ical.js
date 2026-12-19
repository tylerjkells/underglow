// Calendars in iCalendar's .ics form (Google Calendar's "secret address in iCal format", Outlook's and Apple's
// published calendars), read for the calendar widget: events with their time zones, repeating ones repeated (daily,
// weekly, monthly, yearly, with BYDAY, BYMONTHDAY, BYMONTH, BYSETPOS, COUNT, UNTIL), skipped dates and moved ones.
// Not every corner of the standard: BYWEEKNO, BYYEARDAY and repeats more often than daily are left out.

const DAY_MS = 86400000;
const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
// Outlook names its zones the Windows way.
const WINDOWS_ZONES = {
  'Eastern Standard Time': 'America/New_York', 'Central Standard Time': 'America/Chicago', 'Mountain Standard Time': 'America/Denver',
  'US Mountain Standard Time': 'America/Phoenix', 'Pacific Standard Time': 'America/Los_Angeles', 'Alaskan Standard Time': 'America/Anchorage',
  'Hawaiian Standard Time': 'Pacific/Honolulu', 'Atlantic Standard Time': 'America/Halifax', 'GMT Standard Time': 'Europe/London',
  'W. Europe Standard Time': 'Europe/Berlin', 'Romance Standard Time': 'Europe/Paris', 'Central Europe Standard Time': 'Europe/Budapest',
  'Central European Standard Time': 'Europe/Warsaw', 'E. Europe Standard Time': 'Europe/Bucharest', 'FLE Standard Time': 'Europe/Kiev',
  'Russian Standard Time': 'Europe/Moscow', 'India Standard Time': 'Asia/Kolkata', 'China Standard Time': 'Asia/Shanghai',
  'Tokyo Standard Time': 'Asia/Tokyo', 'Korea Standard Time': 'Asia/Seoul', 'AUS Eastern Standard Time': 'Australia/Sydney',
  'New Zealand Standard Time': 'Pacific/Auckland', 'SA Pacific Standard Time': 'America/Bogota', 'E. South America Standard Time': 'America/Sao_Paulo',
  UTC: 'UTC', 'Coordinated Universal Time': 'UTC',
};

// ---- time zones ----

const formats = new Map();
function zoneOf(name) {
  if (!name) return null;
  const zone = WINDOWS_ZONES[name] || name;
  if (formats.has(zone)) return formats.get(zone) ? zone : null;
  try {
    formats.set(zone, new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }));
    return zone;
  } catch {
    formats.set(zone, null);
    return null;
  }
}

/** How far a zone's clocks are ahead of UTC at `at` (ms). */
function offsetAt(zone, at) {
  const parts = Object.fromEntries(formats.get(zone).formatToParts(at).map((p) => [p.type, p.value]));
  return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour) % 24, Number(parts.minute), Number(parts.second)) - at;
}

/** A wall-clock time in a place, as an instant. */
function instantOf({ y, m, d, h = 0, mi = 0, s = 0 }, zone, allDay) {
  if (allDay || !zone) return new Date(y, m - 1, d, h, mi, s).getTime();   // the PC's own time: all-day, or "floating"
  const wall = Date.UTC(y, m - 1, d, h, mi, s);
  if (zone === 'UTC') return wall;
  let at = wall - offsetAt(zone, wall);
  at = wall - offsetAt(zone, at);   // again, for the hours around a change of clocks
  return at;
}

// ---- reading the file ----

function lineOf(raw) {
  let quoted = false;
  let i = 0;
  for (; i < raw.length; i++) {
    if (raw[i] === '"') quoted = !quoted;
    else if (raw[i] === ':' && !quoted) break;
  }
  const [name, ...rest] = raw.slice(0, i).split(';');
  const params = {};
  for (const part of rest) {
    const eq = part.indexOf('=');
    if (eq > 0) params[part.slice(0, eq).toUpperCase()] = part.slice(eq + 1).replace(/^"|"$/g, '');
  }
  return { name: name.toUpperCase(), params, value: raw.slice(i + 1) };
}

const words = (value) => value.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1').trim();

/** "20261214T090000Z", "20261214T090000" with TZID, or "20261214" (a whole day). */
function stampOf(value, params, defaultZone) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(value.trim());
  if (!m) return null;
  const allDay = !m[4] || params.VALUE === 'DATE';
  const zone = m[7] ? 'UTC' : zoneOf(params.TZID) || (allDay ? null : defaultZone);
  return { y: +m[1], m: +m[2], d: +m[3], h: +(m[4] || 0), mi: +(m[5] || 0), s: +(m[6] || 0), allDay, zone };
}

const msOf = (stamp) => instantOf(stamp, stamp.zone, stamp.allDay);

function durationOf(value) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value.trim());
  if (!m) return null;
  const ms = ((+(m[2] || 0) * 7 + +(m[3] || 0)) * 24 * 3600 + +(m[4] || 0) * 3600 + +(m[5] || 0) * 60 + +(m[6] || 0)) * 1000;
  return m[1] === '-' ? -ms : ms;
}

function ruleOf(value) {
  const rule = {};
  for (const part of value.split(';')) {
    const [k, v] = part.split('=');
    if (k && v) rule[k.toUpperCase()] = v.toUpperCase();
  }
  const list = (v) => (v ? v.split(',').map(Number).filter((n) => Number.isFinite(n) && n !== 0) : []);
  return {
    freq: rule.FREQ,
    interval: Math.max(1, Number(rule.INTERVAL) || 1),
    count: rule.COUNT ? Number(rule.COUNT) : null,
    until: rule.UNTIL || null,
    byDay: (rule.BYDAY || '').split(',').filter(Boolean).map((d) => {
      const m = /^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/.exec(d);
      return m ? { nth: m[1] ? Number(m[1]) : 0, day: WEEKDAYS.indexOf(m[2]) } : null;
    }).filter(Boolean),
    byMonthDay: list(rule.BYMONTHDAY),
    byMonth: list(rule.BYMONTH),
    bySetPos: list(rule.BYSETPOS),
    weekStart: rule.WKST ? WEEKDAYS.indexOf(rule.WKST) : 1,
  };
}

/** A calendar's text read: { name, events: [{ uid, title, location, start, end, duration, rule, exdates, recurrenceId }] }. */
function parseCalendar(text) {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  const events = [];
  const nest = [];
  let event = null;
  let name = '';
  let defaultZone = null;
  for (const raw of lines) {
    if (!raw.trim()) continue;
    const line = lineOf(raw);
    if (line.name === 'BEGIN') {
      nest.push(line.value.toUpperCase());
      if (line.value.toUpperCase() === 'VEVENT') event = { exdates: [] };
      continue;
    }
    if (line.name === 'END') {
      if (nest.pop() === 'VEVENT' && event) { if (event.start && event.status !== 'CANCELLED') events.push(event); event = null; }
      continue;
    }
    if (!event) {
      if (line.name === 'X-WR-CALNAME') name = words(line.value);
      if (line.name === 'X-WR-TIMEZONE') defaultZone = zoneOf(line.value.trim());
      continue;
    }
    if (nest[nest.length - 1] !== 'VEVENT') continue;   // its alarms
    switch (line.name) {
      case 'UID': event.uid = line.value.trim(); break;
      case 'SUMMARY': event.title = words(line.value); break;
      case 'LOCATION': event.location = words(line.value); break;
      case 'STATUS': event.status = line.value.trim().toUpperCase(); break;
      case 'DTSTART': event.start = stampOf(line.value, line.params, defaultZone); break;
      case 'DTEND': event.end = stampOf(line.value, line.params, defaultZone); break;
      case 'DURATION': event.duration = durationOf(line.value); break;
      case 'RRULE': event.rule = ruleOf(line.value); break;
      case 'EXDATE': for (const v of line.value.split(',')) { const s = stampOf(v, line.params, defaultZone); if (s) event.exdates.push(s); } break;
      case 'RECURRENCE-ID': event.recurrenceId = stampOf(line.value, line.params, defaultZone); break;
      default: break;
    }
  }
  return { name, events };
}

// ---- repeating ----

const dayNumber = (y, m, d) => Math.floor(Date.UTC(y, m - 1, d) / DAY_MS);
const weekdayOf = (n) => (((n + 4) % 7) + 7) % 7;   // 1 Jan 1970 was a Thursday
function dateOf(n) { const t = new Date(n * DAY_MS); return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() }; }
const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** The days of a month a rule picks (day numbers), in order. */
function monthDays(y, m, rule, start) {
  const count = daysIn(y, m);
  const first = dayNumber(y, m, 1);
  let days = [];
  if (rule.byMonthDay.length) {
    days = rule.byMonthDay.map((d) => (d > 0 ? d : count + d + 1)).filter((d) => d >= 1 && d <= count).map((d) => first + d - 1);
  }
  if (rule.byDay.length) {
    const picked = [];
    for (const { nth, day } of rule.byDay) {
      const matching = [];
      for (let d = 0; d < count; d++) if (weekdayOf(first + d) === day) matching.push(first + d);
      if (!nth) picked.push(...matching);
      else { const pick = nth > 0 ? matching[nth - 1] : matching[matching.length + nth]; if (pick != null) picked.push(pick); }
    }
    days = rule.byMonthDay.length ? days.filter((n) => picked.includes(n)) : picked;
  }
  if (!rule.byMonthDay.length && !rule.byDay.length && start.d <= count) days = [first + start.d - 1];
  days = [...new Set(days)].sort((a, b) => a - b);
  if (rule.bySetPos.length) days = rule.bySetPos.map((p) => (p > 0 ? days[p - 1] : days[days.length + p])).filter((n) => n != null).sort((a, b) => a - b);
  return days;
}

/** Every start of an event (ms) from `from` to `to`, repeats included, skipped dates left out. */
function startsOf(event, from, to) {
  const first = msOf(event.start);
  const rule = event.rule;
  if (!rule || !['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(rule.freq)) return first <= to ? [first] : [];
  const start = event.start;
  const startDay = dayNumber(start.y, start.m, start.d);
  const until = rule.until ? (() => { const s = stampOf(rule.until, {}, start.zone); return s ? msOf({ ...s, allDay: s.allDay && start.allDay }) + (s.allDay ? DAY_MS - 1 : 0) : Infinity; })() : Infinity;
  const skipped = new Set(event.exdates.map(msOf));
  const at = (n) => { const date = dateOf(n); return instantOf({ ...date, h: start.h, mi: start.mi, s: start.s }, start.zone, start.allDay); };
  const out = [];
  let made = 0;
  // Without a COUNT, the repeats long past need not be gone through: start near `from`.
  let k = 0;
  const fromDay = Math.floor(from / DAY_MS) - 2;
  if (rule.count == null && fromDay > startDay) {
    const span = { DAILY: 1, WEEKLY: 7, MONTHLY: 31, YEARLY: 366 }[rule.freq] * rule.interval;
    k = Math.max(0, Math.floor((fromDay - startDay) / span) - 2);
  }
  const weekStartOf = (n) => n - ((weekdayOf(n) - rule.weekStart + 7) % 7);
  for (let guard = 0; guard < 20000; guard++, k++) {
    let days = [];
    if (rule.freq === 'DAILY') {
      const n = startDay + k * rule.interval;
      days = [n];
    } else if (rule.freq === 'WEEKLY') {
      const week = weekStartOf(startDay) + k * 7 * rule.interval;
      const wanted = rule.byDay.length ? rule.byDay.map((b) => b.day) : [weekdayOf(startDay)];
      for (let d = 0; d < 7; d++) if (wanted.includes(weekdayOf(week + d))) days.push(week + d);
    } else if (rule.freq === 'MONTHLY') {
      const index = start.y * 12 + (start.m - 1) + k * rule.interval;
      days = monthDays(Math.floor(index / 12), (index % 12) + 1, rule, start);
    } else {
      const y = start.y + k * rule.interval;
      const months = rule.byMonth.length ? rule.byMonth : [start.m];
      for (const m of months) {
        if (!rule.byDay.length && !rule.byMonthDay.length) { if (start.d <= daysIn(y, m)) days.push(dayNumber(y, m, start.d)); } else days.push(...monthDays(y, m, rule, start));
      }
    }
    if (rule.byMonth.length && rule.freq !== 'YEARLY') days = days.filter((n) => rule.byMonth.includes(dateOf(n).m));
    if (rule.byDay.length && rule.freq === 'DAILY') days = days.filter((n) => rule.byDay.some((b) => b.day === weekdayOf(n)));
    for (const n of days) {
      if (n < startDay) continue;
      const t = at(n);
      if (t > until || t > to) return out;
      made++;
      if (rule.count != null && made > rule.count) return out;
      if (!skipped.has(t) && t >= from) out.push(t);
    }
  }
  return out;
}

/**
 * The events of `calendars` ([{ name, events }]) happening from `from` to `to` (ms), in order:
 * [{ title, location, start, end, allDay, calendar }] — an event already under way is included.
 */
function happenings(calendars, from, to) {
  const out = [];
  calendars.forEach((calendar, index) => {
    const moved = new Map();   // uid → Set of the original starts a moved repeat replaces
    for (const e of calendar.events) {
      if (e.recurrenceId && e.uid) {
        if (!moved.has(e.uid)) moved.set(e.uid, new Set());
        moved.get(e.uid).add(msOf(e.recurrenceId));
      }
    }
    for (const e of calendar.events) {
      const firstStart = msOf(e.start);
      const length = e.end ? msOf(e.end) - firstStart : e.duration ?? (e.start.allDay ? DAY_MS : 0);
      const gone = (!e.recurrenceId && moved.get(e.uid)) || null;
      for (const start of startsOf(e, from - Math.max(length, 0), to)) {
        if (gone?.has(start)) continue;
        const end = start + Math.max(length, 0);
        if (end < from && end !== start) continue;
        if (end === start && start < from) continue;
        out.push({ title: e.title || 'Busy', location: e.location || '', start, end, allDay: Boolean(e.start.allDay), calendar: index });
      }
    }
  });
  return out.sort((a, b) => a.start - b.start || Number(b.allDay) - Number(a.allDay));
}

module.exports = { parseCalendar, happenings };
