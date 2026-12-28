/* Tiled card layouts. A `.flow` box lays its cards out in rows that are full from edge to edge and end on one line. How a
   row is shared follows from what is in it: equal cards, one twice as wide (data-wide), two short ones over each other
   beside taller ones, or one across the whole page (data-strip, when it suits its content). Every card is measured at the
   widths it could have, and the arrangement that leaves the least empty is taken, close to the page's own order.
   data-min is how narrow a card may get (360 by default). data-keep keeps the cards in their order (your own things, like
   piggy banks), and a card with the class `full` spans the page and starts a new set of rows.
   With room for only one column (a phone) nothing is set and the box is a plain stack (see .flow in money.css).
   The browser does the rest: the rows are ordinary grid rows, so a card that opens or gets longer takes its row along. */
import { page } from '../core/turn';

// The grid is 12 tracks wide, so a row can hold 1, 2, 3, 4 or 6 equal cards
export const TRACKS = 12;
export type Tile = { h: Record<number, number>, wide?: boolean, strip?: boolean };      // its height at each width, in tracks
export type Spot = { x: number, w: number, row: number, rows: number };

// How many cards fit side by side
export function flowCols(width: number, min: number, gap: number) {
  const n = Math.floor((width + gap) / (min + gap));
  return [6, 4, 3, 2].find(k => k <= n) || 1;
}
// The widths a card can have when up to n fit in a row (a wide one takes two shares)
export const flowSpans = (n: number) => [...new Set([1, 2, 3, 4, 6].filter(k => k <= n).flatMap(k => [TRACKS / k, ...(k > 2 ? [2 * TRACKS / k] : [])]))];

type Row = { cost: number, height: number, cols: { at: number[], w: number }[] };
// What a width that doesn't suit a card costs, in px of empty space: short lists and small charts look lost in a wide one, and
// one that likes it wide should have two shares where there are four
const roomy = (t: Tile, w: number, n: number) => t.strip && w === TRACKS && n > 2 ? 0 : t.wide && n > 3 && w * n < 2 * TRACKS ? 120 : 20 * ((w * n / TRACKS / (t.wide && n > 2 ? 2 : 1)) ** 2 - 1);
// The best way to share one row between these cards (their places in the list, in order), or null if they don't fit in one
function shareRow(tiles: Tile[], at: number[], n: number, gap: number, stacks: boolean): Row | null {
  let best: Row | null = null;
  const tryCols = (cols: number[][]) => {
    const wides = [-1, ...cols.flatMap((c, i) => c.length === 1 && tiles[c[0]].wide && cols.length > 1 ? [i] : [])];
    for (const wide of wides) {
      const shares = cols.length + (wide < 0 ? 0 : 1);
      if (shares > n || TRACKS % shares) continue;
      const w = cols.map((_, i) => TRACKS / shares * (i === wide ? 2 : 1)), high = cols.map((c, i) => c.reduce((s, k) => s + tiles[k].h[w[i]], gap * (c.length - 1)));
      const height = Math.max(...high), empty = high.reduce((s, h, i) => s + (height - h) * w[i] / TRACKS, 0);
      const cost = empty + .15 * height + cols.reduce((s, c, i) => s + c.reduce((r, k) => r + Math.max(0, roomy(tiles[k], w[i], n)) * w[i] / TRACKS, 0), 0);
      if (!best || cost < best.cost) best = { cost, height, cols: cols.map((c, i) => ({ at: c, w: w[i] })) };
    }
  };
  if (at.length <= n) tryCols(at.map(k => [k]));
  if (stacks && at.length > 2 && at.length <= n + 1) {
    for (let i = 0; i < at.length; i++) for (let j = i + 1; j < at.length; j++) tryCols(at.flatMap((k, q) => q === j ? [] : [q === i ? [k, at[j]] : [k]]));
  }
  return best;
}
const MOST = 10;      // more cards than this keep their order: there would be too many arrangements to compare
// Where each card goes, for rows of up to n cards. keep: in the order given.
export function flowTiles(tiles: Tile[], n: number, gap: number, keep = false): Spot[] {
  const m = tiles.length, rows: Row[] = [];
  if (keep || m > MOST) {
    // best[i]: the cheapest way to lay out card i and everything after it (the fuller row first, when it makes no difference)
    const best: { cost: number, row?: Row }[] = Array.from({ length: m + 1 }, () => ({ cost: Infinity }));
    best[m] = { cost: 0 };
    for (let i = m - 1; i >= 0; i--) for (let z = Math.min(m, i + n); z > i; z--) {
      const row = shareRow(tiles, Array.from({ length: z - i }, (_, k) => i + k), n, gap, false);
      if (row && row.cost + best[z].cost < best[i].cost) best[i] = { cost: row.cost + best[z].cost, row };
    }
    for (let i = 0; i < m;) { const { row } = best[i]; rows.push(row!); i += row!.cols.length; }
  } else {
    // The same over every set of cards still to place (a bit each). A row starts with the first of them, and one moved up past
    // others costs a little, so the page still reads in about its own order.
    const all = (1 << m) - 1, inSet = (s: number) => Array.from({ length: m }, (_, k) => k).filter(k => s >> k & 1);
    const row = Array.from({ length: all + 1 }, (_, s) => { const at = inSet(s); return at.length && at.length <= n + 1 ? shareRow(tiles, at, n, gap, true) : null; });
    const best: { cost: number, set: number }[] = [{ cost: 0, set: 0 }];
    for (let left = 1; left <= all; left++) {
      best[left] = { cost: Infinity, set: 0 };
      for (let s = left; s; s = (s - 1) & left) {
        const r = s & left & -left ? row[s] : null; if (!r) continue;
        const rest = inSet(left ^ s), jumped = inSet(s).reduce((t, a) => t + rest.filter(b => b < a).length, 0), cost = r.cost + best[left ^ s].cost + 4 * jumped;
        if (cost < best[left].cost) best[left] = { cost, set: s };
      }
    }
    for (let left = all; left; left ^= best[left].set) rows.push(row[best[left].set]!);
  }
  const out: Spot[] = [];
  let y = 0;
  for (const { cols } of rows) {
    const deep = Math.max(...cols.map(c => c.at.length));
    let x = 0;
    for (const { at, w } of cols) { at.forEach((k, i) => { out[k] = { x, w, row: y + i, rows: at.length === 1 ? deep : 1 }; }); x += w; }
    y += deep;
  }
  return out;
}

