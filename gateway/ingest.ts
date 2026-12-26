/* Payments from an iPhone Shortcut (a Wallet "Transaction" automation, see docs/apple-pay.md). It POSTs each Apple Pay tap to
   /api/money-ingest with {amount, merchant, card}, and this records it in Firefly as a withdrawal from the account that matches the
   card, tagged "Apple Pay". The Shortcut can't sign in, so it sends a key instead: Settings in the app shows it (a GET with a
   session). The key is made from DASH_PASSWORD and FIREFLY_TOKEN, so changing either gives a new key, and the old one stops working. */
import { type Secrets, mac, same } from './session.ts';

// One request to Firefly (path without /api/v1), sent with the server's token
export type Firefly = (method: string, path: string, query: string, body: string) => Promise<{ status: number, text: string }>;
export type Ask = { method: string, auth?: string, signedIn: boolean, body: string };      // signedIn: by session and X-Money, like any other read
export type Answer = { status: number, headers: Record<string, string>, body: string };
type Account = { id: string, name: string, number: string, currency: string };
type Cards = { exists: boolean, cards: Record<string, unknown>, unmatched: string[], applePayTag: boolean };
type Part = { type?: string, date?: string, amount?: string, foreign_amount?: string | null, description?: string, source_name?: string, destination_id?: string, destination_name?: string,
  category_name?: string | null, budget_id?: string | null, tags?: string[] };
type Usual = { category_name?: string, budget_id?: string, tags?: string[] };
// Firefly's answers, as far as this reads them
type Row<T> = { id: string, attributes?: T };
type List<T> = { data?: Row<T>[] };
type Groups = List<{ transactions?: Part[] }>;

const TAG = 'Apple Pay', REFUND_TAG = 'Refund', AUTO_TAGS = [TAG, REFUND_TAG, 'Check amount'];
const key = (s: Secrets) => mac(s.token, 'money-ingest\n' + s.password);

