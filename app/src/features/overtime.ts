// Reports: categories or tags, month by month, as bars or a line, up to five side by side. Every month's totals are read once, so picking another is instant.
import { type Html, html, htmlList, raw } from '../core/html';
import { barAttrs } from '../core/barshape';
import { SERIES, catColor } from '../core/feed';
import { ICON_X } from '../core/dom';
import { t as tr } from '../core/spanish';
import { rowSum, arr, el, money0, monthOf, monthRange, noneHref, parseIso, shortMoney, sumDiff, todayIso, txHref } from '../core/base';
import { insight, refundsIn } from './refunds';
import { barChart, niceMax, smoothPath, twoLines } from './charts';
import { pageOpt } from './pageopts';
import { panelHead } from '../core/ui';

type Span = { start: string, end: string, label: string };
type Item = { name: string, v: number[] };     // by key: c:id (a category, c:0 for none) or t:id (a tag)
export type OverTime = { months: Span[], items: Map<string, Item> };

// The report's own months, or the year up to the one month it shows. Months still to come are left out.
export function overMonths(months: Span[]): Span[] {
  if (months.length === 1) {
    const [y, m] = monthOf(parseIso(months[0].start));
    months = Array.from({ length: 12 }, (_, i) => monthRange(y, m - 11 + i)).map((mr, i) => ({ start: mr.start, end: mr.end, label: mr.short + (i === 0 || mr.m === 0 ? ' ’' + String(mr.y).slice(2) : '') }));
  }
  return months.filter(m => m.start <= todayIso());
}
export async function overData(months: Span[], refunds = refundsIn): Promise<OverTime> {
  const items = new Map<string, Item>();
  if (!months.length) return { months, items };
  const rs = refunds(months[0].start, months[months.length - 1].end);
  await Promise.all(months.map(async (mo, i) => {
    const [cats, none, tags] = await Promise.all([insight('/insight/expense/category', mo, rs), insight('/insight/expense/no-category', mo, rs), insight('/insight/expense/tag', mo, rs)]);
    const put = (key: string, name: string, v: number) => {
      const it = items.get(key) || { name, v: months.map(() => 0) };
      it.v[i] += v; items.set(key, it);     // (a row per currency, so they add up)
    };
    arr(cats).forEach(x => put('c:' + x.id, x.name, rowSum(x)));
    arr(tags).forEach(x => put('t:' + x.id, x.name, rowSum(x)));
    put('c:0', 'Uncategorized', sumDiff(none));
  }));
  return { months, items };
}

