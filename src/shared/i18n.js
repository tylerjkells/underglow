// The app's words in the chosen language, for the pages (main/i18n.js has the whole story). preload.js hands every page
// the language and its words; a page without it shows English. Static words in a page's .html are put in its language
// by preload.js before the page's scripts run; words made by scripts go through t().
const given = (typeof window !== 'undefined' && window.ibaila?.i18n) || { lang: 'en', strings: {}, languages: [['en', 'English']] };

export const lang = given.lang;
/** The languages offered: [code, its own name]. */
export const languages = given.languages;

/** `text` in the chosen language; "{name}" filled in from `vars`. A word meant two ways in English carries which after
 *  a "|" ("Next|welcome", the welcome's step, not the player's next song): untranslated, the part before it shows. */
export function t(text, vars) {
  const s = given.strings[text] || text.split('|')[0];
  return vars ? s.replace(/\{(\w+)\}/g, (whole, key) => (key in vars ? String(vars[key]) : whole)) : s;
}

/** Names joined as the language joins them: "A, B and C", "A、B、C". */
export function list(names) {
  try { return new Intl.ListFormat(lang === 'en' ? 'en' : lang, { type: 'conjunction' }).format(names); } catch { return names.join(', '); }
}