// "$1,234.56", "1.234,56 €", "-4.50", 12.3 → "1234.56", "1234.56", "-4.50", "12.30"; null when there's no number
export function parseAmount(v: unknown): string | null {
  if (typeof v === 'number') return isFinite(v) && v !== 0 ? v.toFixed(2) : null;
  const s = String(v || '').replace(/[\s ]/g, ''), neg = /^[^\d]*[-−(]/.test(s);
  let n = s.replace(/[^\d.,]/g, '');
  if (!/\d/.test(n)) return null;
  const dot = n.lastIndexOf('.'), comma = n.lastIndexOf(',');
  // the last separator is the decimal point when two or fewer digits follow it ("4,50"), else it groups thousands
  const dec = Math.max(dot, comma);
  if (dec >= 0 && (n.length - dec - 1 <= 2 || /^0[.,]\d+$/.test(n))) n = n.slice(0, dec).replace(/[.,]/g, '') + '.' + n.slice(dec + 1);
  else n = n.replace(/[.,]/g, '');
  const x = parseFloat(n);
  const out = (neg ? -x : x).toFixed(2);
  return x > 0 && +out !== 0 ? out : null;      // under half a cent rounds to nothing: no payment
}

// The currency an amount is written in, from its code or symbol ("EUR 12", "€12", "CA$5"), or null when it doesn't
// say: a plain "$" is taken as the account's own currency.
const SYMBOLS: [string, string][] = [['US$', 'USD'], ['CA$', 'CAD'], ['C$', 'CAD'], ['AU$', 'AUD'], ['A$', 'AUD'], ['NZ$', 'NZD'], ['HK$', 'HKD'], ['S$', 'SGD'], ['MX$', 'MXN'],
  ['R$', 'BRL'], ['€', 'EUR'], ['£', 'GBP'], ['¥', 'JPY'], ['₹', 'INR'], ['₩', 'KRW'], ['₪', 'ILS'], ['₺', 'TRY'], ['฿', 'THB'], ['₱', 'PHP'], ['zł', 'PLN']];
export function parseCurrency(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const code = /(?:^|[^A-Za-z])([A-Z]{3})(?![A-Za-z])/.exec(v);
  if (code) return code[1];
  const sym = SYMBOLS.find(x => v.indexOf(x[0]) >= 0);
  return sym ? sym[1] : null;
}
// Latitude and longitude from the Shortcut's location, or null
function parseSpot(lat: unknown, lng: unknown) {
  const a = parseFloat(String(lat === undefined ? '' : lat).replace(',', '.')), o = parseFloat(String(lng === undefined ? '' : lng).replace(',', '.'));
  return isFinite(a) && isFinite(o) && Math.abs(a) <= 90 && Math.abs(o) <= 180 && (a || o) ? { latitude: a, longitude: o } : null;
}

const words = (s: unknown) => String(s || '').toLowerCase().replace(/[\x00-\x2f\x3a-\x40\x5b-\x60\x7b-\x7f]+/g, ' ').trim();
// Words that say what kind of card it is rather than which one, so they don't count as a match on their own
const GENERIC = ['card', 'credit', 'debit', 'visa', 'mastercard', 'signature', 'preferred', 'rewards', 'world', 'elite', 'the', 'my', 'account', 'bank', 'and'];
const telling = (s: unknown) => words(s).split(' ').filter(w => w.length >= 3 && GENERIC.indexOf(w) < 0);
// The account a Wallet card name means: the same name, one name inside the other ("Apple Card" ↔ "Apple Card
// (Goldman)"), the card's last four digits at the end of the account number, or the most telling words in common
// ("Freedom Unlimited" ↔ "Chase Freedom"). Null unless exactly one fits.
export function matchAccount<T extends { name: string, number?: string }>(accounts: T[], card: unknown): T | null {
  const c = words(card); if (!c) return null;
  const tries: ((a: T) => boolean)[] = [
    a => words(a.name) === c,
    a => { const n = words(a.name); return n.length >= 3 && (c.includes(n) || n.includes(c)); },
    a => { const d = /(\d{4})\D*$/.exec(String(card)), num = (a.number || '').replace(/\D/g, ''); return !!d && num.length >= 4 && num.endsWith(d[1]); },
  ];
  for (const fits of tries) { const hits = accounts.filter(fits); if (hits.length === 1) return hits[0]; if (hits.length > 1) return null; }
  const cw = telling(card), score = (a: T) => telling(a.name).filter(w => cw.indexOf(w) >= 0).length;
  let best: T | null = null, top = 0, tie = false;
  for (const a of accounts) { const n = score(a); if (n > top) { best = a; top = n; tie = false; } else if (n && n === top) tie = true; }
  return top && !tie ? best : null;
}

async function ask<T>(firefly: Firefly, method: string, path: string, query = '', body?: unknown): Promise<{ status: number, data: T | null }> {
  const res = await firefly(method, path, query, body === undefined ? '' : JSON.stringify(body));
  let data: T | null = null;
  try { data = JSON.parse(res.text || 'null'); } catch { /* not JSON */ }
  return { status: res.status, data };
}
async function own(firefly: Firefly): Promise<Account[]> {
  const out: Account[] = [];
  for (const type of ['asset', 'liabilities']) {
    const res = await ask<List<{ name?: string, active?: boolean, account_number?: string, iban?: string, currency_code?: string }>>(firefly, 'GET', '/accounts', 'type=' + type + '&limit=500');
    if (res.status !== 200) throw new Error('Firefly answered ' + res.status);
    for (const x of res.data?.data || []) {
      const a = x.attributes || {};
      if (a.active !== false) out.push({ id: x.id, name: a.name || '', number: a.account_number || a.iban || '', currency: a.currency_code || '' });
    }
  }
  return out;
}
// Cards picked by hand in the app (Settings → Apple Pay), kept in a Firefly preference so this server and every
// device see them: {cards: {"<Wallet card name>": "<account id>"}, unmatched: ["<card name with no account yet>"]}
const PREF = 'money_cards';
async function cardPrefs(firefly: Firefly): Promise<Cards> {
  type Kept = { cards?: Cards['cards'], unmatched?: string[], applePayTag?: boolean } | null;
  const res = await ask<{ data?: { attributes?: { data?: Kept | string } } }>(firefly, 'GET', '/preferences/' + PREF), kept = res.status === 200 ? res.data?.data?.attributes?.data : null;
  let d: Kept = null;
  try { d = typeof kept === 'string' ? JSON.parse(kept) : kept || null; } catch { /* not JSON: as if there were none */ }
  return { exists: res.status === 200, cards: d?.cards || {}, unmatched: d?.unmatched || [], applePayTag: d?.applePayTag !== false };
}
// Remember a card nothing matched, so the app can offer to pick its account
async function noteUnmatched(firefly: Firefly, prefs: Cards, card: unknown) {
  if (!card || prefs.unmatched.some(x => words(x) === words(card))) return;
  const data = JSON.stringify({ cards: prefs.cards, unmatched: prefs.unmatched.concat([String(card).slice(0, 100)]).slice(-10), applePayTag: prefs.applePayTag });
  try {
    if (prefs.exists) await ask(firefly, 'PUT', '/preferences/' + PREF, '', { data });
    else await ask(firefly, 'POST', '/preferences', '', { name: PREF, data });
  } catch { /* only a convenience */ }
}
function pickedAccount(accounts: Account[], prefs: Cards, card: unknown): Account | null {
  const c = words(card), name = Object.keys(prefs.cards).find(n => words(n) === c);
  return name === undefined ? null : accounts.find(a => a.id === String(prefs.cards[name])) || null;
}

// Firefly's latest rate from one currency to another (or the inverse of the other way round), or null
async function rate(firefly: Firefly, from: string, to: string): Promise<number | null> {
  try {
    type Rate = { from_currency_code?: string, from?: string, to_currency_code?: string, to?: string, rate?: string, date?: string };
    const res = await ask<List<Rate>>(firefly, 'GET', '/exchange-rates', 'limit=500');
    let best: { date: string, v: number } | null = null;
    for (const x of res.data?.data || []) {
      const a = x.attributes || {}, f = a.from_currency_code || a.from, t = a.to_currency_code || a.to, v = parseFloat(a.rate || '');
      if (!(v > 0) || (best && String(a.date) <= best.date)) continue;
      if (f === from && t === to) best = { date: String(a.date), v };
      else if (f === to && t === from) best = { date: String(a.date), v: 1 / v };
    }
    return best ? best.v : null;
  } catch { return null; }
}

const parts = (x: Groups | null) => (x?.data || []).flatMap(g => g.attributes?.transactions || []);
const byHand = (tag: string) => !AUTO_TAGS.some(auto => words(auto) === words(tag));
// The category, budget and tags last used with this payee, as the app's quick add fills them (features/polish.ts)
async function lastUse(firefly: Firefly, payee: string): Promise<Usual> {
  try {
    const found = await ask<List<{ name?: string }>>(firefly, 'GET', '/search/accounts', 'field=name&type=expense&limit=10&query=' + encodeURIComponent(payee));
    const acc = (found.data?.data || []).find(x => words(x.attributes?.name) === words(payee));
    if (!acc) return {};
    const txs = await ask<Groups>(firefly, 'GET', '/accounts/' + acc.id + '/transactions', 'limit=25&type=withdrawal');
    const splits = parts(txs.data).filter(s => s.destination_id === acc.id);
    const s = splits.find(x => x.category_name) || splits[0], tagged = splits.find(x => Array.isArray(x.tags) && x.tags.some(byHand));
    return { category_name: s?.category_name || undefined, budget_id: s?.budget_id || undefined, tags: (tagged?.tags || []).filter(byHand) };
  } catch { return {}; }
}

// A payment already logged for this account: the same payee and amount, within the last 12 hours (about "the same
// day" whatever time zone Firefly keeps). Firefly's own hash check is too strict to catch a double tap, since the time
// differs. Null when none, or when Firefly can't say (then it just logs).
async function findDuplicate(firefly: Firefly, acc: Account, merchant: string, refund: boolean, abs: string, paid: string): Promise<Part | null> {
  try {
    const day = (ms: number) => new Date(Date.now() + ms).toISOString().slice(0, 10);
    const res = await ask<Groups>(firefly, 'GET', '/accounts/' + acc.id + '/transactions', 'type=' + (refund ? 'deposit' : 'withdrawal') + '&start=' + day(-86400000) + '&end=' + day(86400000) + '&limit=50');
    if (res.status !== 200) return null;
    const amounts = [parseFloat(abs), parseFloat(paid)];
    return parts(res.data).find(s => {
      const payee = refund ? s.source_name : s.destination_name, at = Date.parse(s.date || ''), a = parseFloat(s.amount || ''), fa = parseFloat(s.foreign_amount || '');
      return (words(payee) === words(merchant) || words(s.description) === words(merchant)) && Math.abs(Date.now() - at) <= 43200000
        && amounts.some(x => Math.abs(a - x) < 0.005 || Math.abs(fa - x) < 0.005);
    }) || null;
  } catch { return null; }
}

const say = (status: number, text: string): Answer => ({ status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }, body: text + '\n' });

