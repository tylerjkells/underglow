// Whether the windows over the desktop, taken together, hide a whole display: one filling it, or several side by side.

/** `rects` [[x, y, width, height]] and `area` { x, y, width, height }, in the same pixels. Each window counts `slack`
 *  larger all round, for what shows between windows side by side: their rounded corners, and a thin seam. */
function hides(rects, area, slack = 0) {
  const right = area.x + area.width;
  const bottom = area.y + area.height;
  const near = rects
    .map(([x, y, w, h]) => ({ l: Math.max(area.x, x - slack), t: Math.max(area.y, y - slack), r: Math.min(right, x + w + slack), b: Math.min(bottom, y + h + slack) }))
    .filter((r) => r.r > r.l && r.b > r.t);
  // The display cut into bands at every window's top and bottom: across each band the windows must follow without a gap.
  const cuts = [...new Set([area.y, bottom, ...near.flatMap((r) => [r.t, r.b])])].sort((a, b) => a - b);
  for (let i = 0; i + 1 < cuts.length; i++) {
    const across = near.filter((r) => r.t <= cuts[i] && r.b >= cuts[i + 1]).sort((a, b) => a.l - b.l);
    let reached = area.x;
    for (const r of across) { if (r.l > reached) return false; reached = Math.max(reached, r.r); }
    if (reached < right) return false;
  }
  return true;
}

module.exports = { hides };
