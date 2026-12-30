import { Html, html, htmlList } from './html';
import { approx, fmtD, fmtDay, money, moneyIn, num, parseIso, S, todayIso } from './base';
import { convertToPrimary, fxOn, isForeign } from './fx';
import { LS, daysBetween } from './helpers';
import { logoImg } from './logo';
import { dropRows } from './motion';
import { t as tr } from './spanish';
import { hoursText, learnRate, lensOn } from './worklens';
import type { FFGroup } from './firefly';

/* ================= Transactions: normalize ================= */
// One split (Firefly "transaction") of a group, in the shape the app uses
export type Split = { dates?: Partial<Record<DateKey, string>>,
  jid: string, type: string, date: string, amount: number, description: string,
  source_id: string, source_name: string, source_type: string, destination_id: string, destination_name: string, destination_type: string,
  category: string, category_id?: string, budget_id: string, budget_name: string, bill_id: string, bill_name: string, tags: string[], notes: string,
  sba: string | null | undefined, dba: string | null | undefined,      // source/destination balance after, when Firefly sends it
  fa: string, fc: string, reconciled: boolean,                         // foreign amount and currency
  lat: number | null, lng: number | null,                              // where it was paid, when known
  // A split in another currency: amount above is in the main currency so sums can add it (core/fx.ts; 0 when it
  // can't be converted, see unconv), native is what Firefly has and cur its currency. Rows show native, forms edit it.
  native: number, cur: string, unconv?: boolean,
};
// A transaction group: what the app calls a transaction. type and date are its first split's.
// cur: the one foreign currency all its splits are in ('' when they're in the main currency or mixed), nativeTotal their sum in it
export type Group = { id: string, title: string, type: string, date: string, splits: Split[], total: number, cur?: string, nativeTotal?: number, unconv?: boolean };
// The other dates Firefly keeps beside a transaction's own, when it has any
export const DATE_KEYS = [['interest_date', 'Interest date'], ['book_date', 'Book date'], ['process_date', 'Processing date'], ['due_date', 'Due date'], ['payment_date', 'Payment date'], ['invoice_date', 'Invoice date']] as const;
export type DateKey = typeof DATE_KEYS[number][0];
function datesOf(t: Partial<Record<DateKey, string | null>>): { dates?: Partial<Record<DateKey, string>> } {
  const out = DATE_KEYS.flatMap(([k]) => t[k] ? [[k, String(t[k]).slice(0, 10)]] : []);
  return out.length ? { dates: Object.fromEntries(out) } : {};
}
export function normGroup(g: FFGroup): Group {
  const a: Partial<FFGroup['attributes']> = g.attributes || {};
  // (paid in another currency with the main-currency amount noted on it: that is what it really came to, not today's rate)
  const splits: Split[] = (a.transactions || []).map(t => { const foreign = isForeign(t.currency_code), noted = foreign && !!t.foreign_currency_code && !isForeign(t.foreign_currency_code) && num(t.foreign_amount),
    conv = noted && fxOn() ? Math.abs(noted) : foreign ? convertToPrimary(t.amount, t.currency_code) : num(t.amount); return {
    jid: String(t.transaction_journal_id), type: t.type, date: t.date, amount: conv ?? 0, native: num(t.amount), cur: foreign ? String(t.currency_code).toUpperCase() : '', ...(conv == null ? { unconv: true } : {}), description: t.description || '',
    source_id: String(t.source_id || ''), source_name: t.source_name || '', source_type: t.source_type || '',
    destination_id: String(t.destination_id || ''), destination_name: t.destination_name || '', destination_type: t.destination_type || '',
    category: t.category_name || '', category_id: t.category_id ? String(t.category_id) : '', budget_id: t.budget_id ? String(t.budget_id) : '', budget_name: t.budget_name || '',
    bill_id: t.bill_id ? String(t.bill_id) : '', bill_name: t.bill_name || '', tags: t.tags || [], notes: t.notes || '',
    sba: t.source_balance_after, dba: t.destination_balance_after,
    fa: t.foreign_amount != null && t.foreign_amount !== '' ? String(num(t.foreign_amount)) : '', fc: t.foreign_currency_code || '', reconciled: !!t.reconciled,
    ...datesOf(t), lat: t.latitude != null && t.latitude !== '' ? Number(t.latitude) : null, lng: t.longitude != null && t.longitude !== '' ? Number(t.longitude) : null,
  }; });
  const f: Partial<Split> = splits[0] || {}, cur = f.cur && splits.every(x => x.cur === f.cur) ? f.cur : '';
  return { id: String(g.id), title: a.group_title || '', type: f.type as string, date: f.date as string, splits, total: splits.reduce((s, x) => s + x.amount, 0),
    cur, nativeTotal: splits.reduce((s, x) => s + x.native, 0), ...(splits.some(x => x.unconv) ? { unconv: true } : {}) };
}

