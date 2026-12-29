// The scores widget (widgets/scores.html): the teams the user follows, each with its record and its game, live,
// just finished or next. From ESPN's public scoreboard data (no account, no key; ESPN's own, and not promised to stay).
// While a followed team plays, its league's scoreboard is read every 30 seconds; otherwise every 10 minutes. The
// logos come from ESPN too, read here and handed to the page as pictures, so the page loads nothing itself.
const { UnderglowWidget } = require('./underglowwidget');
const { getJson, pictureOf } = require('./web');

const BASE = 'https://site.api.espn.com/apis/site/v2/sports';
const LIVE_MS = 30 * 1000;
const EVERY_MS = 10 * 60 * 1000;
const TEAM_MS = 30 * 60 * 1000;
const RETRY_MS = 2 * 60 * 1000;
const JUST_ENDED_MS = 14 * 3600 * 1000;
const MAX_TEAMS = 8;

const LEAGUES = [
  ['football', 'nfl', 'NFL'],
  ['basketball', 'nba', 'NBA'],
  ['baseball', 'mlb', 'MLB'],
  ['hockey', 'nhl', 'NHL'],
  ['basketball', 'wnba', 'WNBA'],
  ['football', 'college-football', 'College Football'],
  ['basketball', 'mens-college-basketball', 'College Basketball'],
  ['soccer', 'usa.1', 'MLS'],
  ['soccer', 'eng.1', 'Premier League'],
  ['soccer', 'esp.1', 'La Liga'],
  ['soccer', 'ger.1', 'Bundesliga'],
  ['soccer', 'ita.1', 'Serie A'],
  ['soccer', 'fra.1', 'Ligue 1'],
  ['soccer', 'uefa.champions', 'Champions League'],
];
const leagueOf = (league) => LEAGUES.find(([, id]) => id === league);
const logoUrl = (href) => {
  const path = /^https:\/\/a\.espncdn\.com(\/i\/teamlogos\/[\w./-]+\.png)$/.exec(href || '')?.[1];
  return path ? `https://a.espncdn.com/combiner/i?img=${path}&h=80&w=80` : null;
};

/** One game, from the team's side: who it's against, where, the scores, how it stands. */
function gameOf(event, teamId) {
  const c = event?.competitions?.[0];
  if (!c) return null;
  const us = c.competitors?.find((x) => String(x.team?.id ?? x.id) === String(teamId));
  const them = c.competitors?.find((x) => x !== us);
  if (!us || !them) return null;
  const score = (x) => (typeof x.score === 'object' ? x.score?.displayValue : x.score) ?? null;
  const status = c.status || event.status || {};
  return {
    at: Date.parse(event.date || c.date) || 0,
    state: status.type?.state || 'pre',            // pre, in, post
    detail: status.type?.shortDetail || '',
    home: us.homeAway === 'home',
    against: them.team?.abbreviation || them.team?.shortDisplayName || '',
    ours: score(us),
    theirs: score(them),
    won: us.winner === true ? true : them.winner === true ? false : null,
  };
}

class Scores extends UnderglowWidget {
  constructor(underglow) {
    super(underglow, { part: 'scores', title: 'Scores', size: { width: 380, height: 260 }, defaultPlace: [0.07, 0.55] });
    this.teams = new Map();     // `${league}:${id}` → { name, abbr, record, logo, next, last, readAt }
    this.boards = new Map();    // league → { events, readAt }
    this.logos = new Map();
    this.failed = false;
  }

  followed() { return (this.settings().teams || []).filter((t) => t && leagueOf(t.league) && t.id).slice(0, MAX_TEAMS); }

  start() { this.refresh(); }

  changed() { this.refresh(); }

