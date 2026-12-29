// The weather's pictures, drawn in lines like the rest of Underglow's widgets, from the WMO codes Open-Meteo gives.
// A sun or a moon behind a cloud is cut away where the cloud passes in front.

const SUN = '<g class="tinted"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></g>';
const MOON = '<g class="tinted"><path d="M19.5 14.5A8 8 0 1 1 9.5 4.5a6.3 6.3 0 0 0 10 10z"/></g>';
const CLOUD_PATH = 'M7 19h10.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.5 12.1 3.5 3.5 0 0 0 7 19z';
// Behind a cloud: a smaller cloud low on the right, so most of the disc shows, and only the rays that clear it.
const FRONT_CLOUD = 'M9.6 20.8h8.6a3.45 3.45 0 0 0 .5-6.86A5.1 5.1 0 0 0 8.8 14.9 2.97 2.97 0 0 0 9.6 20.8z';
const SUN_BEHIND = '<circle cx="8.6" cy="8.2" r="3.9"/><path d="M8.6 .9v1.3M1.3 8.2h1.3M3.45 3.05l.9.9M13.75 3.05l-.9.9M3.45 13.35l.9-.9"/>';
const MOON_BEHIND = '<path d="M13.9 9.9A5.7 5.7 0 1 1 6.9 2.9a4.6 4.6 0 0 0 7 7z"/>';
const BELOW = {
  rain: '<path d="M8.5 19.5 7.3 22.3M12.5 19.5l-1.2 2.8M16.5 19.5l-1.2 2.8"/>',
  drizzle: '<path d="M8.5 20v.6M12.5 20v.6M16.5 20v.6M10.5 22.3v.4M14.5 22.3v.4"/>',
  snow: '<path d="M8 20.5h.01M12 20.5h.01M16 20.5h.01M10 23h.01M14 23h.01" stroke-width="2.2"/>',
  thunder: '<path class="tinted" d="m13 18.5-2.2 3h3l-2.2 3"/>',
  fog: '<path d="M5 20h14M7.5 22.8h9"/>',
};

let made = 0;

/** [picture, words] for a WMO weather code. */
export function skyOf(code) {
  const c = Number(code);
  if (c === 0) return ['clear', 'Clear'];
  if (c === 1) return ['partly', 'Mostly clear'];
  if (c === 2) return ['partly', 'Partly cloudy'];
  if (c === 3) return ['cloud', 'Cloudy'];
  if (c === 45 || c === 48) return ['fog', 'Fog'];
  if (c >= 51 && c <= 55) return ['drizzle', 'Drizzle'];
  if (c === 56 || c === 57) return ['drizzle', 'Freezing drizzle'];
  if (c === 61) return ['rain', 'Light rain'];
  if (c === 63) return ['rain', 'Rain'];
  if (c === 65) return ['rain', 'Heavy rain'];
  if (c === 66 || c === 67) return ['rain', 'Freezing rain'];
  if (c === 71) return ['snow', 'Light snow'];
  if (c === 73) return ['snow', 'Snow'];
  if (c === 75) return ['snow', 'Heavy snow'];
  if (c === 77) return ['snow', 'Snow grains'];
  if (c === 80 || c === 81) return ['rain', 'Showers'];
  if (c === 82) return ['rain', 'Heavy showers'];
  if (c === 85 || c === 86) return ['snow', 'Snow showers'];
  if (c === 95) return ['thunder', 'Thunderstorms'];
  if (c === 96 || c === 99) return ['thunder', 'Thunderstorms with hail'];
  return ['cloud', ''];
}

/** The picture for a code, by day or night, as an <svg> element `size` pixels wide. */
export function skyIcon(code, day, size) {
  const [kind] = skyOf(code);
  const light = day ? SUN : MOON;
  let inner;
  if (kind === 'clear') inner = light;
  else if (kind === 'partly') {
    const id = `cut${++made}`;
    inner = `<defs><mask id="${id}" maskUnits="userSpaceOnUse" x="-4" y="-4" width="32" height="32"><rect x="-4" y="-4" width="32" height="32" fill="#fff"/>`
      + `<path d="${FRONT_CLOUD}" fill="#000" stroke="#000" stroke-width="4.6"/></mask></defs>`
      + `<g class="tinted" mask="url(#${id})">${day ? SUN_BEHIND : MOON_BEHIND}</g><path d="${FRONT_CLOUD}"/>`;
  } else if (kind === 'cloud') inner = `<path d="${CLOUD_PATH}" transform="translate(0 0.5)"/>`;
  else inner = `<path d="${CLOUD_PATH}" transform="translate(0 -3.5)"/>${BELOW[kind] || ''}`;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.style.width = svg.style.height = `${size}px`;
  svg.innerHTML = inner;   // our own drawing only: no feed's or site's words
  return svg;
}
