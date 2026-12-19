// The lights to choose from, in LightStyle.Look's order on the Mac (the shaders' LOOK_ numbers follow it): each one's
// name, its GLSL function (looks-glsl.js), how far in it reaches at most in thicknesses, and what it needs.
export const LOOKS = [
  { id: 'snake', title: 'Snake', fn: 'rimFragment', reach: 1.28 },
  { id: 'twin', title: 'Twin', fn: 'rimFragment', reach: 1.28 },
  { id: 'lava', title: 'Lava', fn: 'lavaFragment', reach: 2.0 },
  { id: 'fireflies', title: 'Fireflies', fn: 'firefliesFragment', reach: 1.6 },
  { id: 'ripple', title: 'Ripple', fn: 'rippleFragment', reach: 1.5, drops: true },
  { id: 'breath', title: 'Breath', fn: 'breathFragment', reach: 1.4 },
  { id: 'led', title: 'LED Strip', fn: 'ledFragment', reach: 1.3 },
  { id: 'ticker', title: 'Lyrics Ticker', fn: 'tickerFragment', reach: 1.6, words: true },
  { id: 'leaks', title: 'Light Leaks', fn: 'leaksFragment', reach: 4.5 },
  { id: 'smoke', title: 'Smoke', fn: 'smokeFragment', reach: 4.0 },
  { id: 'hearts', title: 'Hearts', fn: 'heartsFragment', reach: 3.6 },
  { id: 'bubbles', title: 'Bubbles', fn: 'bubblesFragment', reach: 3.6 },
  { id: 'stars', title: 'Stars', fn: 'starsFragment', reach: 3.6 },
  { id: 'confetti', title: 'Confetti', fn: 'confettiFragment', reach: 3.6 },
  { id: 'notes', title: 'Music Notes', fn: 'notesFragment', reach: 3.6 },
  { id: 'petals', title: 'Petals', fn: 'petalsFragment', reach: 3.6 },
  { id: 'butterflies', title: 'Butterflies', fn: 'butterfliesFragment', reach: 3.6 },
  { id: 'snow', title: 'Snow', fn: 'snowFragment', reach: 5.0 },
  { id: 'fire', title: 'Fire', fn: 'fireFragment', reach: 4.0 },
  { id: 'lightning', title: 'Lightning', fn: 'lightningFragment', reach: 2.0, drops: true },
  { id: 'fireworks', title: 'Fireworks', fn: 'fireworksFragment', reach: 4.5, drops: true },
  { id: 'rain', title: 'Rain', fn: 'rainFragment', reach: 2.2 },
];

/** Where round the screen the light shows (LightStyle.Place), and where it can't: placeMask in EdgeLight.metal fades it
 *  to nothing above `below` of the screen's height, under `above` of it, or `corner` points from the nearest corner. The
 *  light's windows leave those parts out (main/lights.js); change these with the Mac's placeMask. */
export const PLACES = [
  { id: 'all', title: 'Everywhere' },
  { id: 'bottom', title: 'Bottom', below: 0.35 },
  { id: 'top', title: 'Top', above: 0.65 },
  { id: 'corners', title: 'Corners', corner: 420 },
];

// One for each light, made once: the light asks for its own many times a second.
const BY_ID = new Map(LOOKS.map((look, number) => [look.id, Object.freeze({ ...look, number })]));

export function lookOf(id) {
  return BY_ID.get(id) || BY_ID.get(LOOKS[0].id);
}

export const placeOf = (id) => PLACES.find((p) => p.id === id) || PLACES[0];

const PLACE_NUMBERS = new Map(PLACES.map((p, number) => [p.id, number]));
export const placeNumber = (id) => PLACE_NUMBERS.get(id) ?? 0;

/** The ticker's strip of words, in points tall, from the thickness slider. */
export const tickerHeight = (thickness) => 20 + thickness * 22;

/** How deep in from the edge the light reaches, in points (the shader's band): its softest light, or 80 points while
 *  sparks fly. Past it nothing is drawn. */
export function bandOf(style, sparks) {
  const still = style.motion === 'still';
  const thickness = 12 + style.thickness * 52;
  return Math.max(thickness * (still ? 1.28 : lookOf(style.look).reach) * 2.6, sparks ? 80 : 0);
}

/** The deepest the light can reach with these settings, whatever the music does: how deep its windows are made. */
export const reachOf = (style) => bandOf(style, style.motion !== 'still' && style.particles > 0);

/** The parts of the screen the light can show in, for a place: rectangles of the whole screen's canvas, `width` ×
 *  `height` pixels, `scale` pixels per point of a screen `size` points big. Along the top and the bottom the whole
 *  width, down the sides between them, each `depth` pixels in (the middle shared out where they meet); for the bottom
 *  or the top only the part that place lights, for the corners only theirs. No two overlap, and every pixel the light
 *  can light is in one: each is drawn in its own canvas (light.js), along its edge (main/lights.js). */
export function piecesOf(placeId, width, height, depth, size, scale) {
  const place = placeOf(placeId);
  const top = Math.min(depth, Math.ceil(height / 2)), bottom = Math.max(top, height - depth);
  const left = Math.min(depth, Math.ceil(width / 2)), right = Math.max(left, width - depth);
  // A spark lights up to 22 points round where it is, and the place only says where sparks may be: 24 to spare.
  const spill = 24 * scale;
  const from = place.below ? Math.max(Math.floor((place.below * size[1] - 24) * scale), 0) : 0;
  const to = place.above ? Math.min(Math.ceil((place.above * size[1] + 24) * scale), height) : height;
  // The corners' part of an edge: a piece at each end, or one all along where they meet.
  const reach = place.corner ? Math.ceil(place.corner * scale + spill) : Infinity;
  const ends = (start, end, length) => (2 * reach >= length ? [[start, end]] : [[start, Math.min(reach, end)], [Math.max(length - reach, start), end]]);
  const pieces = [];
  const add = (edge, x0, y0, x1, y1) => { if (x1 > x0 && y1 > y0) pieces.push({ edge, x: x0, y: y0, width: x1 - x0, height: y1 - y0 }); };
  for (const [x0, x1] of ends(0, width, width)) {
    add('top', x0, from, x1, Math.min(top, to));
    add('bottom', x0, Math.max(bottom, from), x1, to);
  }
  for (const [y0, y1] of ends(top, bottom, height)) {
    add('left', 0, Math.max(y0, from), left, Math.min(y1, to));
    add('right', right, Math.max(y0, from), width, Math.min(y1, to));
  }
  return pieces;
}
