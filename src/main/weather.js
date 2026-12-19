// The weather widget (widgets/weather.html): now, the next hours and the next days where the user lives, from
// Open-Meteo (free, no account or key). Only the city's place is sent, the one the user picked in the settings; Underglow
// never works out where the PC is. Read every 20 minutes while the widget is open and someone is at the PC.
const { app } = require('electron');
const { UnderglowWidget } = require('./underglowwidget');
const { getJson } = require('./web');

const EVERY_MS = 20 * 60 * 1000;
const RETRY_MS = 5 * 60 * 1000;
const HOURS = 12;
const FAHRENHEIT_COUNTRIES = new Set(['US', 'LR', 'MM', 'BS', 'BZ', 'KY', 'PW', 'FM', 'MH']);

class Weather extends UnderglowWidget {
  constructor(underglow) {
    super(underglow, { part: 'weather', title: 'Weather', size: { width: 420, height: 330 }, defaultPlace: [0.2, 0.62] });
    this.forecast = null;
    this.error = '';
    this.key = '';
  }

  units() {
    const chosen = this.settings().units;
    if (chosen === 'f' || chosen === 'c') return chosen;
    return FAHRENHEIT_COUNTRIES.has((app.getLocaleCountryCode() || 'US').toUpperCase()) ? 'f' : 'c';
  }

  cityKey() {
    const city = this.settings().city;
    return city ? `${city.lat},${city.lon},${this.units()}` : '';
  }

  start() { this.refresh(); }

  changed() { if (this.cityKey() !== this.key) this.refresh(); else this.publish(); }

  async refresh() {
    const key = this.key = this.cityKey();
    const city = this.settings().city;
    if (!city) { this.forecast = null; this.publish(); return; }
    const f = this.units() === 'f';
    const url = 'https://api.open-meteo.com/v1/forecast'
      + `?latitude=${Number(city.lat).toFixed(4)}&longitude=${Number(city.lon).toFixed(4)}`
      + '&current=temperature_2m,apparent_temperature,weather_code,is_day,wind_speed_10m,relative_humidity_2m'
      + '&hourly=temperature_2m,weather_code,precipitation_probability,is_day'
      + '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset'
      + `&timezone=auto&forecast_days=7&timeformat=unixtime&temperature_unit=${f ? 'fahrenheit' : 'celsius'}&wind_speed_unit=${f ? 'mph' : 'kmh'}`;
    let failed = false;
    try {
      const answer = await getJson(url);
      if (this.key !== key) return;
      this.forecast = shapeOf(answer);
      this.error = '';
    } catch (error) {
      if (this.key !== key) return;
      failed = true;
      this.error = 'Can’t reach the weather right now';
      console.warn('[weather]', error.message);
    }
    this.publish();
    this.every(failed ? RETRY_MS : EVERY_MS, () => this.refresh());
  }

  data() {
    const city = this.settings().city;
    const s = this.settings();
    const show = { hours: s.showHours !== false, days: s.showDays !== false };
    if (!city) return { setup: 'Set your city in Settings', show };
    if (!this.forecast) return { city: city.name, waiting: !this.error, error: this.error, show };
    return { city: city.name, units: this.units(), ...this.forecast, error: this.error, show };
  }

  menuItems() { return this.settings().city ? [{ label: 'Refresh Now', click: () => this.refresh() }] : []; }

  /** The settings page looks for the user's city by name. */
  async ask(action, value) {
    if (action !== 'find') return null;
    const name = String(value || '').trim().slice(0, 80);
    if (!name) return { found: [] };
    try {
      const answer = await getJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=6&language=en&format=json`);
      return {
        found: (answer.results || []).map((r) => ({
          name: r.name, region: r.admin1 || '', country: r.country_code || '', lat: r.latitude, lon: r.longitude,
        })),
      };
    } catch (error) {
      return { error: `Couldn’t look it up (${error.message})` };
    }
  }
}

/** Open-Meteo's answer, cut to what the widget shows. Times in ms; `zone` is the city's own time zone. */
function shapeOf(w) {
  const c = w.current || {};
  const now = (c.time || Date.now() / 1000) * 1000;
  const hourly = w.hourly || {};
  const hours = [];
  for (let i = 0; i < (hourly.time || []).length && hours.length < HOURS; i++) {
    const at = hourly.time[i] * 1000;
    if (at + 3600 * 1000 <= now) continue;
    hours.push({ at, temp: hourly.temperature_2m[i], code: hourly.weather_code[i], day: Boolean(hourly.is_day[i]), rain: hourly.precipitation_probability?.[i] ?? null });
  }
  const daily = w.daily || {};
  const days = (daily.time || []).map((t, i) => ({
    at: t * 1000, code: daily.weather_code[i], hi: daily.temperature_2m_max[i], lo: daily.temperature_2m_min[i],
    rain: daily.precipitation_probability_max?.[i] ?? null,
  }));
  return {
    zone: w.timezone || null,
    now: { at: now, temp: c.temperature_2m, feels: c.apparent_temperature, code: c.weather_code, day: Boolean(c.is_day), wind: c.wind_speed_10m, humidity: c.relative_humidity_2m },
    hours,
    days,
    sunrise: (daily.sunrise?.[0] || 0) * 1000,
    sunset: (daily.sunset?.[0] || 0) * 1000,
  };
}

module.exports = { Weather };
