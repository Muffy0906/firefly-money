import { type Html, html, htmlList, raw } from '../core/html';
import { api, getAll } from '../core/api';
import { App, S, fmtDate, fmtDay, money0, moneyIn, num, todayIso, viewPeriod, viewYM } from '../core/base';
import { backLink } from '../core/dom';
import { type Group, balanceMoves, nativeFor, normGroup } from '../core/feed';
import { addDays } from '../core/helpers';
import { type Account, isAsset, isCard, isLiab, lists, normAccount } from '../core/lists';
import { FOCUS_VIEWS, type Paint, type RouteInfo } from '../core/router';
import { type NetWorthPoint, nwWords } from '../features/networth';
import { refundsIn } from '../features/refunds';
import { backAt, payeeStats } from '../pages/accounts';
import { rangePeriod, txRange } from '../pages/transactions';
import { card, cards, delta, editBtn, feed, head, line, month, monthsTo, more, none, type Num, numbers, type Row, rows, short } from './parts';
import { BY_PAYEE, BY_SOURCE, inList, monthBars, nextDay, shareRows, worthLine } from './data';
import { ranking } from './ranking';
import type { FFAccount, FFGroup, One } from '../core/firefly';

/* Accounts: what you're worth, what you own and what you owe, each over time, then every account with what is in it.
   Payees and income sources are tabs beside it: the month's biggest first. */
const TABS: [string, string][] = [['', 'Accounts'], ['expense', 'Payees'], ['revenue', 'Income sources']];
const tabs = (on: string) => html`<div class="tabs">${htmlList(TABS.map(([k, label]) => html`<a href="#/accounts${k ? '?tab=' + k : ''}" class="${k === on ? 'on' : ''}"${k === on ? raw(' aria-current="page"') : ''}>${label}</a>`))}</div>`;
// An account's figures in its own currency
const own = (a: Account) => a.nat || a;
const owed = (a: Account) => isLiab(a) || isCard(a);
const held = (a: Account, native = false) => { const n = native ? own(a) : a; return isLiab(a) ? -n.debt : n.balance; };      // below zero: owed

FOCUS_VIEWS.accounts = async (r, paint) => {
  const L = await lists(true);
  if (r.q.tab === 'expense' || r.q.tab === 'revenue') return places(r, paint, r.q.tab);
  const historyP = App.netWorthHistory().catch(() => null);
  if (r.at) { await historyP; return; }
  const mine = L.accounts.filter(a => isAsset(a) || isLiab(a)), on = mine.filter(a => a.active), off = mine.filter(a => !a.active);
  // On any day: a card or loan with something on it is owed, everything else (a card in credit too) is yours
  const sides = (by: Record<string, number>) => Object.entries(by).reduce((s, [id, v]) => { const a = L.byId[id]; if (a && owed(a) && v < 0) s.owe -= v; else s.have += v; return s; }, { have: 0, owe: 0 });
  const build = (all: NetWorthPoint[] | null | undefined) => {
    const pts = all || [], now = sides(Object.fromEntries(on.filter(a => a.netWorth).map(a => [a.id, held(a)]))), net = now.have - now.owe;
    const since = (of: (p: NetWorthPoint) => number, v: number, upBad: boolean) => pts.length > 1 ? delta(v - of(pts[0]), a => a + ' over ' + nwWords(), upBad) : '';
    const have = (p: NetWorthPoint) => sides(p.by || {}).have, owe = (p: NetWorthPoint) => sides(p.by || {}).owe;
    const draw = (id: string, of: (p: NetWorthPoint) => number, name: string): Html | '' => all === undefined ? html`<div class="sk fm-sk"></div>` : worthLine(id, pts, of, name);
    const nums: Num[] = [
      { key: 'net', label: 'Net worth', value: money0(net), count: net, bad: net < 0, sub: since(p => p.net, net, false), chart: draw('net', p => p.net, 'Net worth') },
      { key: 'have', label: 'Assets', value: money0(now.have), count: now.have, bad: now.have < 0, sub: since(have, now.have, false), chart: draw('have', have, 'Assets') },
      { key: 'owe', label: 'Owed', value: money0(now.owe), count: now.owe, sub: since(owe, now.owe, true), chart: now.owe || pts.some(p => owe(p)) ? draw('owe', owe, 'Owed') : '' },
    ];
    const row = (a: Account): Row => {
      const v = held(a), n = held(a, true), debt = owed(a), day = isCard(a) && a.paymentDate ? +String(a.paymentDate).slice(8, 10) : 0;
      const notes = [a.unconv ? 'not converted' : a.nat ? moneyIn(Math.abs(n), a.currency) : '', day && n < 0 ? 'Due ' + fmtDay(nextDay(day)) : '', a.active && !a.netWorth ? 'Not in net worth' : ''].filter(Boolean);
      return { name: a.name, sub: notes.join(' · '), value: a.unconv ? moneyIn(debt ? -n : n, a.currency) : debt && v > 0 ? money0(v) + ' in credit' : money0(debt ? -v : v), href: '#/account/' + a.id };
    };
    const list = (title: string, xs: Account[], sum: number, o: { add?: string, rest?: unknown } = {}) =>
      card(title,
        html`${
          xs.length ? rows([...xs].sort((a, b) => +isLiab(a) - +isLiab(b) || Math.abs(held(b)) - Math.abs(held(a))).map(row)) : none('Nothing here yet.')}${
          o.rest || ''}${o.add ? rows([], { add: { label: 'New account', click: html`data-onclick="App.accountForm(null,'asset')"` } }) : ''}`,
        { aside: xs.length > 1 ? html`<span class="num">${money0(sum)}</span>` : '' });
    const banks = on.filter(a => !owed(a)), debts = on.filter(owed);
    return html`${head('Accounts', '', [], tabs(''))}${numbers('accounts', nums)}${cards(
      list('Bank accounts', banks, banks.reduce((s, a) => s + a.balance, 0), { add: 'asset', rest: off.length ? more('Inactive · ' + off.length, rows(off.map(a => ({ ...row(a), off: true })))) : '' }),
      debts.length ? list('Cards and loans', debts, debts.reduce((s, a) => s - Math.min(0, held(a)), 0)) : '')}`;
  };
  if (paint.live) paint(build(undefined));
  paint(build(await historyP));
};
// Payees and income sources, by how much went through each in the month
async function places(r: RouteInfo, paint: Paint, tab: string) {
  const out = tab === 'expense';
  await ranking(r, paint, out, out ? BY_PAYEE : BY_SOURCE, D => {
  const list = shareRows(D.on, x => '#/account/' + x.id, { upBad: out });
  paint(html`${head('Accounts', month(), [], tabs(tab))}${D.nums.length ? numbers(tab, D.nums) : ''}${cards(card(out ? 'Where it went' : 'Where it came from', list.length ? short(list, 8, true) : none(D.none)))}`);
  });
}

