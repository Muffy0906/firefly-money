import { ACCOUNTS, BOOKS, BUDGETS, type Entry, MAIN, NOW, type Part, RATES } from './ledger';

/* A small Firefly III answering from the made-up books (ledger.ts) as version 6.7.24 does, checked against a real one:
   an account's balance is in its own currency and leaves out what is dated later, a payment has the amount in the paying
   account's currency with any other currency noted beside it, the newest come first, and a refund is found by its tag and
   its link. It counts every part of a split in a list's total. It answers no totals of its own (/insight/…): the app adds everything up from the transactions. */
type Q = Record<string, string>;
const own = (k: string) => ACCOUNTS.findIndex(a => a.key === k), today = NOW.slice(0, 10);
const all = BOOKS.map((e, i) => ({ e, id: String(i + 1) })), uniq = (xs: (string | undefined)[]) => [...new Set(xs.filter(Boolean) as string[])].sort();
const CATS = uniq(BOOKS.flatMap(e => e.parts.map(p => p.cat))), TAGS = uniq(BOOKS.flatMap(e => e.parts.flatMap(p => p.tags || [])));
const OTHERS = uniq(BOOKS.flatMap(e => [e.type === 'withdrawal' && own(e.to) < 0 ? 'expense:' + e.to : '', e.type === 'deposit' ? 'revenue:' + e.from : '']));
const accId = (k: string, kind: 'expense' | 'revenue') => own(k) >= 0 ? String(own(k) + 1) : String(100 + OTHERS.indexOf(kind + ':' + k)), nameOf = (k: string) => own(k) >= 0 ? ACCOUNTS[own(k)].name : k;
// The currency a transaction is kept in: the paying account's, or the receiving one's for income
const curOf = (e: Entry) => ACCOUNTS[own(e.type === 'deposit' ? e.to : e.from)].currency;
const inCur = (e: Entry, p: Part, code: string) => curOf(e) === code ? p.amount : p.also && p.also[1] === code ? p.also[0] : NaN;
export const balance = (k: string, date: string) => { const a = ACCOUNTS[own(k)]; return BOOKS.filter(e => e.on <= date).reduce((s, e) => e.parts.reduce((t, p) => t + (e.to === k ? inCur(e, p, a.currency) : 0) - (e.from === k ? inCur(e, p, a.currency) : 0), s), a.opening || 0); };

// What an account held right after a part was entered (in its own currency), as Firefly notes on each one
const after = (k: string, e: Entry, part: number) => { const a = ACCOUNTS[own(k)]; if (!a) return null; const now = all.findIndex(x => x.e === e); let v = a.opening || 0;
  all.forEach((x, i) => { if (x.e.on < e.on || x.e.on === e.on && i <= now) x.e.parts.forEach((p, n) => { if (i < now || x.e !== e || n <= part) v += (x.e.to === k ? inCur(x.e, p, a.currency) : 0) - (x.e.from === k ? inCur(x.e, p, a.currency) : 0); }); });
  return v.toFixed(2); };
const jid = (id: string, k: number) => String(+id * 10 + k);
function group({ e, id }: { e: Entry, id: string }, has: (p: Part, e: Entry) => boolean = () => true) {
  return { type: 'transactions', id, attributes: { group_title: e.title || null, transactions: e.parts.map((p, k) => ({ transaction_journal_id: jid(id, k), type: e.type, date: e.on + 'T00:00:00+00:00', order: k, amount: p.amount.toFixed(12), currency_code: curOf(e),
    foreign_amount: p.also ? p.also[0].toFixed(12) : null, foreign_currency_code: p.also ? p.also[1] : null, description: p.what, source_id: accId(e.from, 'revenue'), source_name: nameOf(e.from), destination_id: accId(e.to, 'expense'), destination_name: nameOf(e.to),
    category_id: p.cat ? String(CATS.indexOf(p.cat) + 1) : null, category_name: p.cat || null, budget_id: p.budget ? String(BUDGETS.findIndex(b => b.name === p.budget) + 1) : null, budget_name: p.budget || null, tags: p.tags || [], bill_id: null, bill_name: null, source_balance_after: after(e.from, e, k), destination_balance_after: after(e.to, e, k), reconciled: false })).filter((_, k) => has(e.parts[k], e)).reverse() } };
}
function accounts(date: string) {
  const at = date || today, mine = ACCOUNTS.map(a => { const v = balance(a.key, at), owed = a.type !== 'asset'; return { type: 'accounts', id: accId(a.key, 'expense'), attributes: { name: a.name, type: owed ? 'liabilities' : 'asset', account_role: a.role || null, currency_code: a.currency, active: !a.closed, include_net_worth: a.netWorth !== false,
    current_balance: v.toFixed(2), debt_amount: owed ? (-v).toFixed(2) : null, opening_balance: a.opening ? String(a.opening) : null, opening_balance_date: a.opening ? '2025-10-31T00:00:00+00:00' : null, liability_type: owed ? a.type : null, liability_direction: owed ? 'debit' : null, interest: owed ? '0' : null, interest_period: owed ? 'monthly' : null } }; });
  return [...mine, ...OTHERS.map((x, i) => ({ type: 'accounts', id: String(100 + i), attributes: { name: x.slice(x.indexOf(':') + 1), type: x.split(':')[0], active: true, currency_code: MAIN, current_balance: '0' } }))];
}
const pages = (xs: unknown[], q: Q) => { const n = +(q.limit || 50), p = +(q.page || 1); return { data: xs.slice((p - 1) * n, p * n), meta: { pagination: { total: xs.reduce<number>((t, x) => t + ((x as { attributes?: { transactions?: unknown[] } }).attributes?.transactions?.length || 1), 0), count: Math.min(n, xs.length), per_page: n, current_page: p, total_pages: Math.max(1, Math.ceil(xs.length / n)) } } }; };
const listed = (q: Q, has: (p: Part, e: Entry) => boolean = () => true) => all.filter(({ e }) => (!q.start || e.on >= q.start) && (!q.end || e.on <= q.end) && (!q.type || q.type === 'all' || q.type === e.type) && e.parts.some(p => has(p, e)))
  .sort((a, b) => b.e.on.localeCompare(a.e.on) || +b.id - +a.id).map(x => group(x, has));      // (of a split, only the parts asked for)
