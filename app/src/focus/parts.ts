import { type Html, html, htmlList, raw } from '../core/html';
import { barAttrs } from '../core/barshape';
import { App, el, monthRange, money0, shortMoney } from '../core/base';
import { head as pageHead, icon, monthNav } from '../core/dom';
import { type Group, txRows } from '../core/feed';
import { ceiling } from '../core/helpers';
import { t } from '../core/spanish';
import { smoothPath } from '../features/charts';
import { reduceMotion } from '../features/polish';

/* What every Focus page is made of: one card with up to three numbers and, under them, the trend of the one you tap; then
   one or two short lists. Everything is drawn on the theme's own tokens and card surfaces, so each theme looks like itself. */

/* ---------- Title row: the page's name, the month and nothing else ----------
   The line under the name is only used for what can't wait (a late bill, a budget passed); otherwise it stays empty. */
export type Alert = { text: string, href: string };
export const head = (title: string | Html, actions?: unknown, alerts: Alert[] = [], nav?: Html) =>
  pageHead(title, alerts.length ? html`<span class="fm-alert">${htmlList(alerts.slice(0, 2).map(a => html`<a href="${a.href}">${a.text}</a>`))}</span>` : '', html`${actions}`, nav);
export const month = () => monthNav(false);
// A round button beside the month, for the one other thing a page does
export const iconLink = (name: string, label: string, href: string) => html`<a class="round fm-ic" href="${href}" aria-label="${label}" title="${label}">${icon(name)}</a>`;
export const editBtn = (click: Html) => html`<button type="button" class="btn small fm-edit" ${click}>Edit</button>`;

/* ---------- The numbers ---------- */
export type Num = {
  key: string, label: string | Html, value: string | Html,
  count?: number,            // counts up to this when the page opens (an amount in the main currency, whole)
  sub?: unknown,             // one short line under it: plain text or an arrow with text, never a link (the whole number is a button)
  bad?: boolean,             // below zero, or over
  chart?: Html | '',         // its trend. A number without one is only read, not pressed
};
// The number whose trend shows, by page, until the app is closed
const PICK: Record<string, string> = {};
// tight: all the same size in one row over a low chart, for a page that is mostly its list. foot: a quiet row of controls under the chart
export function numbers(page: string, nums: Num[], o: { tight?: boolean, foot?: unknown } = {}) {
  const charts = nums.filter(n => n.chart), on = charts.find(n => n.key === PICK[page]) || charts[0], many = charts.length > 1;
  const lines = nums.some(n => n.sub && String(n.sub));      // one of them has a line under it: the others keep the room, so all the values stand on one line
  const one = (n: Num, i: number) => {
    const body = html`<span class="fm-k">${n.label}</span><strong class="${i || o.tight ? 'stat-v' : 'big'} num${n.bad ? ' negative' : ''}"${n.count == null ? '' : html` data-count="${n.count}"`}>${n.value}</strong>${lines ? html`<span class="sub-s">${n.sub || ''}</span>` : ''}`;
    return many && n.chart
      ? html`<button type="button" class="fm-num${n === on ? ' on' : ''}" data-k="${n.key}" aria-pressed="${n === on ? 'true' : 'false'}" data-onclick="App.focusPick(this)">${body}</button>`
      : html`<div class="fm-num" data-k="${n.key}">${body}</div>`;
  };
  return html`<section class="panel fm-top${o.tight ? ' fm-tight' : ''}" data-page="${page}"><div class="fm-nums fm-n${nums.length}">${
    htmlList(nums.map(one))}</div>${htmlList(charts.map(n => html`<div class="fm-chart" data-k="${n.key}"${n === on ? '' : ' hidden'}>${n.chart}</div>`))}${
    o.foot ? html`<div class="fm-foot">${o.foot}</div>` : ''}</section>`;
}
function focusPick(b: HTMLElement) {
  const card = b.closest<HTMLElement>('.fm-top'), k = b.dataset.k; if (!card || !k) return;
  PICK[card.dataset.page || ''] = k;
  card.querySelectorAll<HTMLElement>('button.fm-num').forEach(n => { n.classList.toggle('on', n === b); n.setAttribute('aria-pressed', String(n === b)); });
  card.querySelectorAll<HTMLElement>('.fm-chart').forEach(c => {
    const was = c.hidden; c.hidden = c.dataset.k !== k;
    if (was && !c.hidden && !reduceMotion) { c.classList.add('pop'); setTimeout(() => c.classList.remove('pop'), 1600); }     // its line draws in, like a page's first chart
  });
}
// How much more or less, with an arrow: green the good way, ink the other way, red only for a loss. upBad: more of it is not the good way (spending)
export const delta = (d: number, words: (amount: string, more: boolean) => string, upBad = true) =>
  Math.abs(d) < .5 ? '' : html`${arrow(d > 0, (d > 0) === upBad)}${words(money0(Math.abs(d)), d > 0)}`;
