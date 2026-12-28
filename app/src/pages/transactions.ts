import { type Html, html, htmlList, raw } from '../core/html';
import { type Snap, morph, morphOk, snapshot } from '../core/morph';
import { api, getAll, getWhole, sleep } from '../core/api';
import { waitNum } from '../core/arrive';
import { App, arr, el, fmtD, fmtDate, fmtDay, money, money0, monthOf, monthRange, PAGE_SIZE, parseIso, period, type Period, S, sumDiff, todayIso, viewPeriod } from '../core/base';
import { head, icon, monthNav, onPhone, toast } from '../core/dom';
import { catColor, normGroup, signed, txRows } from '../core/feed';
import { LS, addDays, ceiling, daysBetween } from '../core/helpers';
import { catColors } from '../features/catcolors';
import { insight, refundsIn, skipOneOffs, spentRows } from '../features/refunds';
import { draftsPanel } from '../features/txform';
import { amountQuery } from '../features/amountquery';
import { nameRow } from '../features/namesearch';
import { savedRow } from '../features/savedsearch';
import { type Lists, lists } from '../core/lists';
import { VIEWS, hashWith, loadLazy } from '../core/router';
import { customizeButton, pageCard, pageOpt } from '../features/pageopts';
import type { FFGroup, Page } from '../core/firefly';