// The body for PUT /transactions/{id}. Firefly takes the list as every part the group keeps and deletes
// any part left out, so send them all and change only the parts patch returns fields for.
export function groupUpdate(g: Group, patch: (s: Split) => Record<string, unknown> | null | undefined, extra: Record<string, unknown> = {}) {
  const body: Record<string, unknown> = { apply_rules: false, ...extra, transactions: g.splits.map(s => ({ ...patch(s), transaction_journal_id: s.jid })) };
  if (g.splits.length > 1) body.group_title = g.title || g.splits[0].description;
  return body;
}

// Firefly keeps an account's opening balance as a transaction in whatever currency the account had when it was made, and
// changing the account's currency later leaves it there: the account then adds up to 0 in its new currency. These are the
// opening-balance groups with a part in another currency than `code`, as PUT /transactions/{id} bodies that move them to it
// (the amount stays as it is: 55,000 stays 55,000).
export function openingRepairs(groups: Group[], code: string): { id: string, body: Record<string, unknown> }[] {
  return groups.filter(g => g.splits.some(s => s.type === 'opening balance' && (s.cur || S.currency) !== code))
    .map(g => ({ id: g.id, body: groupUpdate(g, () => ({ currency_code: code })) }));
}

// Firefly rejects a location without zoom_level ("Undefined array key zoom_level"), so always send all three.
export const placeFields = (latitude: number, longitude: number) => ({ latitude, longitude, zoom_level: 16 });
export const unplaceFields = () => ({ latitude: null, longitude: null, zoom_level: null });

// Signed amount: negative = money out. With an account in view, sign is relative to that account.
// What moved an account of yours, out of every kind Firefly has: reconciling adjustments count, but what it was opened with isn't a move
export const balanceMoves = (groups: Group[]) => groups.filter(g => g.type !== 'opening balance');
export function signed(g: Group, accountId?: string) {
  if (accountId) return g.splits.reduce((s, x) => s + (x.source_id === accountId ? -x.amount : x.destination_id === accountId ? x.amount : 0), 0);
  if (g.type === 'withdrawal') return -g.total;
  if (g.type === 'deposit') return g.total;
  return 0;
}
// The same in the transaction's own currency, for a row of a foreign-currency transaction
export function signedNative(g: Group, accountId?: string) {
  if (accountId) return g.splits.reduce((s, x) => s + (x.source_id === accountId ? -x.native : x.destination_id === accountId ? x.native : 0), 0);
  return g.type === 'withdrawal' ? -(g.nativeTotal || 0) : g.type === 'deposit' ? (g.nativeTotal || 0) : 0;
}
// A split's amount in an account's own currency: what Firefly has, or its foreign amount when that is the account's
// currency (a transfer between two currencies is kept in the source's, with the other side as the foreign amount)
export const nativeFor = (s: Split, code: string) => code && code !== (s.cur || S.currency) ? s.fc === code && s.fa ? Math.abs(num(s.fa)) : code === S.currency ? s.amount : s.native : s.native;
// Under a foreign amount: what it is in the main currency, or that it couldn't be converted (and so isn't in any total)
export const fxEq = (v: number, unconv?: boolean) => unconv ? html`<span class="fx-eq fx-no" title="No exchange rate, so this is left out of totals">not converted</span>` : html`<span class="fx-eq">${approx(Math.abs(v))}</span>`;
// An account's own figure: in its currency, with the main-currency figure under it when it's a foreign one
export const acctAmt = (a: { nat?: unknown, currency: string, unconv?: boolean }, native: number, conv: number, fmt: (n: number) => string = money) => a.nat ? html`${moneyIn(native, a.currency)}${fxEq(conv, a.unconv)}` : fmt(conv);
function amountCell(g: Group, accountId?: string) {
  const v = signed(g, accountId), own = accountId && S.lists?.byId[accountId]?.currency;
  // On an account's own page everything is in that account's currency, like its balance
  if (own) {
    if (own === S.currency) return html`<td class="amt ${v < 0 ? 'neg' : v > 0 ? 'pos' : 'neutral'}">${amtInner(v)}</td>`;
    const nv = g.splits.reduce((s, x) => s + (x.source_id === accountId ? -1 : x.destination_id === accountId ? 1 : 0) * nativeFor(x, own), 0);
    return html`<td class="amt fx ${!nv ? 'neutral' : nv < 0 ? 'neg' : 'pos'}"><span>${nv > 0 ? '+' : ''}${moneyIn(nv, own)}</span>${fxEq(v, g.unconv)}</td>`;
  }
  if (g.cur) {
    const nv = signedNative(g, accountId), xfer = !accountId && g.type === 'transfer';
    return html`<td class="amt fx ${xfer || !nv ? 'neutral' : nv < 0 ? 'neg' : 'pos'}"><span>${!xfer && nv > 0 ? '+' : ''}${moneyIn(xfer ? g.nativeTotal || 0 : nv, g.cur)}</span>${fxEq(xfer ? g.total : v, g.unconv)}</td>`;
  }
  if (!accountId && g.type === 'transfer') return html`<td class="amt neutral">${money(g.total)}</td>`;
  return html`<td class="amt ${v < 0 ? 'neg' : v > 0 ? 'pos' : 'neutral'}">${amtInner(v)}</td>`;
}
// A signed amount, and under money out the hours of work it cost when that lens is on (Settings → Budgets & totals)
export function amtInner(v: number) {
  const hrs = v < 0 && lensOn() ? hoursText(v, true) : '';
  if (v < 0 && lensOn() && !hrs) learnRate();
  return html`<span>${v > 0 ? '+' : ''}${money(v)}</span>${hrs ? html`<span class="hrs" title="Hours of work">${hrs}</span>` : ''}`;
}

