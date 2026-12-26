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

/* Along a row: one weekday standing out, week after week */
export type AgRun = { kind: 'heavy' | 'free', row: number, col: number, cols: number, days: number[], total: number, n: number };
export type AgHabit = { row: number, pct: number, weeks: number, total: number, n: number };

const RUN = 4;                     // weeks in a row before a weekday is a pattern
const BEATS = 1.5;                 // a heavy weekday spends this many times that week's other days (on average)
const FREE_OF = 3;                 // an empty weekday only counts in a week with spending on this many other days
const MAX_RUNS = 4;                // money.css has a dimming rule for each
const HABIT = 1.3;                 // the busiest weekday over the whole range, against the average day
const HABIT_TRIM = .9;             // higher than TRIM: a weekday's own big days are what makes it busy

export function weekdayTrends(days: { v: number, n: number }[], lead: number): { runs: AgRun[], habit: AgHabit | null } {
  const first = days.findIndex(d => d.v > 0);
  if (first < 0 || days.length - first < MIN_WEEKS * 7) return { runs: [], habit: null };
  const spent = days.map(d => d.v).filter(v => v > 0).sort((a, b) => a - b), cap = spent[Math.floor(HABIT_TRIM * spent.length)];
  const val = (i: number) => Math.min(days[i].v, cap);
  const sum = (idx: number[]) => ({ total: idx.reduce((s, i) => s + days[i].v, 0), n: idx.reduce((s, i) => s + days[i].n, 0) });
  // What a day is in its week (full weeks only)
  const mark = (i: number) => {
    const from = Math.floor((lead + i) / 7) * 7 - lead;
    if (from < 0 || from + 6 >= days.length || i < first) return null;
    let others = 0, busy = 0;
    for (let j = from; j <= from + 6; j++) if (j !== i) { others += val(j); if (days[j].v) busy++; }
    if (!days[i].v) return busy >= FREE_OF ? 'free' as const : null;
    return others > 0 && days[i].v >= BEATS * others / 6 ? 'heavy' as const : null;
  };
  const runs: AgRun[] = [];
  for (let row = 0; row < 7; row++) {
    for (let i = (row - lead % 7 + 7) % 7; i < days.length;) {
      const kind = mark(i), idx = [i];
      let j = i + 7;
      while (kind && j < days.length && mark(j) === kind) { idx.push(j); j += 7; }
      if (kind && idx.length >= RUN) runs.push({ kind, row, col: Math.floor((lead + i) / 7), cols: idx.length, days: idx, ...sum(idx) });
      i = j;
    }
  }
  runs.sort((a, b) => b.cols - a.cols || b.total - a.total);
  const rows = Array.from({ length: 7 }, (_, row) => days.map((_, i) => i).filter(i => i >= first && (lead + i) % 7 === row));
  const mean = (idx: number[]) => idx.reduce((s, i) => s + val(i), 0) / (idx.length || 1);
  const all = mean(rows.flat()), row = rows.reduce((b, r, k) => mean(r) > mean(rows[b]) ? k : b, 0);
  const habit = all > 0 && mean(rows[row]) >= HABIT * all ? { row, pct: Math.round((mean(rows[row]) / all - 1) * 100), weeks: rows[row].length, ...sum(rows[row]) } : null;
  return { runs: runs.slice(0, MAX_RUNS), habit };
}