// GET (signed in to the app): the key for the Shortcut. POST (with the key): log a payment.
export async function ingest(r: Ask, secrets: Secrets, firefly: Firefly): Promise<Answer> {
  if (r.method === 'GET') return r.signedIn ? { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, body: JSON.stringify({ key: key(secrets) }) } : say(401, 'Sign in to Money first.');
  if (r.method !== 'POST') return say(405, 'Use POST.');
  const auth = /^Bearer\s+(\S+)$/i.exec(r.auth || '');
  if (!secrets.password || !auth || !same(auth[1], key(secrets))) return say(401, 'Wrong key: copy it again from Money → Settings → Apple Pay.');

  let b: Record<string, unknown> = {};
  try { b = JSON.parse(r.body || '{}') || {}; } catch { return say(400, 'Send JSON: {"amount", "merchant", "card"}.'); }
  const amount = parseAmount(b.amount), merchant = String(b.merchant || '').trim().slice(0, 200);
  if (!amount) return say(400, 'No amount in "' + String(b.amount || '') + '".');
  if (!merchant) return say(400, 'No merchant.');

  try {
    const accounts = await own(firefly);
    const prefs = await cardPrefs(firefly);
    let acc: Account | null = null;
    if (b.account) {
      acc = words(b.account) ? accounts.find(a => words(a.name) === words(b.account)) || null : null;
      if (!acc) return say(422, 'No account is called "' + b.account + '". Set "account" in the Shortcut to one of: ' + accounts.map(a => a.name).join(', '));
    } else {
      acc = pickedAccount(accounts, prefs, b.card) || matchAccount(accounts, b.card);
      if (!acc) {
        await noteUnmatched(firefly, prefs, b.card);
        return say(422, 'Money doesn’t know which account the card "' + (b.card || '') + '" is. Pick it in Money → Settings → Apple Pay, then pay again.');
      }
    }
    const refund = amount[0] === '-', paid = refund ? amount.slice(1) : amount;
    const usual: Usual = refund ? {} : await lastUse(firefly, merchant);
    const category = String(b.category || '').trim().slice(0, 100);
    if (category && !/^(skip|none|-)$/i.test(category)) usual.category_name = category;
    // A refund is a deposit tagged Refund too (that's what takes it off spending in Money, see features/refunds.ts)
    const tags = prefs.applePayTag ? [TAG] : [], notes: string[] = [];
    if (refund) tags.push(REFUND_TAG); else (usual.tags || []).forEach(tag => { if (!tags.some(x => words(x) === words(tag))) tags.push(tag); });
    // Paid in another currency: record what was paid as the foreign amount, and the account's amount from Firefly's
    // exchange rate (the bank's will differ a little), or the same number to fix by hand when there's no rate.
    const cur = parseCurrency(b.amount);
    let abs = paid, foreign: { foreign_currency_code: string, foreign_amount: string } | null = null, estimated = '';
    if (cur && acc.currency && cur !== acc.currency) {
      const x = await rate(firefly, cur, acc.currency);
      foreign = { foreign_currency_code: cur, foreign_amount: paid };
      if (x) { abs = (parseFloat(paid) * x).toFixed(2); estimated = 'about '; notes.push('Paid ' + paid + ' ' + cur + '; ' + acc.currency + ' amount estimated at Firefly’s rate of ' + Number(x.toFixed(6)) + '.'); }
      else { tags.push('Check amount'); notes.push('Paid ' + paid + ' ' + cur + '. Firefly has no ' + cur + ' to ' + acc.currency + ' rate, so set the ' + acc.currency + ' amount when the bank posts it.'); }
    }
    const spot = parseSpot(b.latitude, b.longitude);
    const split = Object.assign(usual, {
      type: refund ? 'deposit' : 'withdrawal',
      date: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
      amount: abs,
      description: merchant,
      tags,
      notes: notes.join('\n'),
    }, foreign || {}, spot ? { latitude: spot.latitude, longitude: spot.longitude, zoom_level: 16 } : {},
    refund ? { source_name: merchant, destination_id: acc.id } : { source_id: acc.id, destination_name: merchant });
    const force = b.force === true || /^(1|true|yes)$/i.test(String(b.force || ''));
    const dup = force ? null : await findDuplicate(firefly, acc, merchant, refund, abs, paid);
    if (dup) return say(409, 'Not logged: ' + merchant + ' ' + abs + ' (' + acc.name + ') is already there from the last day. To log it anyway, add "force": true to the Shortcut’s request.');
    const res = await ask<{ message?: string, errors?: unknown }>(firefly, 'POST', '/transactions', '', { error_if_duplicate_hash: true, apply_rules: true, fire_webhooks: true, transactions: [split] });
    const what = foreign ? paid + ' ' + foreign.foreign_currency_code + ' (' + (estimated || 'check the ') + abs + ' ' + acc.currency + ')' : abs;
    if (res.status === 200) return say(200, (refund ? 'Refund of ' : 'Logged ') + what + ' at ' + merchant + ' (' + acc.name + ').');
    const msg = res.data?.message || '';
    if (res.status === 422 && /duplicate/i.test(msg + JSON.stringify(res.data?.errors || {}))) return say(200, 'Already logged.');
    return say(502, 'Firefly refused it (' + res.status + '): ' + (msg || 'no reason given'));
  } catch (e) {
    return say(502, 'Couldn’t reach Firefly: ' + (e as Error).message);
  }
}
