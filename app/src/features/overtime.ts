// Reports: one category or tag, month by month, as bars or a line. Every month's totals are read once, so picking another is instant.
import { type Html, html, htmlList, raw } from '../core/html';
import { t as tr } from '../core/spanish';
import { absDiff, arr, el, money0, monthOf, monthRange, noneHref, parseIso, sumDiff, todayIso, txHref } from '../core/base';
import { insight, refundsIn } from './refunds';
import { barChart, twoLines } from './charts';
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
export async function overData(months: Span[]): Promise<OverTime> {
  const items = new Map<string, Item>();
  if (!months.length) return { months, items };
  const rs = refundsIn(months[0].start, months[months.length - 1].end);
  await Promise.all(months.map(async (mo, i) => {
    const [cats, none, tags] = await Promise.all([insight('/insight/expense/category', mo, rs), insight('/insight/expense/no-category', mo, rs), insight('/insight/expense/tag', mo, rs)]);
    const put = (key: string, name: string, v: number) => {
      const it = items.get(key) || { name, v: months.map(() => 0) };
      it.v[i] += v; items.set(key, it);     // (a row per currency, so they add up)
    };
    arr(cats).forEach(x => put('c:' + x.id, x.name, absDiff(x)));
    arr(tags).forEach(x => put('t:' + x.id, x.name, absDiff(x)));
    put('c:0', 'Uncategorized', sumDiff(none));
  }));
  return { months, items };
}

let data: OverTime | null = null, picked = '';      // picked: until the app closes
const sum = (v: number[]) => v.reduce((s, x) => s + x, 0);
// The items with anything spent, biggest first
const spent = () => [...data!.items].filter(([, it]) => sum(it.v) > 0).sort((a, b) => sum(b[1].v) - sum(a[1].v));
function body(): Html | string {
  const list = spent();
  if (!list.length) return html`<div class="center-empty">Nothing spent in this period.</div>`;
  const [key, it] = list.find(([k]) => k === picked) || list.find(([k]) => k[0] === 'c') || list[0];
  const { months } = data!, t = todayIso(), part = months.map(m => m.end > t);
  const full = it.v.filter((_, i) => !part[i]), avg = full.length ? sum(full) / full.length : sum(it.v);     // (the month still running would pull it down)
  const href = (m: Span) => { const id = key.slice(2); return key === 'c:0' ? noneHref('category', m) : txHref({ [key[0] === 'c' ? 'category' : 'tag']: id }, m); };
  const pts = months.map((m, i) => ({ label: m.label, v: it.v[i], go: href(m), part: part[i] }));
  // (bars for up to a year; more months than that only fit as a line)
  const pic = pageOpt('reports', 'overStyle') === 'line' || pts.length > 12
    ? twoLines(pts.map(p => ({ label: p.label, a: p.v, b: 0, go: p.go })), [it.name, ''], ['var(--spend)', ''], 'Category over time')
    : barChart(innerWidth < 600 ? pts.map(p => ({ ...p, label: p.label.split(' ’')[0] })) : pts, v => money0(v), 'Category over time');     // (no room for the year on a phone)
  const option = ([k, x]: [string, Item]) => html`<option value="${k}"${k === key ? raw(' selected') : ''}>${x.name}</option>`;
  const group = (kind: string, label: string) => { const g = list.filter(([k]) => k[0] === kind); return g.length ? html`<optgroup label="${tr(label)}">${htmlList(g.map(option))}</optgroup>` : ''; };
  return html`<select data-onchange="App.reportOverTime(this.value)" style="width:auto;max-width:100%;margin-bottom:8px" aria-label="Category or tag">${group('c', 'Categories')}${group('t', 'Tags')}</select><p class="lead">${
    money0(sum(it.v))} · ${tr('{amount} a month on average', { amount: money0(avg) })}</p>${pic}`;
}
export function overPanel(d: OverTime) {
  data = d;
  return html`<section class="panel chart" style="margin-bottom:var(--card-gap)">${panelHead('Category over time', 'Month by month')}<div id="overTime">${body()}</div></section>`;
}
export function reportOverTime(key: string) { picked = key; el('overTime').innerHTML = String(body()); }