const MOST = 5;     // more side by side can't be told apart
let data: OverTime | null = null, picked: string[] = [];      // picked: until the app closes
const sum = (v: number[]) => v.reduce((s, x) => s + x, 0);
// The items with anything spent, biggest first
const spent = () => [...data!.items].filter(([, it]) => sum(it.v) > 0).sort((a, b) => sum(b[1].v) - sum(a[1].v));
// What is charted: the ones picked that have spending here, else the biggest category
function shown(list: [string, Item][]): [string, Item][] {
  const got = picked.map(k => list.find(x => x[0] === k)).filter(x => !!x);
  return got.length ? got : [list.find(([k]) => k[0] === 'c') || list[0]];
}
const href = (key: string, m: Span) => { const id = key.slice(2); return key === 'c:0' ? noneHref('category', m) : txHref({ [key[0] === 'c' ? 'category' : 'tag']: id }, m); };
// A category keeps its own colour; a tag, or a second one that would look the same, takes the first one free
function colors(on: [string, Item][]) {
  const used: string[] = [];
  return on.map(([k, it]) => {
    let c = k[0] === 'c' ? catColor(it.name) : '';
    if (!c || used.includes(c)) c = SERIES.find(x => !used.includes(x))!;
    used.push(c); return c;
  });
}
// Several side by side: a group of bars a month, or a line each
function compareChart(on: [string, Item][], line: boolean) {
  const { months } = data!, t = todayIso(), cs = colors(on), n = months.length;
  const W = innerWidth < 600 ? 360 : 640, H = innerWidth < 600 ? 220 : 260, pl = 46, pr = 8, pt = 10, base = H - 26;
  const max = niceMax(Math.max(100, ...on.flatMap(([, it]) => it.v)) / 4) * 4, slot = (W - pl - pr) / (line ? Math.max(1, n - 1) : n);
  const x = (i: number) => line ? pl + (n < 2 ? (W - pl - pr) / 2 : slot * i) : pl + slot * i + slot / 2, y = (v: number) => pt + (base - pt) * (1 - Math.max(0, v) / max);
  const grid = htmlList([0, 1, 2, 3, 4].map(k => { const v = max * k / 4, yy = y(v).toFixed(1); return html`<line x1="${pl}" x2="${W - pr}" y1="${yy}" y2="${yy}"/><text x="${pl - 8}" y="${(+yy + 4).toFixed(1)}" text-anchor="end" class="ax-amt">${shortMoney(v)}</text>`; }));
  const every = Math.max(1, Math.ceil(n / Math.floor((W - pl) / 52))), label = (i: number) => W < 600 ? months[i].label.split(' ’')[0] : months[i].label;
  const tick = (i: number) => (n - 1 - i) % every ? '' : html`<text x="${x(i).toFixed(1)}" y="${H - 6}" text-anchor="${line && i === n - 1 ? 'end' : line && !i ? 'start' : 'middle'}">${label(i)}</text>`;
  const tip = (i: number) => months[i].label + (months[i].end > t ? ' · so far' : '') + on.map(([, it]) => '\n' + it.name + ' ' + money0(it.v[i])).join('');
  const bw = Math.min(18, slot * .8 / on.length);
  const marks = line
    ? html`${htmlList(on.map(([, it], j) => html`<path class="draw" pathLength="1" d="${smoothPath(it.v.map((v, i) => [x(i), y(v)]))}" fill="none" stroke="${cs[j]}" stroke-width="2.4" stroke-linecap="round"/>`))}${
      htmlList(months.map((_, i) => { const a = Math.max(pl, x(i) - slot / 2), b = Math.min(W - pr, x(i) + slot / 2); return html`${tick(i)}<rect x="${a.toFixed(1)}" width="${(b - a).toFixed(1)}" y="0" height="${base}" fill="transparent" data-tip="${tip(i)}"/>`; }))}`
    : htmlList(months.map((m, i) => html`<g data-tip="${tip(i)}"><rect x="${(x(i) - slot / 2).toFixed(1)}" y="0" width="${slot.toFixed(1)}" height="${base}" fill="transparent"/>${
      htmlList(on.map(([k, it], j) => it.v[i] <= 0 ? '' : html`<path class="bar" style="--j:${i}" data-go="${href(k, m)}" ${
        barAttrs(x(i) + (j - on.length / 2) * bw, y(it.v[i]), bw * .88, Math.max(1.5, base - y(it.v[i])))} fill="${cs[j]}"${m.end > t ? raw(' opacity=".45"') : ''}/>`))}${tick(i)}</g>`));
  return html`<svg class="lines pairbars" viewBox="0 0 ${W} ${H}" role="img" aria-label="Category over time"><g class="grid">${grid}</g><line x1="${pl}" x2="${W - pr}" y1="${base}" y2="${base}" stroke="var(--line)"/>${marks}</svg>`;
}
function body(): Html | string {
  const list = spent();
  if (!list.length) return html`<div class="center-empty">Nothing spent in this period.</div>`;
  const on = shown(list), one = on.length === 1, { months } = data!, t = todayIso(), part = months.map(m => m.end > t);
  const line = pageOpt('reports', 'overStyle') === 'line' || months.length > 12;     // (bars for up to a year; more months than that only fit as a line)
  const option = (chosen: string) => ([k, x]: [string, Item]) => html`<option value="${k}"${k === chosen ? raw(' selected') : ''}>${x.name}</option>`;
  const groups = (l: [string, Item][], chosen = '') => ['c', 'Categories', 't', 'Tags'].map((kind, i, all) => {
    const g = i % 2 ? [] : l.filter(([k]) => k[0] === kind);
    return g.length ? html`<optgroup label="${tr(all[i + 1])}">${htmlList(g.map(option(chosen)))}</optgroup>` : '';
  });
  const others = list.filter(x => !on.includes(x));
  const add = others.length && on.length < MOST ? html`<select data-onchange="App.reportOverTimeAdd(this.value)" style="width:auto;max-width:100%" aria-label="Compare with…"><option value="">${tr('Compare with…')}</option>${htmlList(groups(others))}</select>` : '';
  let head: Html, pic: Html | string;
  if (one) {
    const [key, it] = on[0], full = it.v.filter((_, i) => !part[i]), avg = full.length ? sum(full) / full.length : sum(it.v);     // (the month still running would pull it down)
    const pts = months.map((m, i) => ({ label: m.label, v: it.v[i], go: href(key, m), part: part[i] }));
    pic = line ? twoLines(pts.map(p => ({ label: p.label, a: p.v, b: 0, go: p.go })), [it.name, ''], [colors(on)[0], ''], 'Category over time')
      : html`<div style="--cat:${colors(on)[0]}">${barChart(innerWidth < 600 ? pts.map(p => ({ ...p, label: p.label.split(' ’')[0] })) : pts, v => money0(v), 'Category over time')}</div>`;     // (no room for the year on a phone)
    head = html`<div class="ot-picks"><select data-onchange="App.reportOverTime(this.value)" style="width:auto;max-width:100%" aria-label="Category or tag">${htmlList(groups(list, key))}</select>${add}</div><p class="lead">${
      money0(sum(it.v))} · ${tr('{amount} a month on average', { amount: money0(avg) })}</p>`;
  } else {
    const cs = colors(on);
    head = html`<div class="saved-reports ot-picks">${htmlList(on.map(([k, it], j) => html`<span class="chip"><i style="background:${cs[j]}"></i>${it.name} · ${money0(sum(it.v))}<button type="button" data-key="${k}" aria-label="${
      tr('Remove {name}', { name: it.name })}" data-onclick="App.reportOverTimeDrop(this.dataset.key)">${ICON_X}</button></span>`))}${add}</div>`;
    pic = compareChart(on, line);
  }
  return html`${head}${pic}`;
}
export function overPanel(d: OverTime) {
  data = d;
  return html`<section class="panel chart" style="margin-bottom:var(--card-gap)">${panelHead('Category over time', 'Month by month')}<div id="overTime">${body()}</div></section>`;
}
const redraw = () => { el('overTime').innerHTML = String(body()); };
const keys = () => shown(spent()).map(x => x[0]);
export function reportOverTime(key: string) { picked = [key]; redraw(); }
export function reportOverTimeAdd(key: string) { if (key) { picked = [...keys(), key].slice(0, MOST); redraw(); } }
export function reportOverTimeDrop(key: string) { picked = keys().filter(k => k !== key); redraw(); }