export const arrow = (up: boolean, bad: boolean, loss = false) => html`<i class="fm-ar ${bad ? loss ? 'up' : 'ink' : 'down'}" aria-hidden="true">${up ? '↑' : '↓'}</i>`;

/* ---------- The trends ----------
   Two shapes for the whole mode: a line (a balance, a running total) and bars (an amount for each day or month). One colour,
   the theme's accent; whatever it is compared with is a quiet dashed line. Two amounts on the right are the only scale.
   Each point answers the pointer with its date and amount; on a phone you drag along a line to read it (features/refine.ts). */
type Point = { label: string, v: number | null, tip?: string, go?: string, on?: boolean };
// Drawn at the card's own width, so nothing is stretched (features/chartfit.ts keeps it true when the window changes)
const MAX_W = 1080;
const css = (v: string, d: number) => { const n = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(v)); return Number.isFinite(n) ? n : d; };
const box = (low?: boolean) => {
  const v = el('view'), narrow = innerWidth <= 900, room = Math.min(MAX_W, ((v && v.clientWidth) || innerWidth) - (narrow ? 32 : 0));
  return { W: Math.max(220, Math.round(room - 2 * css('--card-pad', 24))), H: low ? (narrow ? 108 : 132) : narrow ? 188 : 236 };
};
const PR = 46, PT = 10, PB = 26;       // room for the amounts on the right, the end dot at the top, the dates at the bottom
const nice = (v: number) => { const p = Math.pow(10, Math.floor(Math.log10(v || 1))), f = v / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p; };
const amt = (v: number, step: number) => (v < 0 ? '−' : '') + (Math.abs(v) >= 1000 && step < 100 ? money0(Math.abs(v)) : shortMoney(Math.abs(v), step < 1e5 ? 2 : 1));
// The scale: from `lo` to `hi`, with two or three round amounts on it
function scale(vals: number[], zero: boolean, below = .12) {
  let lo = Math.min(...vals, ...(zero ? [0] : [])), hi = Math.max(...vals, ...(zero ? [0] : []));
  if (hi - lo < 1) { hi += zero ? 1 : 50; if (!zero) lo -= 50; }
  const step = nice((hi - lo) / 2.2);
  if (zero) { hi = lo < 0 ? hi : Math.max(hi, step * Math.ceil(hi / step - .3)); }
  else { const d = hi - lo; hi += d * .1; lo = lo >= 0 && below < .15 ? Math.max(0, lo - d * below) : lo - d * below; }
  const at: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step / 1e3; v += step) at.push(Math.abs(v) < step / 1e3 ? 0 : v);
  return { lo, hi, at, step };
}
const f1 = (n: number) => n.toFixed(1);
function frame(s: ReturnType<typeof scale>, W: number, H: number, y: (v: number) => number, unit = (v: number) => amt(v, s.step)) {
  return html`<g class="fm-grid">${htmlList(s.at.map(v => html`<line x1="0" x2="${W - PR}" y1="${f1(y(v))}" y2="${f1(y(v))}"${v === 0 ? raw(' class="zero"') : ''}/>${v === 0 && s.lo === 0 ? '' : html`<text class="ax-amt" x="${W}" y="${f1(y(v) + 4)}" text-anchor="end">${unit(v)}</text>`}`))}</g>`;
}
// Names under the drawing: the ones asked for, or as many as fit counting back from the last
export type Tick = [number, string];
function names(n: number, label: (i: number) => string, x: (i: number) => number, W: number, H: number, ends: boolean, on: (i: number) => boolean, only?: Tick[], most = 99) {
  const wide = Math.max(...Array.from({ length: n }, (_, i) => label(i).length)) * 6.4 + 18, fit = Math.max(1, Math.min(most, Math.floor((W - PR) / wide)));
  const every = Math.max(1, Math.ceil(ends ? (n - 1) / Math.max(1, fit - 1) : n / fit));
  // Bars count back from the one you're on. A line names both of its ends, and steps between them
  const show = only || Array.from({ length: n }, (_, i): Tick => [i, label(i)]).filter(([i]) => ends ? i === n - 1 || (i % every === 0 && n - 1 - i >= every * .7) : (n - 1 - i) % every === 0);
  return htmlList(show.filter(k => k[1]).map(([i, text]) => html`<text x="${f1(x(i))}" y="${H - 6}" text-anchor="${(ends || only) && i === 0 ? 'start' : (ends || only) && i === n - 1 ? 'end' : 'middle'}"${on(i) ? raw(' class="now"') : ''}>${text}</text>`));
}
const hit = (p: Point, x0: number, x1: number, h: number) => html`<rect class="fm-hit" x="${f1(x0)}" y="0" width="${f1(x1 - x0)}" height="${h}" fill="transparent" data-tip="${p.tip || p.label}"${p.go ? html` data-go="${p.go}"` : ''}/>`;