  async refresh() {
    clearTimeout(this.timer);
    const teams = this.followed();
    if (!teams.length) { this.publish(); return; }
    const now = Date.now();
    this.failed = false;
    const fail = (error) => { this.failed = true; console.warn('[scores]', error.message); };
    await Promise.all(teams.map(async (t) => {
      const key = `${t.league}:${t.id}`;
      const known = this.teams.get(key);
      if (known && now - known.readAt < TEAM_MS && !(known.next && known.next.at < now)) return;
      const [sport] = leagueOf(t.league);
      try {
        const [info, schedule] = await Promise.all([
          getJson(`${BASE}/${sport}/${t.league}/teams/${encodeURIComponent(t.id)}`),
          getJson(`${BASE}/${sport}/${t.league}/teams/${encodeURIComponent(t.id)}/schedule`).catch(() => ({ events: [] })),
        ]);
        const team = info.team || {};
        const games = [...(schedule.events || []), ...(team.nextEvent || [])].map((e) => gameOf(e, t.id)).filter(Boolean).sort((a, b) => a.at - b.at);
        const done = games.filter((g) => g.state === 'post');
        this.teams.set(key, {
          name: team.displayName || t.name, abbr: team.abbreviation || t.abbr,
          record: team.record?.items?.[0]?.summary || '', logoHref: team.logos?.[0]?.href || null,
          color: /^[0-9a-f]{6}$/i.test(team.color || '') ? `#${team.color}` : null,
          last: done[done.length - 1] || null,
          next: games.find((g) => g.state !== 'post' && g.at > now - 5 * 3600 * 1000) || null,
          readAt: now,
        });
      } catch (error) { fail(error); }
    }));
    // The scoreboards say how today's games stand right now.
    const leagues = [...new Set(teams.map((t) => t.league))];
    await Promise.all(leagues.map(async (league) => {
      const [sport] = leagueOf(league);
      const board = this.boards.get(league);
      if (board && now - board.readAt < LIVE_MS - 2000) return;
      try { this.boards.set(league, { events: (await getJson(`${BASE}/${sport}/${league}/scoreboard`)).events || [], readAt: now }); } catch (error) { fail(error); }
    }));
    await this.readLogos();
    if (!this.running) return;
    this.publish();
    const live = this.rows().some((r) => r.game?.state === 'in' || (r.game?.state === 'pre' && r.game.at - Date.now() < 10 * 60 * 1000 && r.game.at > Date.now() - 4 * 3600 * 1000));
    this.every(this.failed ? RETRY_MS : live ? LIVE_MS : EVERY_MS, () => this.refresh());
  }

  async readLogos() {
    await Promise.all([...this.teams.values()].map(async (team) => {
      const url = logoUrl(team.logoHref);
      if (!url || this.logos.has(url)) return;
      this.logos.set(url, null);
      try { this.logos.set(url, await pictureOf(url)); } catch { /* the abbreviation shows instead */ }
    }));
  }

  /** Each followed team with the game to show: live, just finished, or next. */
  rows() {
    return this.followed().map((t) => {
      const team = this.teams.get(`${t.league}:${t.id}`);
      if (!team) return { name: t.name, abbr: t.abbr, league: leagueOf(t.league)[2], record: '', logo: null, game: null };
      let game = null;
      for (const event of this.boards.get(t.league)?.events || []) {
        const g = gameOf(event, t.id);
        if (g && (g.state === 'in' || (g.state === 'post' && Date.now() - g.at < JUST_ENDED_MS) || g.state === 'pre')) { game = g; break; }
      }
      const justEnded = team.last && Date.now() - team.last.at < JUST_ENDED_MS ? team.last : null;
      if (!game || (game.state === 'pre' && justEnded)) game = justEnded || team.next || null;
      if (game?.state === 'pre' && team.next && team.next.at < game.at) game = team.next;
      return {
        name: team.name, abbr: team.abbr, league: leagueOf(t.league)[2], record: team.record, color: team.color,
        logo: this.logos.get(logoUrl(team.logoHref)) || null,
        game,
        last: game?.state === 'pre' ? team.last : null,
      };
    });
  }

  data() {
    if (!this.followed().length) return { setup: 'Pick your teams in Settings' };
    return { rows: this.rows(), error: this.failed && !this.teams.size ? 'Can’t reach the scores right now' : '' };
  }

  menuItems() { return this.followed().length ? [{ label: 'Refresh Now', click: () => { this.boards.clear(); this.refresh(); } }] : []; }

  /** The settings page: the leagues, and a league's teams to pick from. */
  async ask(action, value) {
    if (action === 'leagues') return { leagues: LEAGUES.map(([sport, id, name]) => ({ sport, id, name })) };
    if (action !== 'teams' || !leagueOf(value)) return null;
    const [sport, league] = leagueOf(value);
    try {
      const answer = await getJson(`${BASE}/${sport}/${league}/teams?limit=1000`);
      const teams = (answer.sports?.[0]?.leagues?.[0]?.teams || []).map(({ team }) => ({
        sport, league, id: String(team.id), name: team.displayName, abbr: team.abbreviation,
      })).sort((a, b) => a.name.localeCompare(b.name));
      return { teams };
    } catch (error) {
      return { error: `Couldn’t get the teams (${error.message})` };
    }
  }
}

module.exports = { Scores, LEAGUES };
