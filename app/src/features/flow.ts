/* Justified card layouts. A `.flow` box lays its cards out in as many columns as fit (each at least data-min px wide,
   360 by default), and the columns share the width evenly, so they stretch or shrink a little to fill the row instead of
   leaving a gap at the right, like justified text. Each card goes under whichever column is shortest so far (masonry),
   so a tall card doesn't leave holes beside it. A card with the class `full` spans every column and starts a new band.
   With room for only one column (a phone) nothing is set and the box is a plain stack (see .flow in money.css).
   The box is a grid of 1px rows: each card gets its column and a row span of its height plus the gap. */
import { page } from '../core/turn';

const seen = new WeakSet<Element>();
const ro = 'ResizeObserver' in window ? new ResizeObserver(es => { const bs = new Set<HTMLElement>(); es.forEach(e => { const b = (e.target as HTMLElement).classList.contains('flow') ? e.target : e.target.parentElement; if (b) bs.add(b as HTMLElement); }); bs.forEach(queue); }) : null;
const pending = new Set<HTMLElement>();
let raf = 0;
function queue(b: HTMLElement) { pending.add(b); if (!raf) raf = requestAnimationFrame(() => { raf = 0; const bs = [...pending]; pending.clear(); bs.forEach(flow1); }); }

// How many columns: as many as fit at the minimum width, but no more than the widest band has cards for (a column
// with nothing in it is the gap we're getting rid of).
export function flowCols(width: number, min: number, gap: number, most: number) {
  return Math.max(1, Math.min(Math.floor((width + gap) / (min + gap)), Math.max(1, most)));
}
// Shortest column first, leftmost on a tie. Returns each card's column and top row (0-based, in px rows).
export function flowPlace(hs: { h: number, full?: boolean }[], n: number, gap: number) {
  const tops: number[] = Array.from({ length: n }, () => 0);
  return hs.map(({ h, full }) => {
    const span = Math.ceil(h) + gap;
    if (full) { const y = Math.max(...tops); tops.fill(y + span); return { c: -1, y, span }; }
    const c = tops.indexOf(Math.min(...tops)), y = tops[c]; tops[c] += span;
    return { c, y, span };
  });
}

// Dealt to the shortest column in turn, one tall card late in the list can leave a big hole under the others. When it does (HOLE
// px or more between the longest and shortest column), cards move or swap between columns until the ends are as even as they get.
// Each column keeps the page's order, and a full-width card still starts a new band.
const HOLE = 160;
export function flowEven(hs: { h: number, full?: boolean }[], n: number, gap: number) {
  const out = flowPlace(hs, n, gap);
  if (n < 2) return out;
  for (let a = 0; a < hs.length; a++) {
    if (hs[a].full) continue;
    let z = a; while (z < hs.length && !hs[z].full) z++;
    const at = out.slice(a, z).map(p => p.c), size = out.slice(a, z).map(p => p.span), sum = () => { const t: number[] = Array(n).fill(0); at.forEach((c, i) => { t[c] += size[i]; }); return t; };
    const off = (t: number[]) => Math.max(...t) - Math.min(...t), cost = (t: number[]) => t.reduce((s, v) => s + v * v, 0);
    let t = sum();
    if (off(t) >= HOLE) {
      for (let turn = 0; turn < 60; turn++) {
        let best = cost(t) - 1, move: (() => void) | null = null;
        const tryIt = (d: (t: number[]) => void, go: () => void) => { const u = [...t]; d(u); const c = cost(u); if (c < best) { best = c; move = go; } };
        for (let i = 0; i < at.length; i++) {
          for (let c = 0; c < n; c++) if (c !== at[i]) tryIt(u => { u[at[i]] -= size[i]; u[c] += size[i]; }, () => { at[i] = c; });
          for (let j = i + 1; j < at.length; j++) if (at[j] !== at[i]) tryIt(u => { const d = size[i] - size[j]; u[at[i]] -= d; u[at[j]] += d; }, () => { [at[i], at[j]] = [at[j], at[i]]; });
        }
        if (!move) break;
        (move as () => void)(); t = sum();
      }
      // columns run left to right in the order of their first card
      const seenCols = [...new Set(at)], col = new Map(seenCols.map((c, i) => [c, i]));
      at.forEach((c, i) => { at[i] = col.get(c)!; });
    }
    const top = a ? out[a - 1].y + out[a - 1].span : 0, tops: number[] = Array(n).fill(top);
    at.forEach((c, i) => { out[a + i] = { c, y: tops[c], span: size[i] }; tops[c] += size[i]; });
    if (z < hs.length) out[z].y = Math.max(...tops);
    a = z;
  }
  return out;
}
const tallest = (ps: { y: number, span: number }[]) => Math.max(0, ...ps.map(p => p.y + p.span));
// Opening "Show as table" (or any fold) makes its card longer: the cards then stay in the columns they are in, instead of trading places
const HELD = new WeakMap<HTMLElement, { n: number, kids: HTMLElement[], cols: number[], hold: boolean }>();
document.addEventListener('toggle', e => { const b = (e.target as Element).closest?.<HTMLElement>('.flow'), h = b && HELD.get(b); if (h) h.hold = true; }, true);
const stacked = (hs: { h: number, full?: boolean }[], cols: number[], n: number, gap: number) => {
  const tops: number[] = Array(n).fill(0);
  return hs.map(({ h }, i) => { const span = Math.ceil(h) + gap, c = cols[i]; if (c < 0) { const y = Math.max(...tops); tops.fill(y + span); return { c, y, span }; } const y = tops[c]; tops[c] += span; return { c, y, span }; });
};