export type LineOpts = {
  label: string,                                      // what the chart shows, for screen readers
  zero?: boolean,                                     // the scale starts at nothing (a running total), not at the lowest point (a balance)
  past?: { v: number[], name: string, now: string },  // what it is compared with, and both names for the key under the chart
  limit?: { v: number, name: string },                // a line across: a budget's amount, a cushion
  len?: number,                                       // points the drawing leaves room for (a month's days, though only some have passed)
  ticks?: Tick[],                                     // what is written under it, and where (otherwise the points' own labels, as many as fit)
  step?: boolean,                                     // flat between points: a balance that only moves on the days something happens
  ahead?: boolean,                                    // all of it is still to come: no dot for "now" at its end
  low?: string,                                       // marks the lowest point, with these words under it
  unit?: (v: number) => string,                       // how the amounts on the right are written, when not in the main currency
};
export function line(id: string, pts: Point[], o: LineOpts): Html | '' {
  const vals = pts.map(p => p.v).filter((v): v is number => v != null), past = o.past ? o.past.v : [];
  if ((vals.length < 2 && !o.past) || ![...vals, ...past].some(v => v)) return '';      // (a flat line at nothing says nothing)
  const { W, H } = box(), n = Math.max(o.len || 0, pts.length, past.length), base = H - PB, wide = W - PR - 6;
  const s = scale([...vals, ...past, ...(o.limit ? [o.limit.v] : [])], !!o.zero, o.low ? .2 : .12);
  const x = (i: number) => 3 + wide * (n < 2 ? .5 : i / (n - 1)), y = (v: number) => PT + (base - PT) * (s.hi - v) / (s.hi - s.lo);
  const steps = (v: number[]) => v.map((q, i) => i ? 'H' + f1(x(i)) + ' V' + f1(y(q)) : 'M' + f1(x(0)) + ' ' + f1(y(q))).join(' ');
  const path = (v: number[]) => o.step ? steps(v) : smoothPath(v.map((q, i) => [x(i), y(q)] as [number, number]));
  const last = vals.length - 1, d = vals.length > 1 ? path(vals) : '', floor = f1(Math.min(base, y(Math.max(s.lo, Math.min(0, s.hi)))));
  const slot = wide / Math.max(1, n - 1), edge = (i: number) => Math.max(0, Math.min(W - PR, x(i) - slot / 2));
  const at = (i: number, v: number) => html`<g class="fm-at"><line x1="${f1(x(i))}" x2="${f1(x(i))}" y1="${PT}" y2="${base}"/><circle cx="${f1(x(i))}" cy="${f1(y(v))}" r="5"/></g>`;
  // The lowest point, named where there is room for the words: under it, kept inside the drawing
  const li = o.low ? vals.indexOf(Math.min(...vals)) : -1, half = o.low ? o.low.length * 3.2 : 0, lx = li < 0 ? 0 : Math.max(half, Math.min(W - PR - half, x(li)));
  const low = li < 0 ? '' : html`<circle class="fm-low" cx="${f1(x(li))}" cy="${f1(y(vals[li]))}" r="4"/><text class="fm-lowt" x="${f1(lx)}" y="${f1(Math.min(base - 6, y(vals[li]) + 20))}" text-anchor="middle">${o.low}</text>`;
  const hits = htmlList(Array.from({ length: n }, (_, i) => {
    const p = pts[i], q = past[i] ?? null;
    if (!p && q == null) return '';
    return html`${hit(p || { label: '', v: null }, edge(i), i === n - 1 ? W - PR : edge(i + 1), base)}${p && p.v != null ? at(i, p.v) : ''}`;
  }));
  return html`<svg class="lines fm-line" viewBox="0 0 ${W} ${H}" role="img" aria-label="${o.label}"><defs><linearGradient id="fm-${
    id
    }" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity=".2"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>${
    frame(s, W, H, y, o.unit)}${o.limit ? html`<line class="fm-lim" x1="0" x2="${W - PR}" y1="${f1(y(o.limit.v))}" y2="${f1(y(o.limit.v))}"/>` : ''}${
    past.length > 1 ? html`<path class="fm-past" d="${path(past)}" fill="none"/>` : ''}${
    d ? html`<path class="area" d="${d} L${f1(x(last))} ${floor} L${f1(x(0))} ${floor} Z" fill="url(#fm-${id})"/><path class="draw" pathLength="1" d="${
      d}" fill="none" stroke="var(--accent)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>` : ''
    }${
    vals.length && !o.ahead ? html`<circle class="pace-dot fm-dot" cx="${f1(x(last))}" cy="${f1(y(vals[last]))}" r="4.5"/>` : ''}${low}${
    names(n, i => pts[i] ? pts[i].label : '', x, W, H, true, () => false, o.ticks, W < 500 ? 4 : 7)}${hits}</svg>${
    o.past ? key([[o.past.now, ''], [o.past.name, 'past']]) : o.limit ? key([[o.label, ''], [o.limit.name, 'lim']]) : ''}`;
}
// The names of what is drawn, when there is more than one thing
const key = (xs: [string, string][]) => html`<div class="legend fm-key">${htmlList(xs.map(([name, cls]) => html`<span><i class="${cls}"></i>${name}</span>`))}</div>`;