const named = (type: string, names: string[], key = 'name') => names.map((name, i) => ({ type, id: String(i + 1), attributes: { [key]: name, active: true } }));

// The answer to a GET, or null for what it doesn't have (a 404)
export function realFirefly(path: string, q: Q): unknown {
  const [, what, id, sub] = path.split('/'), name = decodeURIComponent(id || '');
  if (path.startsWith('/api/fx/')) return { base: MAIN, rates: RATES };
  if (path === '/transactions') return pages(listed(q), q);
  if (sub === 'transactions') return pages(what === 'accounts' ? listed(q, (_, e) => accId(e.from, 'revenue') === id || accId(e.to, 'expense') === id) : what === 'categories' ? listed(q, p => p.cat === CATS[+id - 1])
    : what === 'budgets' ? listed(q, p => p.budget === BUDGETS[+id - 1].name) : what === 'tags' ? listed(q, p => !!p.tags?.includes(name)) : [], q);
  if (what === 'transaction-journals') {
    const { e, id: gid } = all[Math.floor(+id / 10) - 1];
    if (!sub) return { data: group({ e, id: gid }) };
    const paid = all.find(x => x.e.id && x.e.id === e.refunds);
    return pages(paid ? [{ type: 'transaction_links', id: gid, attributes: { link_type_id: '2', inward_id: jid(paid.id, 0), outward_id: id } }] : [], q);
  }
  if (what === 'accounts') return id ? { data: accounts(q.date).find(a => a.id === id) } : pages(accounts(q.date).filter(a => !q.type || q.type === 'all' || a.attributes.type === q.type), q);
  if (path === '/categories') return pages(named('categories', CATS), q);
  if (path === '/tags') return pages(named('tags', TAGS, 'tag'), q);
  if (path === '/budgets') return pages(named('budgets', BUDGETS.map(b => b.name)), q);
  if (path === '/budget-limits') return pages(['2026-10-01/2026-10-31', '2026-11-01/2026-11-30', '2026-12-01/2026-12-31'].map(x => x.split('/')).filter(([s, e]) => s <= q.end && e >= q.start)
    .flatMap(([s, e], m) => BUDGETS.map((b, i) => ({ type: 'budget_limits', id: String(m * 10 + i + 1), attributes: { start: s + 'T00:00:00+00:00', end: e + 'T23:59:59+00:00', budget_id: String(i + 1), currency_code: MAIN, amount: String(b.limit) } }))), q);
  if (path === '/currencies') return pages([MAIN, ...Object.keys(RATES)].map((code, i) => ({ type: 'currencies', id: String(i + 1), attributes: { code, name: code, symbol: code, decimal_places: 2, enabled: true, primary: code === MAIN, default: code === MAIN } })), q);
  if (path === '/link-types') return pages([{ type: 'link_types', id: '2', attributes: { name: 'Refund', inward: 'is (partially) refunded by', outward: '(partially) refunds' } }], q);
  if (path === '/search/transactions') { const d = (k: string) => new RegExp(k + ':(\\S+)').exec(q.query)?.[1]; return pages(listed({ start: d('date_after') || '', end: d('date_before') || '', type: d('transaction_type') || '' }, p => !/has_no_category/.test(q.query) || !p.cat), q); }
  return ['/bills', '/recurrences', '/piggy-banks', '/available-budgets', '/attachments', '/rules', '/object-groups'].includes(path) ? pages([], q) : null;
}