/* ---------- One account ----------
   Yours: what is in it at the end of each month, what came in and what went out, over the month's transactions. A payee or
   an income source: what it comes to each month, over everything of the last year. */
const PER = 50;
FOCUS_VIEWS.account = async (r, paint) => {
  if (!r.id) { location.replace('#/accounts'); return; }
  await lists();
  const a = normAccount((await api<One<FFAccount>>('/accounts/' + r.id)).data), t = todayIso(), range = r.at ? null : txRange(r.q), mine = isAsset(a) || isLiab(a), byMonth = isAsset(a);
  const cur = range ? rangePeriod(range.start, range.end) : viewPeriod(r), [vy, vm] = byMonth && !range ? viewYM(r) : [+t.slice(0, 4), +t.slice(5, 7) - 1], ms = monthsTo(vy, vm, 12);
  // Read through to today, as an earlier balance is today's less what has happened since
  const first = cur.start < ms[0].start ? cur.start : ms[0].start, last = [cur.end, ms[11].end, t].sort()[2];
  const groups = balanceMoves((await getAll<FFGroup>('/accounts/' + r.id + '/transactions', { start: first, end: last, ...(mine ? { type: 'all' } : {}) })).map(normGroup)).sort((x, y) => String(y.date).localeCompare(String(x.date)));
  if (r.at) return;
  const day = (g: Group) => String(g.date).slice(0, 10), inside = (x: { start: string, end: string }) => groups.filter(g => day(g) >= x.start && day(g) <= x.end), year = { start: ms[0].start, end: ms[11].end };
  const list = byMonth || range ? inside(cur) : inside(year);
  if (paint.live) S.feed = { next: 2, pages: Math.ceil(list.length / PER), opts: { accountId: mine ? a.id : '' }, more: async n => list.slice((n - 1) * PER, n * PER) };
  const kind = isCard(a) ? 'card' : isLiab(a) ? 'liability' : a.type, page = (nums: Num[], foot: Html | '' = '') =>
    paint(html`${backLink('#/accounts' + (mine ? '' : '?tab=' + a.type), mine ? 'Accounts' : a.type === 'revenue' ? 'Income sources' : 'Payees')}${
      head(a.name, html`${byMonth && !range ? month() : ''}${editBtn(html`data-onclick="App.accountForm('${a.id}','${kind}')"`)}`)}${
      numbers('account', nums, { foot })}${
      feed(list.slice(0, PER), { accountId: mine ? a.id : '', empty: byMonth || range ? 'Nothing in ' + cur.label + '.' : 'Nothing in the last 12 months.',
        more: list.length > PER })
      }`);

  if (!mine) {
    const back = backAt(await refundsIn(first, last), a), inc = a.type === 'revenue', p = payeeStats(inside(year), a.id, t, back), did = inc ? 'Received' : 'Spent';
    const sum = range ? payeeStats(list, a.id, t).total - back.filter(x => x.date >= cur.start && x.date <= cur.end).reduce((s, x) => s + x.amount, 0) : p.total;
    return page([
      { key: 'year', label: range ? did : 'Last 12 months', value: money0(sum), count: sum, sub: range ? cur.label : '',
        chart: p.total ? monthBars(ms.map(m => ({ ...m, v: p.net.filter(c => c.d >= m.start && c.d <= m.end).reduce((s, c) => s + c.amt, 0) })),
          v => did + ' ' + money0(v), did + ' each month', inList(ms)) : '' },
      ...(p.total ? [{ key: 'usual', label: 'Usual month', value: money0(p.perMonth), count: p.perMonth }, { key: 'each', label: inc ? 'Usual payment' : 'Usual charge', value: money0(p.typical), count: p.typical, sub: p.last ? 'Last on ' + fmtDate(p.last.d) : '' }] : []),
    ]);
  }
  // What each transaction did to it, in its own currency
  const n = own(a), foreign = !!a.nat, fmt = (v: number) => foreign ? moneyIn(v, a.currency, 0) : money0(v), unit = foreign ? shortIn(a.currency) : undefined;
  const signed = (g: Group) => g.splits.reduce((s, x) => s + (x.source_id === a.id ? -nativeFor(x, a.currency) : x.destination_id === a.id ? nativeFor(x, a.currency) : 0), 0);
  const moves = groups.map(g => ({ d: day(g), v: signed(g) })), side = owed(a) ? -1 : 1, today = side * (isLiab(a) ? -n.debt : n.balance);
  const on = (d: string) => today - side * moves.filter(m => m.d > d && m.d <= t).reduce((s, m) => s + m.v, 0);
  const flow = (x: { start: string, end: string }, into: boolean) => moves.filter(m => m.d >= x.start && m.d <= x.end).reduce((s, m) => s + Math.max(0, into ? m.v : -m.v), 0);
  // At the end of each month, from the one before the first (or from when it was opened) to now
  const opened = String(a.openingDate || '').slice(0, 10), days = [addDays(ms[0].start, -1), ...ms.map(m => m.end)].map(d => d > t ? t : d).filter((d, i, l) => l.indexOf(d) === i && (!opened || d >= opened));
  const pts = days.map((d, i) => ({ label: d === t ? 'Now' : (ms.find(m => m.end === d) || (i ? { short: '' } : monthsTo(vy, vm, 13)[0])).short, v: on(d), tip: fmtDate(d) + '\n' + (side < 0 ? 'Owed ' : 'Balance ') + fmt(on(d)) }));
  const at = range ? (cur.end > t ? t : cur.end) : days[days.length - 1] || t, bal = on(at), was = pts.length > 1 ? pts[0].v : bal;
  const change = foreign || pts.length < 13 ? '' : delta(bal - was, x => x + ' over 1 year', side < 0), when = isCard(a) && a.paymentDate && bal > 0 && at === t ? 'Due ' + fmtDay(nextDay(+String(a.paymentDate).slice(8, 10))) : '';
  const period = byMonth || range ? cur : year, bars = (into: boolean, name: string) => monthBars(ms.map(m => ({ ...m, v: flow(m, into) })), v => name + ' ' + fmt(v), name + ' each month', { unit, ...(byMonth ? {} : inList(ms)) });
  const [inName, outName] = owed(a) ? ['Paid', isCard(a) ? 'Spent' : 'Borrowed'] : ['In', 'Out'],
    io = (into: boolean): Num => {
      const v = flow(period, into), name = into ? inName : outName;
      return { key: into ? 'in' : 'out', label: name, value: fmt(v), count: foreign ? undefined : v, sub: byMonth || range ? '' : 'Last 12 months',
        chart: bars(into, owed(a) ? name : into ? 'Money in' : 'Money out') };
    };
  page([
    { key: 'bal', label: side < 0 ? 'Owed' : 'Balance', value: fmt(bal), count: foreign ? undefined : bal, bad: side > 0 && bal < 0,
      sub: when || (foreign && !a.unconv && at === t ? '≈ ' + money0(isLiab(a) ? a.debt : Math.abs(a.balance)) : change),
      chart: line('acc', pts, { label: side < 0 ? 'Owed over time' : 'Balance over time', unit }) },
    ...(isLiab(a) ? [io(true)] : isCard(a) ? [io(false), io(true)] : [io(true), io(false)]),
    ...(isLiab(a) && num(a.interest) ? [{ key: 'rate', label: 'Interest', value: num(a.interest) + '%', sub: a.interestPeriod || '' }] : []),
  ], html`<a class="link" href="#/reconcile/${a.id}">Reconcile</a>`);
};
// Amounts on a chart's scale in another currency, as short as they get: ₹1.2L, €3K
const shortIn = (code: string) => { const f = new Intl.NumberFormat(undefined, { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol', notation: 'compact', maximumFractionDigits: 1 }); return (v: number) => f.format(v); };