export type BarOpts = {
  label: string,
  limit?: (number | null)[],      // each bar's own mark (a month's budget)
  limitName?: string, name?: string,
  thin?: boolean,                 // many: the days of a month
  pick?: boolean,                 // only the bars that are `on` stand out, also when none is (days with a bill still to pay)
  low?: boolean,                  // half as tall, over a list
  ticks?: Tick[],                 // what is written under it, and where
  unit?: (v: number) => string,   // how amounts are written, when not in the main currency
};
// The bar you're on (`on`) in the accent, the others quieter. With none picked out, days are all in the accent (unless `pick`) and months a step under it
export function bars(pts: Point[], o: BarOpts): Html | '' {
  const vals = pts.map(p => p.v || 0), lim = (o.limit || []).filter((v): v is number => v != null && v > 0); if (!pts.length || !vals.some(v => v)) return '';
  const { W, H } = box(o.low), n = pts.length, base = H - PB, wide = W - PR, slot = wide / n, bw = Math.min(o.thin ? 12 : 18, Math.max(3, slot * (o.thin ? .58 : .5)));
  const top = o.thin ? ceiling(vals) : 0, s = scale([...vals.map(v => top ? Math.min(v, top) : v), ...lim], true); if (top && s.hi > top) { s.hi = top; s.at = s.at.filter(v => v <= top); }
  const y = (v: number) => PT + (base - PT) * (s.hi - v) / (s.hi - s.lo), zero = y(0), x = (i: number) => slot * i + slot / 2, some = pts.some(p => p.on);
  const body = htmlList(pts.map((p, i) => {
    const v = p.v || 0, cut = !!top && v > top, h = cut ? zero : Math.max(v ? Math.min(3, bw) : 0, Math.abs(y(v) - zero)), l = o.limit && o.limit[i], end = x(i) > wide - 60;
    const bar = !v ? '' : html`<path class="bar${v < 0 ? ' neg' : ''}${cut ? ' cut' : ''}" style="--j:${
      o.thin ? (i / 4).toFixed(1) : i};transform-origin:50% ${v < 0 ? 0 : 100}%" ${barAttrs(x(i) - bw / 2, v < 0 ? zero : zero - h, bw, h, v < 0)}/>`;
    return html`<g class="fm-col${p.on || (!some && o.thin && !o.pick) ? ' on' : ''}">${
      bar}${
      cut ? html`<text class="fm-lowt" x="${f1(x(i) + (end ? -1 : 1) * (bw / 2 + 8))}" y="12" text-anchor="${end ? 'end' : 'start'}">${money0(v)}</text>` : ''
      }${
      l ? html`<line class="fm-mark" x1="${f1(x(i) - bw / 2 - 4)}" x2="${f1(x(i) + bw / 2 + 4)}" y1="${f1(y(l))}" y2="${f1(y(l))}"/>` : ''}${
      hit(p, slot * i, slot * (i + 1), base)}</g>`;
  }));
  return html`<svg class="lines fm-bars${some || o.thin ? '' : ' fm-even'}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${o.label}">${
    top ? raw('<defs><linearGradient id="fm-cut" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity="0"/><stop offset=".45" stop-color="var(--accent)"/></linearGradient></defs>') : ''
    }${
    frame(s, W, H, y, o.unit)}${body}${names(n, i => pts[i].label, x, W, H, false, i => !!pts[i].on, o.ticks)}</svg>${
    lim.length && o.limitName ? key([[o.name || '', 'on'], [o.limitName, 'mark']]) : ''}`;
}