const seen = new WeakMap<Element, number>();      // how wide each box was when it was last laid out
const ro = 'ResizeObserver' in window ? new ResizeObserver(es => es.forEach(e => { const b = e.target as HTMLElement; if (b.clientWidth !== seen.get(b)) queue(b); })) : null;
const pending = new Set<HTMLElement>();
let raf = 0;
function queue(b: HTMLElement) { pending.add(b); if (!raf) raf = requestAnimationFrame(() => { raf = 0; const bs = [...pending]; pending.clear(); bs.forEach(lay); }); }
const strip = (k: HTMLElement, w: number, n: number) => k.classList.toggle('strip', 'strip' in k.dataset && w === TRACKS && n > 2);

function lay(b: HTMLElement) {
  if (!b.isConnected) return;
  seen.set(b, b.clientWidth);
  const kids = [...b.children].filter((k): k is HTMLElement => k instanceof HTMLElement && !k.hidden);
  const gap = parseFloat(getComputedStyle(b).columnGap) || 20, n = flowCols(b.clientWidth, Number(b.dataset.min) || 360, gap);
  if (n === 1 || !kids.length || matchMedia('print').matches) {
    if (b.classList.contains('on')) { b.classList.remove('on'); kids.forEach(k => { k.style.gridColumn = k.style.gridRow = ''; strip(k, 0, n); }); }
    return;
  }
  // Hold the box's height while measuring: with the cards in other rows the page can get short, the scrollbar goes and the
  // cards come out wider than they will be
  b.style.minHeight = b.offsetHeight + 'px';
  b.classList.add('on', 'sizing');
  const tiles: Tile[] = kids.map(k => ({ h: {}, wide: 'wide' in k.dataset, strip: 'strip' in k.dataset }));
  kids.forEach(k => { k.style.gridRow = ''; });
  for (const w of flowSpans(n)) {
    kids.forEach(k => { k.style.gridColumn = 'span ' + w; strip(k, w, n); });
    kids.forEach((k, i) => { tiles[i].h[w] = k.offsetHeight; });
  }
  b.classList.remove('sizing');
  let top = 0;
  for (let a = 0; a < kids.length;) {
    let z = a;
    if (kids[a].classList.contains('full')) { kids[a].style.gridColumn = '1 / -1'; kids[a].style.gridRow = String(++top); a++; continue; }
    while (z < kids.length && !kids[z].classList.contains('full')) z++;
    const spots = flowTiles(tiles.slice(a, z), n, gap, 'keep' in b.dataset);
    spots.forEach((s, i) => { const k = kids[a + i]; k.style.gridColumn = `${s.x + 1} / span ${s.w}`; k.style.gridRow = `${top + s.row + 1} / span ${s.rows}`; strip(k, s.w, n); });
    top += Math.max(...spots.map(s => s.row + s.rows)); a = z;
  }
  b.style.minHeight = '';
}
// After each paint: lay out every .flow on the page and keep it laid out as the window changes size
export function bindFlow() {
  page()?.querySelectorAll<HTMLElement>('.flow').forEach(b => {
    lay(b);
    ro?.observe(b);
  });
}
