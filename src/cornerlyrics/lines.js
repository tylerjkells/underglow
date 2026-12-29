// Which words are sung at a moment, and when that next changes. Kept apart from the page so it can be tested.

export const BREAK_AFTER = 1.5;   // seconds after a line's last word before a break shows
export const BREAK_LEAST = 4;     // the next line at least this far off then

const endOf = (line) => Math.max(line.time, ...[...(line.words || []), ...(line.adlibs || [])].map((w) => w.end));
const startsOf = (line) => (line.words || []).map((w) => w.start);

/** `{ index, kind, sung, changesAt }`: the line (−1 before the first), 'intro', 'line', 'break' or 'over', how many of
 *  its words have begun, and the moment (song seconds; Infinity: never) anything of this changes. */
export function sungAt(lines, t) {
  let index = -1;
  for (let i = 0; i < lines.length && lines[i].time <= t; i++) index = i;
  const next = lines[index + 1]?.time ?? Infinity;
  if (index < 0) return { index, kind: 'intro', sung: 0, changesAt: next };
  const line = lines[index];
  const quiet = endOf(line) + BREAK_AFTER;
  if (t >= quiet && next === Infinity) return { index, kind: 'over', sung: 0, changesAt: Infinity };
  const hasBreak = next - quiet >= BREAK_LEAST - BREAK_AFTER;
  if (hasBreak && t >= quiet) return { index, kind: 'break', sung: 0, changesAt: next };
  const starts = startsOf(line);
  const coming = starts.filter((s) => s > t);
  return { index, kind: 'line', sung: starts.length - coming.length, changesAt: Math.min(next, hasBreak || next === Infinity ? quiet : Infinity, ...coming) };
}