/* ---------- The lists ---------- */
export type Row = {
  name: unknown, value?: unknown,
  note?: unknown,                 // a small word before the amount (how much it changed)
  sub?: unknown,                  // a second, quiet line under the name
  lead?: unknown,                 // a picture before the name (a payee's avatar)
  pct?: number, tone?: '' | 'good' | 'warn' | 'over', mark?: number,      // a bar under it, its colour, and where today falls on it
  href?: string, click?: Html,    // opens a page, or runs a handler (a literal data-onclick, see core/events.ts)
  act?: unknown,                  // one small button at the end (Record). Only with a row that isn't itself a button
  color?: string,                 // a category's own: its bar's, or a dot before the name where there is no bar
  off?: boolean,                  // done with: quieter
  ctx?: string,                   // what it is about, for its right-click menu, when its link doesn't say (features/menuitems.ts)
};
export function row(r: Row) {
  const bar = r.pct == null ? ''
    : html`<span class="track"><span class="fill ${r.tone === undefined ? 'fm-f' : r.tone}" style="width:${
      Math.max(r.pct > 0 ? 1.5 : 0, Math.min(100, r.pct)).toFixed(1)}%"></span>${
      r.mark == null ? '' : html`<i class="fm-today" style="left:${Math.max(0, Math.min(100, r.mark)).toFixed(1)}%"></i>`}</span>`;
  const main = html`${r.lead ? html`<span class="fm-lead">${r.lead}</span>` : ''}<span class="fm-tx"><span class="name">${r.color && r.pct == null ? raw('<i class="cat-dot" aria-hidden="true"></i>') : ''}${r.name}</span>${
    r.sub ? html`<span class="sub-s">${r.sub}</span>` : ''}</span>${r.note ? html`<span class="fm-note sub-s">${r.note}</span>` : ''}${
    r.value == null ? '' : html`<span class="num">${r.value}</span>`}`;
  const ctx = html`${r.ctx ? html` data-ctx="${r.ctx}"` : ''}${r.color ? html` style="--cat:${r.color}"` : ''}`, cls = 'fm-row' + (r.pct == null ? '' : ' fm-barred') + (r.off ? ' fm-off' : '');
  if (r.act) return html`<div class="${cls}"${ctx}>${r.href ? html`<a class="fm-main" href="${r.href}">${main}</a>` : r.click ? html`<button type="button" class="fm-main" ${r.click}>${main}</button>` : html`<span class="fm-main">${main}</span>`}${r.act}${bar}</div>`;
  if (r.href) return html`<a class="${cls}"${ctx} href="${r.href}">${main}${bar}</a>`;
  if (r.click) return html`<button type="button" class="${cls}"${ctx} ${r.click}>${main}${bar}</button>`;
  return html`<div class="${cls}"${ctx}>${main}${bar}</div>`;
}
// two: side by side on a wide screen, read down the first column and then the second. add: the last row, which makes a new one (plus: false when it only brings more)
export const rows = (xs: Row[], o: { two?: boolean, add?: { label: string, click: Html, plus?: boolean } } = {}) => {
  const n = xs.length + (o.add ? 1 : 0);
  return html`<div class="fm-rows${o.two && n > 3 ? ' fm-two' : ''}"${o.two && n > 3 ? html` style="--n:${Math.ceil(n / 2)}"` : ''}>${
    htmlList(xs.map(row))}${
    o.add ? html`<button type="button" class="fm-row fm-new" ${o.add.click}><span class="name">${
      o.add.plus === false ? '' : '+ '}${t(o.add.label)}</span></button>` : ''
    }</div>`;
};
export const card = (title: unknown, body: unknown, o: { link?: { href: string, label: string }, aside?: unknown, cls?: string, id?: string } = {}) =>
  html`<section class="panel fm-card${o.cls ? ' ' + o.cls : ''}"${o.id ? html` id="${o.id}"` : ''}><div class="fm-h"><h2>${title}</h2>${o.link ? html`<a class="link" href="${o.link.href}">${o.link.label}</a>` : o.aside || ''}</div>${body}</section>`;