function flow1(b: HTMLElement) {
  if (!b.isConnected) return;
  const kids = [...b.children].filter((k): k is HTMLElement => k instanceof HTMLElement && !k.hidden);
  const cs = getComputedStyle(b), gap = parseFloat(cs.columnGap) || 20, min = Number(b.dataset.min) || 360;
  let most = 0, run = 0;
  kids.forEach(k => { if (k.classList.contains('full')) run = 0; else most = Math.max(most, ++run); });
  let n = flowCols(b.clientWidth, min, gap, most);
  if (n === 1 || matchMedia('print').matches) {
    if (b.classList.contains('on')) { b.classList.remove('on'); b.style.removeProperty('--fc'); kids.forEach(k => { k.style.gridColumn = ''; k.style.gridRow = ''; }); }
    return;
  }
  const held = HELD.get(b), same = held && held.kids.length === kids.length && held.kids.every((k, i) => k === kids[i]);
  // Hold the box's height while measuring: with every card auto-placed in 1px rows the page gets short, the scrollbar goes,
  // the cards come out wider than they will be, and a ring card can measure in its wide layout (shorter) and then be placed
  // in the narrow one once the scrollbar is back (taller than its row), so the next card lands on top of it.
  b.style.minHeight = b.offsetHeight + 'px';
  // Measure each card at the width it will have: one column, or all of them for a `full` one (and one on its way to another
  // height, core/motion.ts, as tall as it is now)
  const measure = (cols: number) => {
    b.classList.add('on'); b.style.setProperty('--fc', String(cols));
    kids.forEach(k => { k.style.gridColumn = k.classList.contains('full') ? '1 / -1' : ''; k.style.gridRow = ''; });
    return kids.map(k => { const m = getComputedStyle(k); return { h: Math.max(k.getBoundingClientRect().height, m.overflowY === 'clip' ? 0 : k.scrollHeight) + (parseFloat(m.marginTop) || 0) + (parseFloat(m.marginBottom) || 0), full: k.classList.contains('full') }; });
  };
  let ps: { c: number, y: number, span: number }[];
  if (same && held.hold && held.n <= n) { n = held.n; ps = stacked(measure(n), held.cols, n, gap); }
  else {
    const most1 = n; ps = flowEven(measure(n), n, gap);
    // One card much longer than the rest: a column fewer that is no longer in all leaves less of a hole, and wider cards
    if (n > 2) { const fewer = flowEven(measure(n - 1), n - 1, gap); if (tallest(fewer) <= tallest(ps) + gap) { n--; ps = fewer; } }
    if (n === most1) b.style.setProperty('--fc', String(n));
    HELD.set(b, { n, kids, cols: ps.map(p => p.c), hold: false });
  }
  ps.forEach((p, i) => {
    const k = kids[i];
    k.style.gridColumn = p.c < 0 ? '1 / -1' : String(p.c + 1);
    k.style.gridRow = (p.y + 1) + ' / span ' + p.span;
  });
  b.style.minHeight = '';
}
// After each paint: lay out every .flow on the page and keep it laid out as the page or a card changes size
export function bindFlow() {
  page()?.querySelectorAll<HTMLElement>('.flow').forEach(b => {
    flow1(b);
    if (!ro) return;
    if (!seen.has(b)) { seen.add(b); ro.observe(b); }
    [...b.children].forEach(k => { if (!seen.has(k)) { seen.add(k); ro.observe(k); } });
  });
}
