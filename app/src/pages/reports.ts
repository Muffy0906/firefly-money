import { type Html, html, htmlList } from '../core/html';
import { t as tr } from '../core/spanish';
import { getAll } from '../core/api';
import { apart, arrive, gone, sorry, waitBox, waitNum, waitPanel } from '../core/arrive';
import { absDiff, type ApiData, App, arr, el, fmtDate, fmtDay, money, money0, monthOf, monthRange, noneHref, nowMonth, parseIso, type Range, S, sumDiff, todayIso, txHref, weekdayOf } from '../core/base';
import { head, ICON_DOWN, ICON_X, monthNav, openMenu, opt, toast } from '../core/dom';
import { LS, addDays, daysBetween, saveBlob } from '../core/helpers';
import { type Account, isAsset, isLiab, normAccount } from '../core/lists';
import { SETTLE, VIEWS, hashWith, parseHash, route } from '../core/router';
import { cashFlow } from './overview';
import { catColors } from '../features/catcolors';
import { insight, lessRefundTx, refundsIn } from '../features/refunds';
import { activityPanel, activityWeeks, barChart, pairBars, shareChart, twoLines, type LinePoint } from '../features/charts';
import { customizeButton, pageCard, pageOpt } from '../features/pageopts';
import { catColor, normGroup } from '../core/feed';
import { feesIn, feesPanel, lastTwelve, type Fees } from '../features/moneyhealth';
import { trendsHtml } from '../features/trends';
import { type Month, loadMonth, monthReport, monthSince, paidBy, payLink, paySources } from '../features/monthreport';
import { panelHead } from '../core/ui';

// Each account's balance on one day, from two list requests (assets, liabilities) rather than one per account.
// The net worth chart asks for the same lists, so they're often already saved.
async function balancesOn(own: Account[], date: string): Promise<(number | null)[]> {
  const [as, ls] = await Promise.all([getAll('/accounts', { type: 'asset', date }), getAll('/accounts', { type: 'liabilities', date })]);
  const by = new Map([...as, ...ls].map(x => [String(x.id), normAccount(x).balance]));      // in the main currency (core/fx.ts)
  return own.map(a => by.get(String(a.id)) ?? null);
}

/* ================= Reports =================
   The month picked in the app, with what one month can say (features/monthreport.ts), or a longer range from the address:
   preset=last-3, this-year, last-year or last-12, or start and end dates */
