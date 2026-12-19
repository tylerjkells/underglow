// The lyric styles to choose from, as the lights are (LyricsStyle.Look in LightSettings.swift), each with the face
// it's set in until another is picked for it: every style keeps its own (his ask, 2026-10-11: "hepsine kendi default
// fontunu… hepsine ayrı font seçimi").
const SHOW_NEW_LOOKS = false;   // Underglow: the new looks are the paid Lyrical iBaila pack, not part of Underglow

// The looks he shows first, then the rest.
const NEW_LOOKS = !SHOW_NEW_LOOKS ? [] : [['rain', 'Rain'], ['wall-scrawl', 'Wall Scrawl'], ['teal-sweep', 'Teal Sweep'], ['crt', 'CRT'], ['fisheye-tube', 'Fisheye Tube'], ['horror-stretch', 'Horror Stretch'], ['stacked-poster', 'Stacked Poster'], ['clipped-labels', 'Clipped Labels'],
  ['neon-scatter', 'Neon Scatter'], ['bolt-pop', 'Bolt Pop'], ['marker-drift', 'Marker Drift'], ['prism-rows', 'Prism Rows'], ['swipe-neon', 'Swipe Neon'], ['wet-glass', 'Wet Glass'], ['rubber-sway', 'Rubber Sway'], ['color-burst', 'Color Burst'],
  ['torn-paper', 'Torn Paper'], ['neon-drizzle', 'Neon Drizzle'], ['red-stage', 'Red Stage'], ['vhs', 'VHS'], ['word-float', 'Word Float'], ['flicker-serif', 'Flicker Serif'], ['red-sparkle', 'Red Sparkle'], ['wide-stack', 'Wide Stack'],
  ['negative-stack', 'Negative Stack'], ['word-pile', 'Word Pile'], ['lyric-scroll', 'Lyric Scroll'], ['tall-white', 'Tall White'],
].map(([id, title]) => ({ id, title, face: 'Georgia', film: true }));
const FIRST_LOOKS = 8;

export const LYRIC_LOOKS = [
  // Reel Studio's looks he kept: each has its own faces, and a short film of it in the chooser (looks/scene.js). Not out
  // yet: not offered until SHOW_NEW_LOOKS is on, and left out of the installer (files in package.json).
  ...NEW_LOOKS.slice(0, FIRST_LOOKS),
  { id: 'fisheye', title: 'Fisheye', face: 'Georgia' },
  { id: 'spread', title: 'Spread', face: 'Georgia' },
  { id: 'karaoke', title: 'Karaoke', face: 'Segoe' },
  { id: 'typewriter', title: 'Typewriter', face: 'Courier' },
  { id: 'neon', title: 'Neon', face: 'BahnschriftWide' },
  { id: 'echo', title: 'Echo', face: 'Franklin' },
  { id: 'glitch', title: 'Glitch', face: 'ArialBlack' },
  { id: 'cinema', title: 'Cinema', face: 'PalatinoItalic' },
  // Underglow's own, written for Underglow (underglowlyrics.js): not iBaila's, free like the rest.
  { id: 'split-flap', title: 'Split-Flap', face: 'Bahnschrift' },
  { id: 'orbit', title: 'Orbit', face: 'Franklin' },
  { id: 'dot-matrix', title: 'Dot Matrix', face: 'Consolas' },
  ...NEW_LOOKS.slice(FIRST_LOOKS),
];

export const lyricLookOf = (id) => LYRIC_LOOKS.find((l) => l.id === id) || LYRIC_LOOKS[0];

/** The face of `look` in the desktop's settings: the one picked for it, else its own. The single face picked before
 *  styles had their own was the fisheye's, all there was then. */
export function lyricFontFor(desktop, look) {
  const picked = desktop?.lyricsFonts?.[look];
  if (picked) return picked;
  if (look === 'fisheye' && desktop?.lyricsFont) return desktop.lyricsFont;
  return lyricLookOf(look).face;
}
