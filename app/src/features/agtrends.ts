/* ---------- Activity grid trends: stretches that stand out from a usual week ---------- */
export type AgTrend = { kind: 'heavy' | 'quiet' | 'streak', col: number, cols: number, from: number, to: number, weeks: number, total: number, n: number, free: number, pct: number, top: number };

const HEAVY = 1.3, QUIET = .7;     // a week this far above or below the usual one (the median full week)
const TRIM = .8;                   // a day counts no more than this share of spending days does, so rent isn't a trend
const MIN_WEEKS = 8;               // fewer full weeks than this say nothing about what is usual
const STREAK = 4;                  // days in a row with nothing spent
const MAX = 6;                     // only the strongest, so the lane stays easy to read (money.css has a rule for each)

// days are in date order; lead is the number of blank cells before the first one, so (lead + i) / 7 is its column
export function activityTrends(days: { v: number, n: number }[], lead: number): AgTrend[] {
  const first = days.findIndex(d => d.v > 0);      // the empty days before any spending are not a quiet time
  if (first < 0) return [];
  const spent = days.map(d => d.v).filter(v => v > 0).sort((a, b) => a - b), cap = spent[Math.floor(TRIM * spent.length)];
  const pace = (from: number, to: number) => days.slice(from, to + 1).reduce((s, d) => s + Math.min(d.v, cap), 0);
  const full: { col: number, from: number, v: number }[] = [];
  for (let col = Math.ceil((lead + first) / 7); col * 7 - lead + 6 < days.length; col++) {
    const from = col * 7 - lead;
    full.push({ col, from, v: pace(from, from + 6) });
  }
  if (full.length < MIN_WEEKS) return [];
  const sorted = full.map(w => w.v).sort((a, b) => a - b), mid = sorted.length >> 1;
  const usual = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  if (!(usual > 0)) return [];
  const make = (kind: AgTrend['kind'], from: number, to: number): AgTrend => {
    const part = days.slice(from, to + 1), col = Math.floor((lead + from) / 7), total = part.reduce((s, d) => s + d.v, 0), weeks = part.length / 7;
    return { kind, col, cols: Math.floor((lead + to) / 7) - col + 1, from, to, weeks, total, n: part.reduce((s, d) => s + d.n, 0), free: part.filter(d => !d.v).length,
      pct: Math.round(Math.abs(pace(from, to) / weeks / usual - 1) * 100), top: part.reduce((b, d, i) => d.v > part[b].v ? i : b, 0) + from };
  };
  const found: AgTrend[] = [];
  // Two or more full weeks in a row on the same side of usual
  const side = (v: number) => v >= usual * HEAVY ? 'heavy' as const : v <= usual * QUIET ? 'quiet' as const : null;
  for (let i = 0; i < full.length;) {
    const s = side(full[i].v);
    let j = i + 1;
    while (s && j < full.length && side(full[j].v) === s) j++;
    if (s && j - i > 1) found.push(make(s, full[i].from, full[j - 1].from + 6));
    i = j;
  }
  found.sort((a, b) => b.pct * b.weeks - a.pct * a.weeks);
  const runs: AgTrend[] = [];
  for (let i = first; i < days.length;) {
    let j = i;
    while (j < days.length && !days[j].v) j++;
    if (j - i >= STREAK) runs.push(make('streak', i, j - 1));
    i = j + 1;
  }
  // One lane, so no two share a column: the stretches of weeks first, then the longest streaks
  const kept: AgTrend[] = [];
  for (const x of [...found, ...runs.sort((a, b) => (b.to - b.from) - (a.to - a.from))]) {
    if (kept.length < MAX && !kept.some(k => x.col < k.col + k.cols && k.col < x.col + x.cols)) kept.push(x);
  }
  return kept.sort((a, b) => a.from - b.from);
}