export function reportRange(q: Record<string, string>): Range & { preset: string, month?: Month } {
  const [y, m] = nowMonth();
  const P: Record<string, string[]> = {
    'this-month': [monthRange(y, m).start, monthRange(y, m).end], 'last-month': [monthRange(y, m - 1).start, monthRange(y, m - 1).end],
    'last-3': [monthRange(y, m - 2).start, monthRange(y, m).end], 'this-year': [y + '-01-01', y + '-12-31'],
    'last-year': [(y - 1) + '-01-01', (y - 1) + '-12-31'], 'last-12': [monthRange(y, m - 11).start, monthRange(y, m).end],
  };
  if (q.start && q.end) return { start: q.start, end: q.end, preset: '' };
  if (q.preset && Object.hasOwn(P, q.preset)) return { start: P[q.preset][0], end: P[q.preset][1], preset: q.preset };
  const month = S.all ? monthRange(y, m) : monthRange(S.y, S.m);      // (All time has no single month, so it counts as this one)
  return { start: month.start, end: month.end, preset: '', month };
}
// An address with the dates of one month (a saved report, a chart, an answer in the search) picks that month instead,
// so the month picker shows it and steps on from there
SETTLE.reports = ({ q }) => {
  const R = reportRange(q);
  if (R.month || monthSpan(R.start, R.end) !== 1) return;
  S.all = false; [S.y, S.m] = monthOf(parseIso(R.start));
  return '#/reports' + (q.cmp ? '?cmp=' + q.cmp : '');
};
// The report of one month (the Overview's row in the first days of the next one, a month on the Timeline)
function reportMonth(y: number, m: number) { S.all = false; S.y = y; S.m = m; location.hash = '#/reports'; }
// The period to compare with: the months (or the same number of days) just before, or the same dates a year earlier
export function compareRange(start: string, end: string, kind: string) {
  if (kind === 'prev') {
    const k = monthSpan(start, end);
    if (k) { const [y, m] = monthOf(parseIso(start)); return { start: monthRange(y, m - k).start, end: monthRange(y, m - 1).end }; }
    const n = daysBetween(start, end) + 1; return { start: addDays(start, -n), end: addDays(start, -1) };
  }
  if (kind === 'year') {
    const back = (d: string) => { const y = +d.slice(0, 4) - 1, md = d.slice(5) === '02-29' ? '02-28' : d.slice(5); return y + '-' + md; };
    return { start: back(start), end: back(end) };
  }
  return null;
}
// How many whole months (as Settings sets them) start..end covers, or 0 if it doesn't line up with months
export function monthSpan(start: string, end: string) {
  const [y, m] = monthOf(parseIso(start));
  if (monthRange(y, m).start !== start) return 0;
  for (let k = 1; k <= 36; k++) { const e = monthRange(y, m + k - 1).end; if (e === end) return k; if (e > end) return 0; }
  return 0;
}
const pctChange = (now: number, was: number) => was ? Math.round((now - was) / was * 100) : null;
// "vs $1,200 · +12%": tone says whether going up is good (income) or not (spending)
function vsLine(now: number, was: number | undefined, upGood: boolean) {
  if (was == null) return '';
  const p = pctChange(now, was), up = now > was, cls = Math.abs(now - was) < 1 ? 'neutral' : up === upGood ? 'pos' : 'neg';
  return html`vs ${money0(was)}${p != null && Math.abs(now - was) >= 1 ? html` · <span class="${cls}">${p > 0 ? '+' : ''}${p}%</span>` : ''}`;
}
const RING_ROWS = 6;     // categories listed beside the ring at the top
type ShareRow = { name: string, v: number, href?: string, sub?: Html, color?: string };
// (a category is the same colour here as everywhere)
const inColor = (rows: ShareRow[]): ShareRow[] => rows.map(x => ({ ...x, color: catColor(x.name) }));
// Earned and spent through a one-month period, day by day and adding up. Taken from the transactions, then scaled so
// each line ends on the period's total (which nets refunds off spending, see refunds.ts).
async function dailyRunning(start: string, end: string): Promise<LinePoint[]> {
  const gs = (await getAll('/transactions', { start, end, type: 'all' })).map(normGroup), inc: Record<string, number> = {}, out: Record<string, number> = {};
  gs.forEach(g => { const d = String(g.date).slice(0, 10); if (g.type === 'deposit') inc[d] = (inc[d] || 0) + g.total; if (g.type === 'withdrawal') out[d] = (out[d] || 0) + g.total; });
  const last = end > todayIso() ? todayIso() : end, pts: LinePoint[] = [];
  let a = 0, b = 0;
  for (let d = start; d <= last; d = addDays(d, 1)) { a += inc[d] || 0; b += out[d] || 0; pts.push({ label: fmtDay(d), a, b, go: txHref({}, { start: d, end: d }) }); }
  return pts;
}
function scaleTo(pts: LinePoint[], earned: number, spent: number) {
  const n = pts[pts.length - 1], ka = n && n.a ? earned / n.a : 1, kb = n && n.b ? spent / n.b : 1;
  return pts.map(p => ({ label: p.label, a: p.a * ka, b: p.b * kb, go: p.go }));
}
// Earned vs. spent as lines (day by day for a month, else month by month) and where the spending went as a donut
// (Customize: the lines, bars of each month (a week for a one-month report), or what was kept of each)
function overviewRow(got: LinePoint[] | undefined, daily: boolean, cats: ShareRow[], spent: number, R: Range, usual: Html | undefined, lost: { lines: boolean, ring: boolean }) {
  const pts = got || [], style = pageOpt('reports', 'trend'), by = daily ? weeks(pts) : pts, unit = daily ? 'Week by week' : 'Month by month';
  const pic = style === 'bars' ? pairBars(by, ['Earned', 'Spent'], ['var(--income)', 'var(--spend)'], 'Earned and spent over the period')
    : style === 'net' ? barChart(by.map(p => ({ label: p.label, v: p.a - p.b, go: p.go })), v => (v < 0 ? '−' : '') + money0(Math.abs(v)), 'What you kept over the period')
    : twoLines(pts, ['Earned', 'Spent'], ['var(--income)', 'var(--spend)'], 'Earned and spent over the period');
  const lead = style === 'net' ? unit + ' · earned minus spent' : style === 'bars' ? unit : (daily ? 'Adding up day by day' : 'Month by month') + (matchMedia?.('(hover: none)').matches ? '' : ' · hover the chart to compare');
  const lines = pageCard('reports', 'lines') && (!got || lost.lines || pts.length > 1) ? html`<section class="panel chart"><h2>${style === 'net' ? 'What you kept' : 'Earned vs. spent'}</h2>${lost.lines ? sorry() : html`<p class="lead">${lead}</p>${got ? pic : waitBox(240)}`}</section>` : '';
  const chart = !pageCard('reports', 'ring') ? '' : lost.ring ? sorry() : shareChart(cats, html`<span class="eyebrow">Spent</span><strong class="num" data-count="${spent}">${money0(spent)}</strong>`, 'Spending by category', { limit: RING_ROWS, ring: pageOpt('reports', 'share') !== 'bars', go: txHref({ type: 'withdrawal' }, R) });
  const ring = chart ? html`<section class="panel">${usual ? panelHead('Where it went', usual, { href: '#/categories', label: 'Categories' }) : panelHead('Where it went', 'Spending by category')}${chart}</section>` : '';
  return lines || ring ? html`<div class="report-top${lines && ring ? '' : ' one'}">${lines}${ring}</div>` : '';
}
// A month's running totals as weeks: what came in and went out in each seven days (the last week may be shorter)
function weeks(pts: LinePoint[]): LinePoint[] {
  const day = (p: LinePoint) => new URLSearchParams((p.go || '').split('?')[1] || '').get('start') || '';
  const out: LinePoint[] = [];
  for (let i = 0; i < pts.length; i += 7) {
    const last = pts[Math.min(pts.length, i + 7) - 1], before = i ? pts[i - 1] : { a: 0, b: 0 };
    const s0 = day(pts[i]), s1 = day(last);
    out.push({ label: pts[i].label + (last !== pts[i] ? '–' + last.label.replace(/^\D+/, '') : ''), a: last.a - before.a, b: last.b - before.b, go: s0 && s1 ? txHref({}, { start: s0, end: s1 }) : undefined });
  }
  return out;
}
type Buy = { date: string, amount: number };
const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], WD_LONG = ['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays'];
// Spending by the day of the week: the total each weekday, and the average for one of them
function weekdayPanel(buys: Buy[], start: string, end: string) {
  const tot = Array(7).fill(0), count = Array(7).fill(0), last = end > todayIso() ? todayIso() : end;
  buys.forEach(b => { tot[weekdayOf(parseIso(b.date.slice(0, 10)))] += b.amount; });
  for (let d = start, i = 0; d <= last && i < 1200; d = addDays(d, 1), i++) count[weekdayOf(parseIso(d))]++;
  if (!buys.length) return '';
  const avg = tot.map((v, i) => count[i] ? v / count[i] : 0), top = avg.indexOf(Math.max(...avg));
  return html`<section class="panel chart">${panelHead('Spending by weekday', html`Most on ${WD_LONG[top]}: about ${money0(avg[top])} each`)}${barChart(avg.map((v, i) => ({ label: WD[i], v })), v => money0(v), 'Average spending on each day of the week', { w: 320, h: 180 })}</section>`;
}
// A typical day: the average, how many days had no purchases, and the biggest days
function dailyPanel(buys: Buy[], start: string, end: string, spent: number) {
  const last = end > todayIso() ? todayIso() : end, days = Math.max(1, daysBetween(start, last) + 1), by = new Map<string, number>();
  buys.forEach(b => { const d = b.date.slice(0, 10); by.set(d, (by.get(d) || 0) + b.amount); });
  if (!by.size) return '';
  const top = [...by].sort((a, b) => b[1] - a[1]).slice(0, 3), free = Math.max(0, days - by.size);
  return html`<section class="panel">${panelHead('Average day', html`Over ${days} day${days === 1 ? '' : 's'}`)}<div class="total num">${money0(spent / days)}</div><div class="list"><div class="row"><span class="name">${tr('Days with no purchases')}</span><span class="num">${free}</span></div>${htmlList(top.map(([d, v], i) => html`<a class="row" href="${txHref({ type: 'withdrawal' }, { start: d, end: d })}"><span class="name">${i ? tr('Next biggest') : tr('Biggest day')} · ${fmtDay(d)}</span><span class="num">${money0(v)}</span></a>`))}</div></section>`;
}
const CMP_LABEL: Record<string, string> = { prev: 'the period before', year: 'the same dates last year' };
// The report as CSV, rebuilt each time the page is drawn
let csvRows: (string | number)[][] = [];
// (a spreadsheet would run a name starting with =, +, - or @ as a formula, so it gets an apostrophe in front)
const csvCell = (v: string | number) => {
  if (typeof v === 'number') return v.toFixed(2);
  const s = /^[=+\-@\t\r]/.test(v) ? "'" + v : v;
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
export const toCsv = (rows: (string | number)[][]) => rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
function reportCsv() { saveBlob(new Blob([toCsv(csvRows)], { type: 'text/csv' }), 'money-report-' + todayIso() + '.csv'); }
// Saved reports: a name and the page's query (range, preset and comparison), synced like other settings
type SavedReport = { id: string, name: string, q: string };
// (this month is saved as "this month"; one picked further back keeps its dates)
function reportQuery() {
  const { q } = parseHash(), { month } = reportRange(q);
  if (!month) return location.hash.split('?')[1];
  return (month.start === monthRange(...nowMonth()).start ? 'preset=this-month' : 'start=' + month.start + '&end=' + month.end) + (q.cmp ? '&cmp=' + q.cmp : '');
}
function saveReport(f: HTMLFormElement & { n: HTMLInputElement }) {
  const name = f.n.value.trim(), q = reportQuery();
  if (!name) return;
  LS.set('savedReports', [...(LS.get('savedReports', []) as SavedReport[]).filter(s => s.name !== name), { id: Date.now().toString(36), name, q }]);
  toast('Saved “' + name + '”'); route();
}
function deleteReport(id: string) { LS.set('savedReports', (LS.get('savedReports', []) as SavedReport[]).filter(s => s.id !== id)); route(); }
const delta = (d: number, upGood: boolean) => Math.abs(d) < 1 ? html`<span class="neutral">same</span>` : html`<span class="${d > 0 === upGood ? 'pos' : 'neg'}">${d > 0 ? '+' : '−'}${money0(Math.abs(d))}</span>`;
// A card or a CSV row whose numbers couldn't be read says so, instead of $0 (core/arrive.ts)
const lostCard = (title: string) => html`<section class="panel"><h2>${title}</h2>${sorry()}</section>`, NOT_LOADED = 'Not loaded';
// Sections with nothing in the period, listed on one line under the others instead of each taking a card
let emptyTables: string[] = [];
const listJoin = (xs: string[]) => xs.length > 1 ? xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1] : xs.join('');
// A breakdown as a donut and coloured bars (the spending categories only as bars: the donut at the top shows them)
function shareTable(title: string, rows: ShareRow[], opts: any = {}) {
  const R: Range = opts.range;
  rows = rows.filter(r => r.v > 0).sort((a, b) => b.v - a.v);
  const show = pageCard('reports', opts.card);     // a card taken off under Customize still goes in the CSV
  if (opts.lost) { csvRows.push([title, NOT_LOADED]); return show ? lostCard(title) : ''; }
  if (!rows.length) { if (show) emptyTables.push(title); return ''; }
  const total = rows.reduce((s, r) => s + r.v, 0);
  const prev: Map<string, number> | undefined = opts.prev;
  csvRows.push(...rows.map(r => [title, r.name, r.v, ...(prev ? [prev.get(r.name) || 0] : [])]));
  if (!show) return '';
  // The ring at the top already lists the biggest: without a comparison to add, only the ones after them go here
  const skip = opts.above && !prev ? RING_ROWS : 0;
  if (skip && rows.length <= skip + 1) return '';
  const items = rows.map(r => ({ ...r, sub: prev ? html`${money0(r.v)} · ${delta(r.v - (prev.get(r.name) || 0), !!opts.good)}` : r.sub || money0(r.v) }));
  const chart = shareChart(items, html`<span class="eyebrow">${opts.good ? 'Earned' : 'Total'}</span><strong class="num">${money0(total)}</strong>`, title, { skip, limit: skip + Math.min(opts.limit || 99, pageOpt('reports', 'rows')), ring: pageOpt('reports', 'share') !== 'bars' && !opts.above, go: R && !opts.tagged ? txHref({ type: opts.good ? 'deposit' : 'withdrawal' }, R) : undefined });
  if (skip) { const v = rows.slice(skip).reduce((s, r) => s + r.v, 0); return html`<section class="panel"><div class="panel-head"><h2>Smaller categories</h2><span class="num">${money0(v)}</span></div><p class="lead">After the biggest ${skip} in “Where it went”</p>${chart}</section>`; }
  const all = R && !opts.tagged ? txHref({ type: opts.good ? 'deposit' : 'withdrawal' }, R) : '';
  return html`<section class="panel"><div class="panel-head"><h2>${title}</h2>${all ? html`<a class="num go-num" href="${all}" title="See these transactions">${money0(total)}</a>` : html`<span class="num">${money0(total)}</span>`}</div><p class="lead">${opts.lead || ''}</p>${chart}</section>`;
}
// Fees and interest over the last 12 months, whatever dates the report covers. Nothing is shown if Firefly can't say.
async function feesData(): Promise<Fees | null> {
  try {
    const t = todayIso(), gs = (await getAll('/transactions', { start: lastTwelve(t)[0].key + '-01', end: t, type: 'withdrawal' })).map(normGroup);
    return feesIn(gs.flatMap(g => g.splits.map(x => ({ type: x.type, date: String(x.date), amount: x.amount, description: x.description, category: x.category || '', destination_id: x.destination_id, destination_name: x.destination_name }))), t);
  } catch (e) { return null; }
}
VIEWS.reports = async (r, paint) => {
  const each = apart(paint), read = each.read, L = await each.lists();      // one read that fails takes only its own cards with it
  const R = reportRange(r.q), M = R.month, t = todayIso(), p = { start: R.start, end: R.end }, cmp = r.q.cmp || '', C = compareRange(R.start, R.end, cmp);
  const saved = LS.get('savedReports', []) as SavedReport[];
  const sameAs = (q: string) => { const o = Object.fromEntries(new URLSearchParams(q)), x = reportRange(o); return x.start === R.start && x.end === R.end && (o.cmp || '') === cmp; };
  const presetBtn = (k: string, l: string) => html`<a class="btn small${R.preset === k ? ' primary' : ''}" href="${hashWith({ preset: k, start: '', end: '' })}">${l}</a>`;
  // The title row and, under it, the period: a month (stepped like on the other pages) or a longer range
  const top = (off = '', csvOff = off, cmpLost = false) => html`${head('Reports', fmtDate(R.start) + ' – ' + fmtDate(R.end), html`<select data-onchange="App.reportCompare(this.value)" style="width:auto" data-fold aria-label="Compare with"${off}>${opt('', M ? 'vs. usual' : 'No comparison', cmp)}${opt('prev', 'vs. period before', cmp)}${opt('year', 'vs. last year', cmp)}</select><button class="btn" data-fold data-onclick="App.reportSaveOpen()"${off}>Save</button><button class="btn" data-fold data-onclick="App.reportCsv()"${csvOff}>CSV</button><button class="btn" data-fold data-onclick="App.print()"${off}>Print</button>${customizeButton('reports', true)}`)}${C ? html`<p class="sub-s" style="margin:-10px 0 16px">Compared with ${CMP_LABEL[cmp]}: ${fmtDate(C.start)} – ${fmtDate(C.end)}</p>${cmpLost ? sorry() : ''}` : ''}<div class="saved-reports" id="savedReports"${saved.length ? '' : ' hidden'}>${htmlList(saved.map(s => html`<span class="chip${sameAs(s.q) ? ' on' : ''}"><a href="#/reports?${s.q}">${s.name}</a><button type="button" aria-label="Remove ${s.name}" data-onclick="App.deleteReport('${s.id}')">${ICON_X}</button></span>`))}<form class="save-report" id="saveReport" hidden data-onsubmit="event.preventDefault();App.saveReport(this)"><input type="text" name="n" placeholder="Save this report as…" maxlength="40" required><button class="btn small">Save</button></form></div><div class="toolbar period-bar">${M ? html`<div class="period-month">${monthNav(false, M)}<button type="button" class="btn small period-more" data-onclick="App.reportPeriod()" aria-label="Period and comparison" aria-haspopup="dialog"${off}>${ICON_DOWN}</button></div>` : html`<a class="btn small by-month" href="${hashWith({ preset: '', start: '', end: '' })}">By month</a><button type="button" class="btn small period-more" data-onclick="App.reportPeriod()" aria-haspopup="dialog"${off}>${PRESETS[R.preset] || 'Custom dates'}${ICON_DOWN}</button>`}<div class="report-when">${presetBtn('last-3', 'Last 3 months')}${presetBtn('this-year', 'This year')}${presetBtn('last-year', 'Last year')}${presetBtn('last-12', 'Last 12 months')}<button type="button" class="btn small${R.preset || M ? '' : ' primary'}" data-onclick="App.reportCustom()">Custom…</button></div><form class="range" id="reportRange"${R.preset || M ? ' hidden' : ''} data-onsubmit="event.preventDefault();App.reportsRange(this)"><input type="date" name="s" value="${R.start}" aria-label="From"><span class="neutral">–</span><input type="date" name="e" value="${R.end}" aria-label="To"><button class="btn small">Apply</button></form></div>`;
  if (M && M.start > t) return paint(html`${top(' disabled')}<section class="panel"><div class="center-empty">${M.label} hasn’t started yet. Come back at the end of the month.</div></section>`);
  const months: { start: string, end: string, label: string }[] = [];
  for (let [yy, mm] = monthOf(parseIso(R.start)), mr = monthRange(yy, mm); mr.start <= R.end && months.length < 36; mr = monthRange(mr.y, mr.m + 1)) {
    months.push({ start: mr.start < R.start ? R.start : mr.start, end: mr.end > R.end ? R.end : mr.end, label: mr.short + (months.length === 0 || mr.m === 0 ? ' ’' + String(mr.y).slice(2) : '') });
  }
  const own = L.accounts.filter(a => (isAsset(a) || isLiab(a)) && a.active);
  const rs = refundsIn(M ? monthSince(M) : R.start, R.end), crs = C ? refundsIn(C.start, C.end) : undefined;     // taken off spending (see refunds.ts)
  const g = (path: string) => read(insight(path, p, rs));
  const daily = months.length === 1;
  // Purchases one by one, only for the weekday and average-day cards (weekday and average day are off unless picked under Customize)
  const wantBuys = pageCard('reports', 'weekday') || pageCard('reports', 'daily');
  const buysIn = async (start: string, end: string, refunds = refundsIn(start, end)): Promise<Buy[]> => {
    const [tx, back] = await Promise.all([getAll('/transactions', { start, end, type: 'withdrawal' }), refunds]);
    return (lessRefundTx(tx, back) || [])     // net refunds off, so this matches Earned/Spent and the KPIs above
      .map(normGroup).flatMap(gr => gr.splits.filter(x => x.type === 'withdrawal').map(x => ({ date: String(x.date), amount: x.amount })));
  };
  // The activity grid needs a run of weeks to say anything, so a short report shows the year up to its end instead
  const gridEnd = R.end > t ? t : R.end, grid = { start: daysBetween(R.start, gridEnd) < 90 ? addDays(gridEnd, 1 - activityWeeks() * 7) : R.start, end: gridEnd };
  // The comparison period's totals and breakdowns, by name (null: no comparison, or it couldn't be read)
  const gc = (path: string) => C ? insight(path, C, crs).catch(() => null) : null;
  const list = (...paths: string[]) => Promise.all(paths.map(g)) as Promise<ApiData[]>;
  const feesGot = pageCard('reports', 'fees') ? feesData() : Promise.resolve(null), withTrends = ['creep', 'yoy', 'rhythm'].some(k => pageCard('reports', k));     // (shown with the trends, which cover the same months)
  const parts = {
    main: list('/insight/income/total', '/insight/expense/total', '/insight/expense/category', '/insight/expense/no-category', '/insight/income/revenue'),
    rest: list('/insight/transfer/total', '/insight/expense/budget', '/insight/expense/no-budget', '/insight/expense/tag', '/insight/expense/expense', '/insight/income/category', '/insight/income/no-category'),
    before: Promise.all(['/insight/income/total', '/insight/expense/total', '/insight/expense/category', '/insight/expense/no-category', '/insight/expense/budget', '/insight/expense/no-budget',
      '/insight/expense/expense', '/insight/income/revenue', '/insight/income/category', '/insight/income/no-category', '/insight/expense/tag'].map(gc)) as Promise<ApiData[]>,
    trend: read(Promise.all(months.map(mo => Promise.all([insight('/insight/income/total', mo, rs), insight('/insight/expense/total', mo, rs)])
      .then(([i, e]) => ({ label: mo.label, income: sumDiff(i), spend: sumDiff(e), go: 'report:' + mo.start + ':' + mo.end }))))),
    bals: read(Promise.all([balancesOn(own, addDays(R.start, -1)), balancesOn(own, R.end > t ? t : R.end)])),
    days: (daily && R.start <= t ? read(dailyRunning(R.start, R.end)) : []) as Promise<LinePoint[]>,
    buys: (wantBuys ? read(buysIn(R.start, R.end, rs)) : []) as Promise<Buy[]>, dayBuys: (pageCard('reports', 'activity') ? read(buysIn(grid.start, grid.end)) : []) as Promise<Buy[]>,
    fees: feesGot as Promise<Awaited<ReturnType<typeof feesData>> | null>, colors: catColors(),
    trends: trendsHtml({ creep: pageCard('reports', 'creep'), yoy: pageCard('reports', 'yoy'), rhythm: pageCard('reports', 'rhythm') }, feesGot.then(f => f ? feesPanel(f) : '')),     // the last 12 months, whatever the report's dates (features/trends.ts)
    more: (M ? loadMonth(M, rs, read) : null) as Promise<Awaited<ReturnType<typeof loadMonth>> | null>,
  };
  // Earned, spent and where it went come first; every other card fills in as its numbers arrive (core/arrive.ts)
  await arrive(r, paint, parts, ['main', 'colors'], ({ main, rest, before, trend, bals, days, buys, dayBuys, fees, trends, more }, done) => {
  const [inc, exp, byCat, noCat, bySrc] = main, [xfer, byBud, noBud, byTag, byPayee, byIncCat, noIncCat] = rest || [], [balStart = [], balEnd = []] = bals || [];
  const [cInc, cExp, cCat, cNoCat, cBud, cNoBud, cPayee, cSrc, cIncCat, cNoIncCat, cTag] = before || [];
  // Another period's amounts by name, with what has none (extra: what that is called, and its total)
  const byName = (res: ApiData, extra = '', none: ApiData = []) => res == null || none == null ? undefined : new Map([...arr(res).map(x => [x.name, absDiff(x)] as [string, number]), ...(extra ? [[extra, sumDiff(none)] as [string, number]] : [])]);
  const cEarned = cInc == null ? undefined : sumDiff(cInc), cSpent = cExp == null ? undefined : sumDiff(cExp);
  const earned = sumDiff(inc), spent = sumDiff(exp), net = earned - spent;
  const linePts = daily ? days && scaleTo(days, earned, spent) : trend && trend.map(t => ({ label: t.label, a: t.income, b: t.spend, go: t.go }));
  const lost = { lines: daily ? gone(days, inc, exp) : gone(trend), ring: gone(byCat, noCat, exp) }, csv = (v: number, ...of: unknown[]) => gone(...of) ? NOT_LOADED : v;
  // The sources picked as your pay, if any: the first number then counts only those
  const pay = paySources(), paid = paidBy(bySrc, pay), cPaid = cSrc == null ? undefined : paidBy(cSrc, pay);
  csvRows = [['Section', 'Name', 'Amount', ...(C ? ['Compared with ' + C.start + ' to ' + C.end] : [])], ['Totals', 'Period', R.start + ' to ' + R.end],
    ['Totals', 'Earned', csv(earned, inc), ...(cEarned != null ? [cEarned] : [])], ...(pay.size ? [['Totals', 'Your pay', csv(paid, bySrc), ...(cPaid != null ? [cPaid] : [])]] : []), ['Totals', 'Spent', csv(spent, exp), ...(cSpent != null ? [cSpent] : [])], ['Totals', 'Net', csv(net, inc, exp), ...(cEarned != null && cSpent != null ? [cEarned - cSpent] : [])]];
  if (fees) csvRows.push(...fees.sources.map(x => ['Fees and interest, last 12 months', x.name, x.v]));
  // Each row opens its transactions over the report's dates (a payee or source opens its page for them)
  const rowsOf = (res: ApiData, link: string): ShareRow[] => arr(res).map(x => ({ name: x.name, v: absDiff(x), href: !link || !x.id ? '' : link === '#/account/' ? link + x.id + '?start=' + R.start + '&end=' + R.end : txHref({ [link]: String(x.id) }, R) }));
  const oneSoon = !!M && !(more && rest), catRows = inColor([...rowsOf(byCat, 'category'), { name: 'Uncategorized', v: sumDiff(noCat), href: noneHref('category', R) }]);
  const one = M && more && rest ? monthReport(M, more, { earned, spent, net: gone(inc, exp) ? null : net, cats: gone(byCat, noCat) ? [] : catRows, payees: byPayee }) : null, usual = one && !C ? one : null;     // usual: set against a usual month, unless another comparison is picked
  if (usual) catRows.forEach(x => { x.sub = usual.catSub(x); });
  const sumOf = (bal: (number | null)[], on = own) => own.reduce((s, a, i) => s + (on.includes(a) ? bal[i] ?? 0 : 0), 0), signed = (v: number) => (v > 0 ? '+' : '') + money0(v);
  const moved = sumOf(balEnd) - sumOf(balStart), worth = own.filter(a => a.netWorth), nw = sumOf(balEnd, worth) - sumOf(balStart, worth);
  if (gone(bals)) csvRows.push(['Account balances', NOT_LOADED]);
  own.forEach((a, i) => { if (balStart[i] != null && balEnd[i] != null && (balStart[i] || balEnd[i])) csvRows.push(['Account balances', a.name, balEnd[i]!]); });
  const accRows = htmlList(own.map((a, i) => ({ a, s: balStart[i], e: balEnd[i] })).filter((x): x is typeof x & { s: number, e: number } => x.s !== null && x.e !== null && !!(x.s || x.e))
    .map(({ a, s, e }) => html`<tr><td class="desc">${a.name}</td><td class="amt hide-s">${money(s)}</td><td class="amt">${money(e)}</td><td class="amt ${e - s > 0 ? 'pos' : e - s < 0 ? 'neg' : 'neutral'}">${e - s > 0 ? '+' : ''}${money(e - s)}</td></tr>`));
  const kpi = (label: string, of: unknown[], value: Html, sub: Html | string = '') => {      // of: what it's worked out from
    if (gone(...of)) { value = html`<div class="val num">—</div>`; sub = 'can’t be loaded right now'; }
    return html`<div class="kpi"><div class="eyebrow">${label}</div>${value}${sub ? html`<div class="sub-s">${sub}</div>` : ''}</div>`;
  };
  const kpis = () => {
    const first = pay.size ? paid : earned, vs = pay.size ? cPaid : cEarned;
    return html`<div class="kpis">${kpi(pay.size ? 'Your pay' : 'Earned', [pay.size ? bySrc : inc], html`<a class="val num pos go-num" href="${txHref({ type: 'deposit' }, R)}" title="See this income">${money0(first)}</a>`, usual ? usual.income(first) : oneSoon && !C ? waitNum(110) : html`${vs == null ? '' : html`${vsLine(first, vs, true)} · `}${payLink(pay.size)}`)}${kpi('Spent', [exp], html`<a class="val num neg go-num" href="${txHref({ type: 'withdrawal' }, R)}" title="See these expenses">${money0(spent)}</a>`, usual ? usual.spending : oneSoon && !C || C && !before ? waitNum(110) : vsLine(spent, cSpent, false))}${kpi('Net', [inc, exp], html`<div class="val num ${net < 0 ? 'neg' : ''}">${money0(net)}</div><div class="sub-s">${earned ? (net / earned * 100).toFixed(0) + '% of income kept' : ''}</div>`, cEarned != null && cSpent != null ? vsLine(net, cEarned - cSpent, true) : '')}${kpi('Moved between accounts', [xfer], html`<a class="val num go-num" href="${txHref({ type: 'transfer' }, R)}" title="See these transfers">${rest ? money0(sumDiff(xfer)) : waitNum(90)}</a>`)}${kpi('Balance change', [bals], html`<div class="val num ${!bals ? '' : moved < 0 ? 'neg' : 'pos'}">${bals ? signed(moved) : waitNum(90)}</div>`, 'across your accounts' + (money0(nw) === money0(moved) ? '' : ' · net worth ' + signed(nw)))}</div>`;
  };
  emptyTables = [];
  const restSoon = html`${waitPanel(200, '', '')}${waitPanel(200, '', '')}`;
  paint(html`${top('', done ? '' : ' disabled', !!before && before.includes(null))}${one ? one.notes : ''}${pageCard('reports', 'kpis') ? kpis() : ''}${overviewRow(linePts, daily, catRows, spent, R, usual ? usual.catLead : undefined, lost)}${one ? one.cards : oneSoon ? html`<div class="flow report-cols">${waitPanel(200, '', '')}${waitPanel(200, '', '')}</div>` : ''}${months.length > 1 && pageCard('reports', 'months') ? !trend ? waitPanel(240) : gone(trend) ? lostCard('Cash flow') : html`<section class="panel chart" style="margin-bottom:var(--card-gap)">${cashFlow(trend, undefined, 'Earned vs. spent by month · click a month to report on it')}</section>` : ''}${pageCard('reports', 'activity') ? html`<div class="report-gap">${!dayBuys ? waitPanel(180, 'Activity', '') : gone(dayBuys) ? lostCard('Activity') : activityPanel(dayBuys, grid.start, grid.end, null, panelHead('Activity', html`Spending each day, ${fmtDate(grid.start)} – ${fmtDate(grid.end)}`))}</div>` : ''}<div class="flow report-cols">${pageCard('reports', 'weekday') ? !buys ? waitPanel(180, '', '') : gone(buys) ? lostCard('Spending by weekday') : weekdayPanel(buys, R.start, R.end) : ''}${pageCard('reports', 'daily') ? !buys ? waitPanel(180, '', '') : gone(buys, exp) ? lostCard('Average day') : dailyPanel(buys, R.start, R.end, spent) : ''}${shareTable('Spending by category', catRows, { card: 'cat', above: pageCard('reports', 'ring'), range: R, lost: gone(byCat, noCat), prev: byName(cCat, 'Uncategorized', cNoCat) })}${!rest ? restSoon : html`${shareTable('Spending by budget', [...rowsOf(byBud, 'budget'), { name: 'No budget', v: sumDiff(noBud), href: noneHref('budget', R) }], { card: 'bud', range: R, lost: gone(byBud, noBud), prev: byName(cBud, 'No budget', cNoBud) })}${shareTable('Spending by tag', rowsOf(byTag, 'tag'), { card: 'tag', range: R, lost: gone(byTag), tagged: true, lead: 'Tagged spending only', prev: byName(cTag) })}${shareTable('Income by category', inColor([...rowsOf(byIncCat, 'category'), { name: 'Uncategorized', v: sumDiff(noIncCat), href: noneHref('category', R, 'deposit') }]), { card: 'inccat', range: R, lost: gone(byIncCat, noIncCat), good: true, prev: byName(cIncCat, 'Uncategorized', cNoIncCat) })}${shareTable('Top payees', rowsOf(byPayee, '#/account/'), { card: 'payee', range: R, lost: gone(byPayee), limit: 15, prev: byName(cPayee) })}`}${shareTable('Income by source', rowsOf(bySrc, '#/account/'), { card: 'src', range: R, lost: gone(bySrc), good: true, prev: byName(cSrc) })}${withTrends ? '' : fees ? feesPanel(fees) : fees === undefined && pageCard('reports', 'fees') ? waitPanel(160, '', '') : ''}</div>${done && emptyTables.length ? html`<p class="sub-s report-empty">Nothing in this period for ${listJoin(emptyTables.map(t => t.toLowerCase()))}.</p>` : ''}${trends ?? (withTrends ? waitPanel(200) : '')}${pageCard('reports', 'balances') ? html`<section class="panel flush"><div style="padding:var(--card-pad) var(--card-pad) 8px"><h2 style="font-size:15px;margin:0">Account balances</h2></div>${!bals ? html`<div style="padding:16px">${waitBox(200)}</div>` : gone(bals) ? html`<div style="padding:8px var(--card-pad) var(--card-pad)">${sorry()}</div>` : accRows ? html`<table class="tbl"><thead><tr><th>Account</th><th class="r hide-s">${fmtDate(addDays(R.start, -1))}</th><th class="r">${fmtDate(R.end > t ? t : R.end)}</th><th class="r">Change</th></tr></thead><tbody>${accRows}</tbody></table>` : html`<div class="center-empty">No balances.</div>`}</section>` : ''}`);
  });
  await each.settle();
};
const PRESETS: Record<string, string> = { 'last-3': 'Last 3 months', 'this-year': 'This year', 'last-year': 'Last year', 'last-12': 'Last 12 months' };
function reportPeriod() {
  const { q } = parseHash(), R = reportRange(q), cmp = q.cmp || '', month = !!R.month && !R.preset;
  const go = (preset: string) => () => { location.hash = hashWith({ preset, start: '', end: '' }); };
  openMenu('Period', [
    { head: 'Show', items: [{ label: 'One month', on: month, run: go('') }, ...Object.entries(PRESETS).map(([k, label]) => ({ label, on: R.preset === k, run: go(k) })), { label: 'Custom dates', on: !month && !R.preset, run: () => { if (el('reportRange').hidden) reportCustom(); } }] },
    { head: 'Compare with', items: ([['', R.month ? 'Usual' : 'No comparison'], ['prev', 'Period before'], ['year', 'Last year']] as const).map(([v, label]) => ({ label, on: cmp === v, run: () => reportCompare(v) })) },
  ]);
}
function reportCompare(v: string) { location.hash = hashWith({ cmp: v }); }
// Custom dates and Save… open their forms only when asked
function reportCustom() { const f = el<HTMLFormElement>('reportRange'); f.hidden = !f.hidden; if (!f.hidden) (f.elements.namedItem('s') as HTMLInputElement).focus(); }
function reportSaveOpen() { el('savedReports').hidden = false; const f = el<HTMLFormElement>('saveReport'); f.hidden = false; (f.elements.namedItem('n') as HTMLInputElement).focus(); }

// The methods markup handlers call (see events.ts), added to App and to its type
const methods = {
  reportMonth,
  reportCompare,
  reportPeriod,
  reportCustom,
  reportSaveOpen,
  reportCsv,
  saveReport,
  deleteReport,
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