export const cards = (...xs: unknown[]) => { const on = xs.filter(x => x && String(x)); return on.length ? html`<div class="fm-lists fm-l${on.length}">${htmlList(on)}</div>` : ''; };
// A chart, a figure or a list that isn't in yet
export const waitChart = html`<div class="sk fm-sk"></div>`, waitValue = html`<span class="sk fm-skn"></span>`, waitRows = html`<div class="sk" style="height:240px" aria-busy="true"></div>`;
export const none = (text: string) => html`<p class="fm-none">${text}</p>`;
// Things that are there but not worth a look every time: shut until opened
export const more = (label: unknown, body: unknown) => html`<details class="fm-more"><summary>${label}</summary>${body}</details>`;
// The first n, and the rest shut under them (one or two over are just shown)
export function short(xs: Row[], n: number, two = false) {
  const k = xs.length > n + 2 ? n : xs.length;
  return html`${rows(xs.slice(0, k), { two })}${xs.length > k ? more(xs.length - k + ' more', rows(xs.slice(k), { two })) : ''}`;
}
// Transactions: the usual rows, so swipes, edits and loading more work as ever, with only who, what for and how much on show (money.css)
export const feed = (groups: Group[], o: { accountId?: string, empty: string, more?: boolean }) =>
  html`<section class="panel flush fm-feed">${txRows(groups, { accountId: o.accountId, empty: o.empty, cut: o.more })}${o.more ? html`<div class="more" id="feedMore"><span class="spin"></span>Loading older transactions…</div>` : ''}</section>`;
/* ---------- Months ---------- */
// The n months up to the one in view, oldest first; the last is the one you're on
export const monthsTo = (y: number, m: number, n: number) => Array.from({ length: n }, (_, i) => monthRange(y, m - n + 1 + i));
export const goMonth = (p: { y?: number, m?: number }) => 'at:' + p.y + ':' + p.m;       // shows that month on the page you're on (drill, features/polish.ts)

// The methods markup handlers call (see events.ts), added to App and to its type
const methods = {
  focusPick,
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