/* ================= Transactions page ================= */
VIEWS.transactions = async (r, paint) => {
  const L = await lists();
  const q = r.q, page = Math.max(1, +q.page || 1), type = q.type || 'all', search = (q.search || '').trim();
  // ?start=&end=: the dates a chart's number covered (a week, a day, a report's range) in place of the month picked at the top
  const range = r.at ? null : txRange(q);
  const cur = range ? rangePeriod(range.start, range.end) : viewPeriod(r);
  const { endpoint, label: scope } = txScope(q, L);
  // The title row: which transactions these are, and a link between the list and the map of what was spent (a search is always a list)
  const onMap = q.view === 'map' && !search;
  const link = (label: string, href: string) => html` · <a class="link" href="${href}">${label}</a>`;
  // On a phone the search and type tabs go straight under the title, above the month (not on the map, which has neither)
  const barFirst = !onMap && onPhone();
  const selAll = (any: boolean) => any ? html`<label class="check selall"><input type="checkbox" data-onchange="App.selAll(this.checked)"> Select all</label>` : '';
  const title = (sub: Html | string, nav?: Html) => head(scope || 'Transactions',
    search ? sub : html`<span class="sub-t">${sub}</span>${
      scope ? link('Show all', range || onMap ? hashWith({ category: '', budget: '', tag: '', bill: '', page: '' }) : '#/transactions') : ''}${
      range ? link('Show ' + period().label, hashWith({ start: '', end: '', page: '' })) : ''}${
      link(onMap ? 'List' : 'Map', hashWith({ view: onMap ? '' : 'map', type: '', page: '' }))}`,
    html`${search || range ? '' : monthNav()}${onMap ? '' : customizeButton('transactions')}<button class="btn primary new-tx" data-onclick="App.newTx()">+ New transaction</button>`, nav);
  if (onMap) {
    if (r.at) return;      // (the months either side come with the purchases loaded already)
    const [groups] = await Promise.all([getAll<FFGroup>(endpoint, { start: cur.start, end: cur.end, type: 'withdrawal' }), loadLazy()]);
    return App.txMap(groups.map(normGroup), cur.all ? '' : cur.label, !!paint.live, (sum, body) => paint(html`${title(sum)}${body}`));
  }
  const query = amountQuery(search) + (type !== 'all' ? ' transaction_type:' + type : '');
  const load = (pg: number) => search ? api('/search/transactions', { params: { query, search: query, page: pg, limit: PAGE_SIZE } })
    : api<Page<FFGroup>>(endpoint, { params: { start: cur.start, end: cur.end, type, page: pg, limit: PAGE_SIZE } });
  // The month strip loads on its own and is filled in when it's ready, so it never holds up the list
  const stripOn = !search && !scope && !range && !cur.all && pageCard('transactions', 'strip'), stripKey = cur.start + '|' + cur.end + '|' + pageOpt('transactions', 'bars') + '|' + skipOneOffs() + '|' + LS.get('hideInactive', false);      // (its own strip for each way of counting)
  // Another month's strip that isn't ready yet: keep showing the one on screen (dimmed) so it can change in place
  const prev = paint.live && shown ? STRIPS.get(shown.k) : null;
  const strip = !stripOn ? '' : STRIPS.get(stripKey)?.html || (prev ? raw(String(prev.html).replace(/ data-k="[^"]*" data-n="\d+"/, ` data-k="${stripKey}" data-n="0"`).replace('class="panel txsum"', 'class="panel txsum wait"'))
    : html`<section class="panel txsum" id="txsum" data-selfmorph data-k="${stripKey}"></section>`);
  const res = await load(page);
  // loading a month ahead: keep its strip ready too (without touching the colours of the month on screen)
  if (r.at) { if (stripOn) await monthStrip(cur, stripKey).then(h => keepStrip(stripKey, h)).catch(() => {}); return; }
  const groups = arr(res).map(normGroup), pg: Partial<NonNullable<NonNullable<Page<FFGroup>['meta']>['pagination']>> = (res && res.meta && res.meta.pagination) || {};
  if (paint.live) S.txPage = groups;
  const found = search ? nameRow(search, L) : '';
  const pages = pg.total_pages || 1, total = pages > 1 ? pg.total ?? groups.length : groups.length;      // (Firefly counts every part of a split receipt; the list has one row for it)
  // Filtered by a tag, budget, category or bill: the net of every transaction in the period (all pages, not just this one)
  // Adding them up can take every page of them, so the list doesn't wait for it: the total lands in its place when it is ready
  const netP = !(scope && !search && groups.length) ? null : (pages > 1 ? getWhole<FFGroup>(endpoint, { start: cur.start, end: cur.end, type }).then(a => a && a.map(normGroup)) : Promise.resolve(groups))
    .then(every => every && every.reduce((t, g) => t + signed(g), 0)).catch(() => null);
  const hold = paint.wait ?? 250, net = !netP ? null : !paint.live || hold === Infinity ? await netP : await Promise.race([netP, sleep(hold).then(() => undefined)]);
  const netHtml = (v: number | null | undefined) => html`<span id="txnet">${v === undefined ? html`${waitNum(110)} · ` : v === null ? '' : html`<strong class="num${v > 0 ? ' pos' : ''}">Total ${v > 0 ? '+' : ''}${money(v)}</strong> · `}</span>`;
  if (paint.live) S.feed = { next: page + 1, pages: pg.total_pages || 1, opts: { select: true }, more: async n => arr(await load(n)).map(normGroup) };
  paint(
    html`${
      title(search ? (/\bdate_(on|after|before):/.test(search) ? 'Search results' : 'Search results across all dates')
        : html`${netP ? netHtml(net) : ''}${total + ' transaction' + (total === 1 ? '' : 's') + (cur.all ? ' in total' : range ? ' in ' + cur.label : '')}`,
        barFirst ? txBar(search, type, selAll(!!groups.length)) : undefined)
      }${
      strip}${
      barFirst ? '' : txBar(search, type, selAll(!!groups.length))
      }${
      page > 1 ? '' : html`${found}${savedRow(q, scope)}`}<div id="bulkbar" class="bulkbar" hidden></div>${
      search || scope || page > 1 ? '' : draftsPanel()}<section class="daycards">${
      txRows(groups, { select: true, cut: page < pages,
        empty: search ? (found ? 'No transaction says that. Try one of the matches above.' : 'No match. Try a shorter search.')
          : (cur.all ? 'Nothing here yet. Add your first one with +.' : 'A quiet month so far.') })
      }${
      page < pages ? html`<div class="more" id="feedMore"><span class="spin"></span>Loading older transactions…</div>` : ''}</section>`);
  const drawnTok = S.tok;
  if (net === undefined) void netP!.then(v => { const box = el('txnet'); if (box && drawnTok === S.tok) box.outerHTML = String(netHtml(v)); });
  if (stripOn) monthStrip(cur, stripKey).then(h => { keepStrip(stripKey, h); fillStrip(); }).catch(() => { STRIPS.delete(stripKey); NOSTRIP.add(stripKey); fillStrip(); });      // (not the numbers read before, over a list that may be newer)
};
// Search and the four kinds of transaction, over the list. extra: what goes at its end
export function txBar(search: string, type: string, extra: Html | '' = '') {
  const tab = (t: string, label: string) => html`<a href="${hashWith({ type: t === 'all' ? '' : t, page: '' })}" class="${type === t ? 'on' : ''}">${label}</a>`;
  return html`<div class="txbar${search ? ' searching' : ''}"><form class="search" data-onsubmit="event.preventDefault();App.search(this.q.value)">${
    icon('search')
    }<input type="search" name="q" placeholder="Search, e.g. amazon or over:100" title="Search all transactions — try: amazon, category:Gas, over:100, under:20, 53.02" value="${
    search}" aria-label="Search transactions"></form><div class="tabs">${
    tab('all', 'All')}${tab('withdrawal', 'Expenses')}${tab('deposit', 'Income')}${tab('transfer', 'Transfers')}</div>${
    search ? html`<button class="link" data-onclick="App.search('')">Clear</button>` : ''}${extra}</div>`;
}
// What the address narrows the list to (?budget=, ?category=, ?tag=, ?bill=): where its transactions are listed, and its name
export type TxScope = { kind: '' | 'budget' | 'category' | 'tag' | 'bill', id: string, name: string, label: string, endpoint: string };
export function txScope(q: Record<string, string>, L: Lists): TxScope {
  const id = (v: string) => /^\d+$/.test(v) ? v : '0';      // from the address bar: digits only, so it can't change the API path
  const of = (kind: Exclude<TxScope['kind'], ''>, label: string, list: { id: string, name: string }[], path: string): TxScope => {
    const name = (list.find(x => x.id === q[kind]) || {} as { name?: string }).name || '#' + q[kind];
    return { kind, id: q[kind], name, label: label + ': ' + name, endpoint: path + '/transactions' };
  };
  return q.budget ? of('budget', 'Budget', L.budgets, '/budgets/' + id(q.budget)) : q.category ? of('category', 'Category', L.categories, '/categories/' + id(q.category))
    : q.tag ? of('tag', 'Tag', L.tags, '/tags/' + encodeURIComponent(q.tag)) : q.bill ? of('bill', 'Bill', L.bills, '/bills/' + id(q.bill))
    : { kind: '', id: '', name: '', label: '', endpoint: '/transactions' };
}
// The dates in the address (?start=&end=), when both are there
export const txRange = (q: Record<string, string>) => /^\d{4}-\d\d-\d\d$/.test(q.start || '') && /^\d{4}-\d\d-\d\d$/.test(q.end || '') ? { start: q.start, end: q.end } : null;
// A period for some dates: named after its month when it is exactly one, else by its first and last day
export function rangePeriod(start: string, end: string): Period {
  const [y, m] = monthOf(parseIso(start)), mo = monthRange(y, m);
  if (mo.start === start && mo.end === end) return mo;
  const label = start === end ? fmtDate(start) : start.slice(0, 4) === end.slice(0, 4) ? fmtDay(start) + ' – ' + fmtDate(end) : fmtDate(start) + ' – ' + fmtDate(end);
  return { start, end, label, short: label };
}
// The month strips drawn so far (by period), so going back to a month shows its strip straight away
const STRIPS = new Map<string, { n: number, html: Html }>();
let stripN = 0;
const NOSTRIP = new Set<string>();      // months whose numbers couldn't be read: no strip, rather than an empty one
function keepStrip(key: string, h: { n: number, html: Html }) {
  NOSTRIP.delete(key);
  // the same numbers again (a refresh, or loading ahead then opening it): keep the version that may be on screen, so
  // it isn't swapped for an identical copy halfway through changing into place
  const was = STRIPS.get(key), bare = (x: { html: Html }) => String(x.html).replace(/ data-n="\d+"/, '');
  if (was && bare(was) === bare(h)) h = was;
  STRIPS.delete(key); STRIPS.set(key, h);
  while (STRIPS.size > 24) STRIPS.delete(STRIPS.keys().next().value!);
}
// Puts the strip into the page on screen once it's ready. It's matched to its month by data-k, never just to whatever
// #txsum is there: the page may not be on screen yet when the numbers come (a month change slides the old page out
// first), the page may have been put away before they came (a quick month change, or a tap to another tab, keeps
// that page as it was, empty strip and all, to bring back later), or it may be another month's page by then.
// So this also runs after every paint and every page brought back (polish.ts).
function fillStrip() {
  let box = el('txsum');
  const k = box && box.dataset.k, s = k ? STRIPS.get(k) : null;
  if (!box || !k) { if (!document.querySelector('#view .daycards')) shown = null; return; }
  if (!s && NOSTRIP.has(k)) { box.remove(); return; }      // (with it, another month's numbers dimmed in its place)
  // What it changes from: the strip on screen (or its dimmed stand-in), else the last month's strip seen
  let from = shown && shown.k !== k ? shown : null;
  if (s && box.dataset.n !== String(s.n)) {
    if (box.childElementCount) from = seen(box, k);
    box.outerHTML = String(s.html);
    box = el('txsum')!;
    // the first time, the category colours come in with it, after the rows were drawn
    document.querySelectorAll<HTMLElement>('#view tr[data-gid]').forEach(tr => {
      const m = S.txMeta[tr.dataset.gid!], c = m && m.g.splits.map(x => x.category).find(Boolean);
      if (c) tr.style.setProperty('--cat', catColor(c));
    });
  }
  if (!box.childElementCount || box.classList.contains('wait')) return;
  if (from && morphOk()) changeStrip(box, from);
  shown = seen(box, k);
}
// The strip last seen on screen: its month, numbers and bar heights, for the next one to change from
type Seen = { k: string, snap: Snap, vs: number[] };
let shown: Seen | null = null;
const seen = (box: HTMLElement, k: string): Seen => ({ k, snap: snapshot(box), vs: [...box.querySelectorAll<HTMLElement>('.dbars .db')].map(b => parseFloat(b.style.getPropertyValue('--v')) || 0) });
// Another month in the same place: the totals roll to their new values and each day's bar grows or shrinks to its new
// height (a 31st day grows from nothing), instead of the strip sliding away with the list
function changeStrip(box: HTMLElement, from: Seen) {
  morph(box, from.snap);
  const H = box.querySelector<HTMLElement>('.dbars')?.clientHeight || 0;
  if (!H) return;
  box.querySelectorAll<HTMLElement>('.dbars .db').forEach((b, i) => {
    const h0 = Math.max(3, (from.vs[i] || 0) * H), h1 = Math.max(3, (parseFloat(b.style.getPropertyValue('--v')) || 0) * H);
    if (Math.abs(h0 - h1) < .5) return;
    b.querySelector('i')?.animate([{ transform: 'scaleY(' + (h0 / h1).toFixed(4) + ')' }, { transform: 'none' }], { duration: 560, easing: 'cubic-bezier(.32,.72,0,1)' });
  });
}

// The month at a glance: spent, earned and what's left, and a bar for each day's spending (tap one to go to that day).
async function monthStrip(cur: Period, key: string) {
  const p = { start: cur.start, end: cur.end }, rs = refundsIn(cur.start, cur.end), days = daysBetween(cur.start, cur.end) + 1;
  const [inc, exp, spends] = await Promise.all([insight('/insight/income/total', p, rs), insight('/insight/expense/total', p, rs),
    days <= 45 ? spentRows(cur.start, cur.end, '', rs).catch(() => null) : null, catColors()]);      // (null: no bars, rather than days with nothing spent)
  const earned = sumDiff(inc), spent = sumDiff(exp), net = earned - spent;
  const byDay: Record<string, number> = {}, nDay: Record<string, number> = {};
  (spends || []).forEach(s => { byDay[s.date] = (byDay[s.date] || 0) + s.amount; if (s.amount > 0) nDay[s.date] = (nDay[s.date] || 0) + 1; });
  const today = todayIso(), list = spends ? Array.from({ length: days }, (_, i) => addDays(cur.start, i)) : [];
  // Customize: each day's spending, or the month adding up day by day
  const running = pageOpt('transactions', 'bars') === 'running', cum: Record<string, number> = {};
  list.reduce((t, d) => (cum[d] = t + (byDay[d] || 0)), 0);
  const tall = list.map(d => (running ? cum : byDay)[d] || 0), top = running ? 0 : ceiling(tall), most = top || Math.max(1, ...tall);      // past top a bar is drawn broken (.cut); its tip has the whole amount
  const fmt = (d: string) => fmtD(d, { weekday: 'short', month: 'short', day: 'numeric' });
  const stop = list.includes(today) ? today : list[0];      // one Tab stop for the whole strip (features/a11y.ts)
  const bars = htmlList(list.map(d => {
    const v = byDay[d] || 0, n = nDay[d] || 0, label = fmt(d) + ': ' + (v ? money(v) + ' spent' : 'nothing spent');
    const tip = fmt(d) + (d === today ? ' (today)' : '') + '\n' + (v ? money(v) + ' spent · ' + n + (n === 1 ? ' purchase' : ' purchases') : 'Nothing spent') + (running ? '\n' + money(cum[d]) + ' so far this month' : '');
    return d > today
      ? html`<button type="button" class="db fut" style="--v:0" aria-label="${fmt(d)}" disabled><i></i></button>`
      : html`<button type="button" class="db${d === today ? ' now' : ''}${top && v > top ? ' cut' : ''}" tabindex="${d === stop ? 0 : -1}" data-day="${
        d}" data-onclick="App.txDay(this.dataset.day)" style="--v:${Math.min(1, Math.max(0, running ? cum[d] : v) / most).toFixed(3)}" data-tip="${tip}" aria-label="${
        label}"><i></i></button>`;
  }));
  return { n: ++stripN, html: html`<section class="panel txsum" id="txsum" data-selfmorph data-k="${key}" data-n="${
    stripN}"><div class="ts-k"><div><span class="eyebrow">Spent</span><strong class="num">${
    money0(spent)}</strong></div><div><span class="eyebrow">Earned</span><strong class="num pos">${
    money0(earned)}</strong></div><div><span class="eyebrow">Net</span><strong class="num${net < 0 ? ' neg' : ''}">${
    net > 0 ? '+' : ''}${money0(net)}</strong></div></div>${
    list.length ? html`<div class="dbars" role="toolbar" data-arrows="1" aria-label="Spending each day">${bars}</div>` : ''}</section>` };
}

// On a phone the first tap on a day's bar shows its tip (see polish.ts) and a second tap on it goes to the day, since
// scrolling away straight off would leave the tip floating over the feed. A mouse or keyboard goes there at once.
let tapType = '', armed = '', armedAt = 0;
document.addEventListener('pointerdown', e => { tapType = e.pointerType; }, true);

// Scrolls the feed to a day (from the bars above), loading older pages until it's there. A day with nothing on it
// goes to the closest day before it.
async function txDay(day: string, now = false) {      // now: that second tap has already been made (a chart's data-go, polish.ts)
  const touch = !now && tapType && tapType !== 'mouse', tip = el('tip');
  tapType = '';
  if (touch && (armed !== day || Date.now() - armedAt > 2500)) {
    armed = day; armedAt = Date.now();
    tip.textContent += '\nTap again to see this day';
    const r = document.querySelector<HTMLElement>(`.dbars .db[data-day="${day}"]`)?.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
    if (r) { tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px'; tip.style.top = Math.max(8, r.top - h - 10) + 'px'; }
    return;
  }
  armed = ''; tip.hidden = true;
  const find = () => [...document.querySelectorAll<HTMLElement>('#view tr.dayhead')].find(h => h.dataset.day! <= day);
  let more = true;
  while (!find() && more) more = await App.feedMore();
  const h = find();
  if (!h) return toast('Nothing on ' + fmtDay(day));
  const body = h.closest<HTMLElement>('tbody.day') || h;
  body.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  body.classList.remove('flash'); void body.offsetWidth; body.classList.add('flash');
}

// The methods markup handlers call (see events.ts), added to App and to its type
const methods = {
  txDay,
  fillStrip,
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