// Where an uncategorized transfer went, in place of a plain "Transfer" chip (the icon already says it is one):
// "→ Savings" or "← Checking" with an account in view, "Checking → Savings" in the all-accounts list
export function xferLabel(g: Group, accountId?: string) {
  const one = (k: 'source_name' | 'destination_name') => { const v = [...new Set(g.splits.map(s => s[k]).filter(Boolean))]; return v.length === 1 ? v[0] : ''; };
  const src = one('source_name'), dst = one('destination_name');
  if (accountId) {
    const out = g.splits.every(s => s.source_id === accountId), inn = g.splits.every(s => s.destination_id === accountId);
    if (out && dst) return '→ ' + dst;
    if (inn && src) return '← ' + src;
  }
  return src && dst ? src + ' → ' + dst : 'Transfer';
}

/* ---------- Merchant avatars ---------- */
const AV_NOISE = /^(sq|tst|pos|ach|dd|pp|paypal|aplpay|sp|py|ic|in|web|pmt)\s*\*\s*|^(sq|tst)\s+/i;
export function payeeOf(g: Group) {
  const f: Partial<Split> = g.splits[0] || {};
  if (g.type === 'transfer') return { name: g.splits.length > 1 ? (g.title || f.description) : f.destination_name || f.description, kind: 'transfer' };
  if (g.type === 'reconciliation') return { name: String(f.description || '?'), kind: g.type };      // its other side is an account Firefly keeps for itself
  const side = g.type === 'deposit' ? 'source_name' : 'destination_name';
  const names = [...new Set(g.splits.map(s => s[side]).filter(Boolean))];
  let name = names.length === 1 ? names[0] : (g.title || f.description);
  if (!name || /^\(?(no name|cash account)\)?$/i.test(name)) name = f.description;
  return { name: String(name || '?'), kind: g.type };
}
export function monogram(name: string) {
  const words = String(name).replace(AV_NOISE, '').replace(/[^A-Za-z0-9&' ]+/g, ' ').split(/\s+/).filter(w => w && !/^(the|and|of|inc|llc|co)$/i.test(w));
  if (!words.length) return '•';
  if (words.length === 1 || /^\d/.test(words[1])) return (/^[A-Z]{2,4}$/.test(words[0]) ? words[0].slice(0, 2) : words[0][0]).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}
function hueOf(name: string) {
  let h = 0; const k = String(name).replace(AV_NOISE, '').toLowerCase().replace(/[^a-z]/g, '').slice(0, 10);
  for (let i = 0; i < k.length; i++) h = (h * 31 + k.charCodeAt(i)) >>> 0;
  return h % 360;
}
export function avatarHtml(g: Group, cls = '') {
  const p = payeeOf(g);
  if (p.kind === 'transfer') return html`<span class="av xfer ${cls}" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h13M13 4l4 4-4 4M20 16H7M11 12l-4 4 4 4"/></svg></span>`;
  return nameAvatar(p.name!, cls);     // only a transfer's name can be missing
}
// A coloured monogram for a payee or account name, with its logo on top when there is one
export const nameAvatar = (name: string, cls = '') => html`<span class="av ${cls}" style="--h:${hueOf(name)}" aria-hidden="true">${monogram(name)}${logoImg(name)}</span>`;

/* ---------- Category colours ---------- */
// The colours for things drawn side by side (a donut's slices, categories compared), the most different ones first. Each keeps its hue
// in every theme and in light and dark, and none is the accent, green or red of anything else (--s1 to --s24 in money.css)
export const SERIES = Array.from({ length: 24 }, (_, i) => 'var(--s' + (i + 1) + ')');
// A category is the same colour in every month and on every page: its place in the saved order (features/catcolors.ts) says which.
// Past the 24th they start again, deeper (paler in the dark). Without an order yet, the name picks one
export function catColor(name: string) {
  if (!name) return '';
  const i = (LS.get('catOrder', []) as string[]).indexOf(name), n = SERIES.length;
  if (i < 0) return SERIES[hueOf(name) % n];
  return i < n ? SERIES[i] : 'color-mix(in oklab, ' + SERIES[i % n] + ', var(--text) ' + Math.min(70, 35 * Math.floor(i / n)) + '%)';
}
// The dot that goes before a category's name where nothing else there has its colour
export const catDot = (name: string) => name ? html`<i class="cat-dot" style="--cat:${catColor(name)}" aria-hidden="true"></i>` : '';

/* ---------- Day labels for the grouped feed ---------- */
export function dayLabel(iso: string) {
  const d = String(iso).slice(0, 10), t = todayIso(), diff = daysBetween(d, t);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  if (diff === -1) return 'Tomorrow';
  const dt = parseIso(d);
  if (diff > 1 && diff < 7) return fmtD(dt, { weekday: 'long' });
  return fmtD(dt, { weekday: 'short', month: 'short', day: 'numeric', ...(dt.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
}
// A day header's title: "Today · Tue, Oct 28", "Sunday · Oct 26", "Thu, Oct 2"
function dayTitle(iso: string) {
  const d = String(iso).slice(0, 10), rel = dayLabel(d), diff = daysBetween(d, todayIso());
  if (diff >= 7 || diff < -1) return html`${rel}`;           // already a full date
  const date = fmtD(d, diff > 1 ? { month: 'short', day: 'numeric' } : { weekday: 'short', month: 'short', day: 'numeric' });
  return html`${rel}<span class="dd"> · ${date}</span>`;
}
// What a rendered transaction row was drawn from, by group id, so a row can be redrawn or edited in place
export type TxMeta = { g: Group, accountId: string, opts: { select: boolean, accountId: string } };
// cut: the list stops here but its last day may not, so that day's total is left out
export type TxRowsOpts = { select?: boolean, accountId?: string, empty?: string, cut?: boolean };
// A transaction shown outside a feed: its right-click menu can then do and copy as much as in one (features/menuitems.ts)
export const keepTx = (g: Group) => { S.txMeta[g.id] = { ...(S.txMeta[g.id] || { accountId: '', opts: { select: false, accountId: '' } }), g }; return g; };
export function txRows(groups: Group[], opts: TxRowsOpts = {}) {
  if (S.pendingDel && S.pendingDel.size) groups = groups.filter(g => !S.pendingDel.has(g.id));
  if (!groups.length) return html`<div class="center-empty">${opts.empty || 'No transactions.'}</div>`;
  const cols = (opts.select ? 1 : 0) + 4;
  // Net per day (relative to the account when one is in view; transfers count as zero otherwise)
  const byDay: Record<string, number> = {};
  const perDay: Record<string, number> = {};     // rows in each day, for the height a day off screen is given (money.css)
  groups.forEach(g => { const d = String(g.date).slice(0, 10); perDay[d] = (perDay[d] || 0) + 1; byDay[d] = (byDay[d] || 0) + signed(g, opts.accountId); });
  if (opts.cut) byDay[String(groups[groups.length - 1].date).slice(0, 10)] = 0;
  let lastDay = '';
  const rows = htmlList(groups.map(g => {
    const f = g.splits[0], multi = g.splits.length > 1, day = String(g.date).slice(0, 10);
    const desc = multi ? (g.title || f.description) : f.description;
    const dests = [...new Set(g.splits.map(s => s.destination_name))], srcs = [...new Set(g.splits.map(s => s.source_name))];
    const flow = (srcs.length > 1 ? srcs.length + ' sources' : srcs[0]) + ' → ' + (dests.length > 1 ? dests.length + ' payees' : dests[0]);
    const cats = [...new Set(g.splits.map(s => s.category).filter(Boolean))];
    const buds = [...new Set(g.splits.map(s => s.budget_name).filter(Boolean))];
    const tags = [...new Set<string>(g.splits.flatMap(s => s.tags))].filter(t => !t.startsWith('Data Import on'));
    const fx = htmlList(g.splits.filter(s => s.fa && s.fc).map(s => html`<span class="chip">${s.fc} ${num(s.fa).toFixed(2)}</span>`));
    const inl = (k: string) => multi || g.type === 'reconciliation' ? '' : html` inl" data-k="${k}" role="button" tabindex="0" data-onclick="event.stopPropagation();App.pick(this)" title="Change ${k}`;
    const chips = html`<span class="cat-s${inl('category')}">${
      cats.length ? cats.join(', ') : g.type === 'withdrawal' ? 'Uncategorized' : g.type === 'deposit' ? 'Income'
        : g.type === 'reconciliation' ? 'Reconciliation' : xferLabel(g, opts.accountId)
      }</span>${
      fx}${multi ? html`<span class="chip">${g.splits.length} splits</span>` : ''}${
      htmlList(buds.map(b => html`<span class="bud-s${inl('budget')}">${tr('{name} budget', { name: b })}</span>`))}${
      !buds.length && !multi && g.type === 'withdrawal' ? html`<span class="chip ghost${inl('budget')}">+ Budget</span>` : ''}${
      htmlList(tags.map(t => html`<span class="tag-s">#${t}</span>`))}`;
    S.txMeta[g.id] = { g, accountId: opts.accountId || '', opts: { select: !!opts.select, accountId: opts.accountId || '' } };
    let dh: Html | '' = '';
    if (day !== lastDay) {
      const close = lastDay ? html`</tbody>` : ''; lastDay = day; const net = byDay[day];
      dh = html`${close}<tbody class="day" style="--rows:${perDay[day]}"><tr class="dayhead" data-day="${day}"><td colspan="${cols}"><div><span class="dl">${
        dayTitle(day)}</span>${
        Math.abs(net) >= .005 ? html`<span class="num ${net < 0 ? '' : 'pos'}">${net > 0 ? '+' : ''}${money(net)}</span>` : ''}</div></td></tr>`;
    }
    return html`${dh}<tr class="click" data-gid="${g.id}" data-day="${day}"${
      cats.length ? html` style="--cat:${catColor(cats[0])}"` : ''} data-onclick="App.editTx('${g.id}')">${
      opts.select ? html`<td class="sel" data-onclick="event.stopPropagation()"><input type="checkbox" data-sel="${g.id}" data-onchange="App.selChanged()"${
        (S.sel || new Set()).has(g.id) ? ' checked' : ''} aria-label="Select ${desc}, ${fmtDay(g.date)}"></td>` : ''
      }<td><div class="txmain">${
      avatarHtml(g)}<div class="txt"><button type="button" class="desc open-row">${desc}</button><div class="meta">${
      chips}</div></div></div></td><td class="fromto hide-s"><span>${flow}</span></td><td class="catcol hide-s"><span class="${cats.length ? '' : 'neutral'}${
      inl('category')}">${cats.length ? cats.join(', ') : '—'}</span></td>${amountCell(g, opts.accountId)}</tr>`;
  }));
  return html`<table class="tbl feed${opts.select ? ' has-sel' : ''}">${rows}</tbody></table>`;
}
// Takes deleted transactions off the list. A day with nothing left under it goes as a whole
export function dropTx(ids: string[]) {
  const rows = [...document.querySelectorAll<HTMLElement>('#view tr[data-gid]')].filter(tr => ids.includes(tr.dataset.gid!));
  const days = [...new Set(rows.map(tr => tr.closest<HTMLElement>('tbody.day')))].filter(d => d && ![...d.querySelectorAll<HTMLElement>('tr[data-gid]')].some(tr => !rows.includes(tr))) as HTMLElement[];
  dropRows([...days, ...rows.filter(tr => !days.some(d => d.contains(tr)))]);
  rows.forEach(tr => { tr.dataset.gid = ''; tr.removeAttribute('data-onclick'); });       // (gone, as far as anything but the eye goes)
}
