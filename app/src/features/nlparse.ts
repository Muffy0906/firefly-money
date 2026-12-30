import { html, htmlList } from '../core/html';
import { App, S, el, money, num, parseAmount } from '../core/base';
import { toast } from '../core/dom';
import { dayLabel } from '../core/feed';
import { type Account, isAsset, isCard, isLiab } from '../core/lists';
import { nlDate } from './nldate';
import { payeeFill } from './polish';
import { smsToQuick } from './smsparse';
import { REFUND_TAG, isRefundTag } from './refunds';
import { collectTx, lastUsed, renderTxForm } from './txform';

/* ---------- Natural-language quick add ---------- */
const FILLER = new Set(['on', 'with', 'via', 'using', 'at', 'for', 'to', 'from', 'paid', 'spent', 'bought', 'got', 'and', 'the', 'a', 'my', 'in']);
const GENERIC = new Set(['card', 'checking', 'savings', 'saving', 'account', 'bank', 'credit', 'debit', 'loan', 'gold', 'the']);
// In many accounts' names, but common in shops' names too: "blue bottle" is a shop, "blue 20 lunch" the blue card
const WEAK = new Set(['card', 'credit', 'debit', 'bank', 'account', 'gold', 'blue', 'green', 'black', 'white', 'red', 'silver', 'platinum', 'cash', 'rewards', 'preferred',
  'reserve', 'everyday', 'travel', 'freedom', 'home', 'house', 'car', 'family', 'student', 'business', 'first', 'one', 'national']);
// Who issues a card is never the shop, though a fee may have made it a payee
const ISSUERS = new Set(['amex', 'american', 'express', 'visa', 'mastercard', 'chase', 'citi', 'citibank', 'discover', 'capital', 'barclays', 'barclaycard', 'hsbc', 'santander', 'revolut',
  'monzo', 'sofi', 'usaa', 'pnc', 'truist', 'schwab', 'fidelity', 'paypal', 'venmo']);
// "Robin's" and "Robin" are the same word
const nameWords = (s: string) => s.toLowerCase().replace(/['’]s(?![\p{L}\p{N}])/gu, '').split(/[\s\-–]+/);
const bare = (s: string) => s.replace(/^["']|["']$/g, '');
const ownAccounts = () => S.lists!.own.filter(a => isAsset(a) || isLiab(a));
// The accounts one typed word could mean. A short start of a word is usually just a word ("cash" is not "Cashback Card"),
// so it takes five letters
function nlAccounts(tok: string, pool = ownAccounts()) {
  const w = nameWords(tok)[0];
  return pool.filter(a => nameWords(a.name).some(x => x === w || (w.length >= 5 && !GENERIC.has(w) && x.startsWith(w))));
}
// The account that the words from `i` on mean, and how many of them it took. Each next word narrows the choice, so
// "robin visa card" is Robin's card, not Robin's first account with "Visa Card" left over as a payee
function nlAccount(ws: string[], i: number, free: (j: number) => boolean) {
  const full = ownAccounts().find(a => a.name.toLowerCase() === bare(ws[i]).toLowerCase());
  if (ws[i][0] === '"') return full ? { a: full, n: 1 } : null;      // one whole name: never an account that only has a word of it
  const w = nameWords(ws[i])[0]; if (w.length < 3) return null;
  let hits = full ? [full] : nlAccounts(w), n = 1;
  for (; hits.length && i + n < ws.length && free(i + n); n++) {
    const next = nlAccounts(ws[i + n], hits); if (!next.length) break;
    hits = next;
  }
  const a = hits.length === 1 ? hits[0] : hits.find(a => nameWords(a.name).join(' ').startsWith(w));
  return a ? { a, n } : null;
}
// Payees by their plain names, shortest first. Kept while the list is the same: this is asked for many times on every key
const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
type Name = { a: Account, n: string, pays: boolean };      // pays: "Zephyr Autopay", which doesn't make "zephyr" a shop
const PAYS = /\b(payment|autopay|pymt|pmt|epay|card|bank)\b/;
const NAMES = new WeakMap<Account[], Name[]>();
function namesOf(pool: Account[]) {
  let l = NAMES.get(pool);
  if (!l) NAMES.set(pool, l = pool.map(a => ({ a, n: plain(a.name) })).map(x => ({ ...x, pays: PAYS.test(x.n) })).sort((x, y) => x.n.length - y.n.length));
  return l;
}
// The payee already in Firefly that the words mean. Only whole words count, so "rent" is not "Elm Grove Rentals" and
// "coffee" is not whichever shop has Coffee somewhere in its name
function nlPayee(pool: Account[], text: string, names = namesOf(pool)) {
  const q = plain(text), tight = q.replace(/ /g, '');
  if (!q) return undefined;
  const exact = names.find(x => x.n === q) || names.find(x => x.n.replace(/ /g, '') === tight);
  const words = exact || names.find(x => x.n.startsWith(q + ' ')) || (q.includes(' ') ? names.find(x => (' ' + x.n + ' ').includes(' ' + q + ' ')) : undefined);
  if (words) return words.a;
  const starts = q.length >= 5 ? names.filter(x => x.n.startsWith(q)) : [];      // half typed: only when one payee fits
  return starts.length === 1 ? starts[0].a : undefined;
}
// Whether the words are a shop in Firefly
const isShop = (pool: Account[], text: string) => !!nlPayee(pool, text, namesOf(pool).filter(x => !x.pays));
const titled = (s: string) => s.replace(/(^|[\s-])\p{Ll}/gu, c => c.toUpperCase());

/* ---------- A whole name from Firefly is one word ----------
   Put in quotes, so nothing in it is read as something else: the 1234 of "Checking 1234" as the amount, the "and" of
   "Fig and Olive" as filler, the "#12" of "Corner Shop #12" as a category. Not a name with a word that says what kind of
   transaction it is ("Interest Income"): that word still counts. */
const KIND = /^(income|salary|paycheck|payday|refund|received|deposit|earned|transfer|transferred|moved|move|pay|paid)$/;
const LONG = new WeakMap<Account[], string[]>();
function longNames(pool: Account[]) {
  let l = LONG.get(pool);
  if (!l) LONG.set(pool, l = pool.map(a => a.name.trim().toLowerCase()).filter(n => /\s/.test(n) && !n.includes('"') && /\p{L}{2}/u.test(n) && !n.split(/\s+/).some(w => KIND.test(w))));
  return l;
}
function quoteNames(text: string): string {
  const L = S.lists!, low = text.toLowerCase();
  let at = -1, len = 0;
  for (const pool of [L.own, L.expense, L.revenue]) for (const n of longNames(pool)) {
    if (n.length <= len) continue;
    for (let i = low.indexOf(n); i >= 0; i = low.indexOf(n, i + 1))
      if (/^$|\s/.test(low[i - 1] || '') && /^$|[\s.,!?;:]/.test(low[i + n.length] || '')) { at = i; len = n.length; break; }
  }
  return at < 0 ? text : quoteNames(text.slice(0, at)) + '"' + text.slice(at, at + len) + '"' + quoteNames(text.slice(at + len));
}
const units = (text: string) => text.split(/("[^"]*")/).map((part, i) => i % 2 ? part : quoteNames(part)).join('');      // what is in quotes already stays

/* ---------- The name being typed, offered faintly after the cursor: Enter, Tab or a tap takes it ---------- */
export type Offer = { at: number, name: string, rest: string };      // at: where the words it stands for start
export function nlComplete(text: string, type = 'withdrawal'): Offer | null {
  const L = S.lists; if (!L || !/\S$/.test(text)) return null;
  const low = text.toLowerCase(), own = new Set(ownAccounts());
  const pool = [...own, ...(type === 'transfer' ? [] : type === 'deposit' ? L.revenue : L.expense)];
  if (pool.some(a => (' ' + low).endsWith(' ' + a.name.toLowerCase()))) return null;      // a whole name already: Enter saves
  // The most words that begin a name win: "corner c" is Corner Cafe, not whatever starts with a c
  for (const at of [...text.matchAll(/\S+/g)].map(m => m.index).slice(-4)) {
    const q = low.slice(at), by = /(^|\s)(on|with|using|via)\s+$/.test(low.slice(0, at));
    if (q.length < 2 || FILLER.has(q) || KIND.test(q) || /^[#@"'\p{Sc}]|^[\d.,/]+\p{Sc}?$/u.test(q) || nlDate([q], 0)) continue;
    let best: Offer | null = null, least = Infinity;
    for (const a of pool) {
      const n = a.name.toLowerCase(), mine = own.has(a), start = n.startsWith(q);
      // Accounts by any word of theirs. Payees only from the start: "coffee" is not whichever shop has Coffee in its name
      if (!start && !(mine && q.length >= 3 && (' ' + n).includes(' ' + q))) continue;
      const rank = (start ? 0 : 200) + (by && !mine ? 1000 : 0) + (!mine && PAYS.test(n) ? 400 : 0) + (a.active === false ? 300 : 0) + Math.min(n.length, 99);
      if (rank < least) { least = rank; best = { at, name: a.name, rest: start ? a.name.slice(q.length) : ' – ' + a.name }; }
    }
    if (best) return best;
  }
  return null;
}
let offer: Offer | null = null;
const atEnd = (q: HTMLInputElement) => q.selectionStart === q.value.length && q.selectionEnd === q.value.length;
// The same line of text laid over the box, with the typed part unseen, so the rest sits right after the cursor in every theme
const TYPE = ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontFeatureSettings', 'fontVariantNumeric', 'fontOpticalSizing', 'letterSpacing', 'wordSpacing', 'paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth'] as const;
function drawOffer(q: HTMLInputElement) {
  q.parentElement!.querySelector('.nlghost')?.remove();
  offer = q.scrollWidth > q.clientWidth ? null : nlComplete(q.value, S.form?.type);      // a full box has no room to show one
  if (!offer) return;
  const g = document.createElement('div'), css = getComputedStyle(q);
  g.className = 'nlghost'; g.setAttribute('aria-hidden', 'true'); g.dataset.userContent = '';
  g.innerHTML = String(html`<i>${q.value}</i><b>${offer.rest}</b>`);
  for (const k of TYPE) g.style[k] = css[k];
  Object.assign(g.style, { left: q.offsetLeft + 'px', top: q.offsetTop + 'px', width: q.offsetWidth + 'px', height: q.offsetHeight + 'px' });
  const rest = g.querySelector('b')!;
  rest.addEventListener('mousedown', e => e.preventDefault());      // the box keeps the cursor, and a phone its keyboard
  rest.addEventListener('click', () => { q.setSelectionRange(q.value.length, q.value.length); nlAccept(q); });
  q.after(g);
}
function nlAccept(q: HTMLInputElement) {
  if (!offer || !atEnd(q) || !q.parentElement?.querySelector('.nlghost')) return false;
  q.value = q.value.slice(0, offer.at) + offer.name;
  q.setSelectionRange(q.value.length, q.value.length);
  nlParse(q.value);
  return true;
}
// With the cursor back inside the text there is nothing after it to complete
document.addEventListener('selectionchange', () => {
  const g = document.querySelector<HTMLElement>('.nlghost'), q = el<HTMLInputElement>('nlq');
  if (g && q && document.activeElement === q) g.style.visibility = atEnd(q) ? '' : 'hidden';
});

const chip = (label: string, value: string) => html`<span class="nlchip"><em>${label}</em>${value}</span>`;
export function nlParse(text: string, submit?: boolean) {
  const f = S.form; if (!f || f.id) return;
  collectTx();
  if (!f.nlBase) { const s0 = f.splits[0]; f.nlBase = { type: f.type, date: f.date, main: f.main, src: f.src, dst: f.dst, defMain: f.defMain, catPre: f.catPre, split: { amount: s0.amount, description: s0.description, counter: s0.counter, category: s0.category, tags: s0.tags } }; }
  const base = f.nlBase, L = S.lists!, ws = units(smsToQuick(text) ?? text).trim().match(/(?:[#@](?:"[^"]+"|'[^']+')|"[^"]+"|'[^']+'|\S+)/g)?.map(w => /^[#@]?["']/.test(w) ? w : w.replace(/(?<=[^.,!?;:])[.,!?;:]+$/, '')) || [], used = new Set(), out: any = {};
  // dates first (so "sep 12" isn't read as an amount of 12)
  for (let i = 0; i < ws.length; i++) { if (used.has(i) || out.date) continue; const r = nlDate(ws, i); if (r) { out.date = r[0]; for (let j = 0; j < r[1]; j++) used.add(i + j); if (/^(last|this|next)$/i.test(ws[i - 1] || '')) used.add(i - 1); } }
  // With several numbers, the one written like money ("$45", "45.20") is the amount. Otherwise the first that doesn't count
  // something ("3 friends", "for 2")
  const nums = ws.flatMap((w, i) => { const n = used.has(i) || !/^\p{Sc}?\d[\d.,]*\p{Sc}?$/u.test(w) ? null : parseAmount(w); return n != null && n > 0 ? [{ n, i }] : []; });
  const counts = (i: number) => /^(\p{L}{2,}s|people|of)$/iu.test(ws[i + 1] || '') || /^(for|with|x)$/i.test(ws[i - 1] || '');
  // "7 eleven 8": a number that opens the text and another that closes it — the closing one is the price
  const ends = nums.length > 1 && nums[0].i === 0 && nums[nums.length - 1].i === ws.length - 1 ? nums[nums.length - 1] : undefined;
  const amt = nums.find(x => /\p{Sc}|[.,]\d\d?\p{Sc}?$/u.test(ws[x.i])) || ends || nums.find(x => !counts(x.i)) || nums[0];
  if (amt) { out.amount = Number.isInteger(amt.n) || /\.\d{3,}$/.test(String(amt.n)) ? String(amt.n) : amt.n.toFixed(2); used.add(amt.i); if (/^(dollars?|bucks|euros?|pounds|rupees)$/i.test(ws[amt.i + 1] || '')) used.add(amt.i + 1); }
  // "got paid 500 from Alex", "Alex paid me 500": money in, though "paid" alone is an expense
  ws.forEach((w, i) => { const two = (w + ' ' + (ws[i + 1] || '')).toLowerCase(); if (!used.has(i) && (two === 'got paid' || two === 'paid me')) { out.type = 'deposit'; used.add(i); used.add(i + 1); } });
  ws.forEach((w, i) => {
    const lw = w.toLowerCase();
    if (used.has(i)) return;
    if (/^(income|salary|paycheck|payday|refund|received|deposit|earned)$/.test(lw)) { out.type = 'deposit'; used.add(i); if (!/^(received|earned)$/.test(lw)) out.kw ||= lw[0].toUpperCase() + lw.slice(1); if (/^(salary|paycheck)$/.test(lw)) out.catHint = 'Salary'; }
    else if (/^(transfer|transferred|moved|move)$/.test(lw)) { out.type = 'transfer'; used.add(i); }
    else if (w[0] === '#' && w.length > 1) {
      const q = w.slice(1).replace(/^["']|["']$/g, ''), key = q.toLowerCase();
      const c = L.categories.find(c => c.name.toLowerCase() === key) || L.categories.find(c => c.name.toLowerCase().startsWith(key));
      out.category ||= c ? c.name : q; used.add(i);
    } else if (w[0] === '@' && w.length > 1) {
      const q = w.slice(1).replace(/^["']|["']$/g, ''), key = q.toLowerCase();
      const matches = L.tags.filter(t => t.name.toLowerCase().startsWith(key)), tag = matches.find(t => t.name.toLowerCase() === key) || (matches.length === 1 ? matches[0] : null);
      (out.tags ||= []).push(tag?.name || q); used.add(i);
    }
  });
  const kind = () => out.type || base.type;
  type Found = { a: Account, i: number, n: number, size: number, from: boolean, to: boolean, shop?: boolean };      // size: how many words of the name were typed
  const accs: Found[] = [], held = new Set<number>();      // held: words that are the shop, whatever accounts are called
  const free = (i: number) => i >= 0 && i < ws.length && !used.has(i) && !FILLER.has(ws[i].toLowerCase()), open = (i: number) => free(i) && !held.has(i);
  const before = (i: number) => (ws[i - 1] || '').toLowerCase(), span = (i: number, n: number) => Array.from({ length: n }, (_, k) => i + k);
  const said = (i: number, n: number) => ws.slice(i, i + n).join(' ').toLowerCase();
  const word = (i: number) => free(i) && !/^pay$/i.test(ws[i]), left = () => ws.some((_, i) => word(i));
  const shop = (t: string) => isShop(L.expense, t) || (out.type === 'deposit' && isShop(L.revenue, t));
  const take = (a: Account, i: number, n: number, more: Partial<Found> = {}) => {
    accs.push({ a, i, n, size: n, from: before(i) === 'from', to: before(i) === 'to', ...more }); span(i, n).forEach(j => used.add(j));
  };
  const drop = (x: Found) => { accs.splice(accs.indexOf(x), 1); span(x.i, x.n).forEach(j => used.delete(j)); };
  // Whether one word goes with the words beside it ("blue bottle"). Not when those are a shop by themselves ("blue starbucks")
  const glued = (i: number) => {
    let a = i, b = i; while (word(a - 1)) a--; while (word(b + 1)) b++;
    return a !== b && !(a < i && shop(said(a, i - a))) && !(b > i && shop(said(i + 1, b - i)));
  };
  // A shop in Firefly named by two words or more ("harbor freight") is that shop, though one of them is in an account's name
  ws.forEach((_, i) => {
    for (let n = Math.min(4, ws.length - i); n > 1; n--) {
      const js = span(i, n); if (!js.every(open) || !shop(said(i, n))) continue;
      if (!ownAccounts().some(a => js.every(j => nameWords(a.name).includes(nameWords(ws[j])[0])))) return js.forEach(j => held.add(j));
    }
  });
  ws.forEach((w, i) => {
    if (!open(i)) return;
    const m = nlAccount(ws, i, open); if (!m) return;
    const { a, n } = m, whole = a.name.toLowerCase() === bare(w).toLowerCase(), size = whole ? nameWords(a.name).length : n, by = /^(on|with|using|via)$/.test(before(i));
    // named twice, "megamart 10 on megamart visa": the fuller name is the card and the other one the shop
    const twice = accs.find(x => x.a.id === a.id); if (twice && size <= twice.size && !by) return;
    // one word of a loan's name is too little ("car wash", "with Sam"): it takes "from"/"to" or more of the name
    if (isLiab(a) && n === 1 && !whole && !/^(from|to)$/.test(before(i)) && !nameWords(a.name).includes(before(i))) return;
    if (n === 1 && !whole && !by && WEAK.has(nameWords(w)[0]) && glued(i)) return;
    if (twice) drop(twice);
    take(a, i, n, { size, shop: !whole && !by && !said(i, n).split(' ').some(x => ISSUERS.has(x)) && shop(said(i, n)) });
  });
  accs.sort((x, y) => x.i - y.i);
  // A purchase has one shop and one account. Words that can be both are the shop when nothing else is, and with several
  // accounts the ones that could be the shop go to it. Not when the text says that money moves between accounts
  if (kind() !== 'transfer' && !(accs.some(x => x.from) && accs.some(x => x.to))) {
    const last = (ok: (x: Found) => boolean | undefined) => accs.filter(ok).pop();
    const only = left() ? undefined : last(x => x.shop); if (only) drop(only);
    for (let x; accs.length > 1 && left() && (x = last(x => x.shop || (x.size === 1 && !GENERIC.has(ws[x.i].toLowerCase()) && glued(x.i))));) drop(x);
  }
  // "pay zephyr 200" with no shop: money to that card or loan
  const paid = !out.type && !left() ? accs.find(x => /^(pay|paid)$/.test(before(x.i)) && (isCard(x.a) || isLiab(x.a))) : undefined;
  if (paid) { out.type = 'transfer'; paid.to = true; used.add(paid.i - 1); }
  // "for groceries" → category if it names one
  ws.forEach((w, i) => { if (!used.has(i) && /^for$/i.test(ws[i - 1] || '') && !out.category) { const c = L.categories.find(c => c.name.toLowerCase().startsWith(w.toLowerCase())); if (c && w.length >= 3) { out.category = c.name; used.add(i); } } });
  if (accs.length >= 2 && !out.type) out.type = 'transfer';
  let who = ws.flatMap((_, i) => free(i) ? [i] : []);
  const unpaid = who.filter(word); if (unpaid.length && shop(unpaid.map(i => ws[i]).join(' '))) who = unpaid;      // "pay megamart 20"
  const typed = titled(who.map(i => bare(ws[i])).join(' ').replace(/[,.]$/, ''));
  const type = kind(), pool = type === 'deposit' ? L.revenue : L.expense;
  const payee = nlPayee(pool, typed)?.name || typed;
  // rebuild the form from the base + what was understood
  f.type = type; f.date = out.date || base.date;
  const sp = f.splits[0];
  Object.assign(sp, base.split);
  if (out.amount) sp.amount = out.amount;
  if (payee) { sp.description = payee; if (type !== 'transfer') sp.counter = payee; }
  else if (out.kw) sp.description = out.kw;
  if (out.category || out.catHint) sp.category = out.category || out.catHint;
  if (out.tags?.length) sp.tags = [...new Set(out.tags)].join(', ');
  if (out.kw === 'Refund' && !sp.tags.split(',').some(isRefundTag)) sp.tags = [sp.tags.trim(), REFUND_TAG].filter(Boolean).join(', ');   // counts against spending, see refunds.ts
  f.main = base.main; f.src = base.src; f.dst = base.dst;
  // an account or category that was typed is kept: the payee's usual ones must not replace it
  f.defMain = accs.length ? '' : base.defMain;
  f.catPre = out.category || out.catHint ? undefined : base.catPre;
  if (type === 'transfer') {
    // "move 200 to savings" names only where it goes: it comes from the account the form had
    const from = accs.find(x => x.from) || accs.find(x => !x.to), to = accs.find(x => x !== from);
    if (from) f.src = from.a.id; if (to) f.dst = to.a.id;
    // a card is paid from a bank account, not from the card used last
    if (paid && !from && L.byId[f.src] && isCard(L.byId[f.src])) { const last = L.byId[lastUsed().src || '']; f.src = last && !isCard(last) ? last.id : ''; }
    if (f.src === f.dst) f.src = '';
    if (!payee && to) sp.description = 'Transfer to ' + to.a.name;
  } else if (accs[0]) f.main = accs[0].a.id;
  f.nl = text;
  f.nlChips = text.trim() ? htmlList([
    type !== base.type ? chip('Type', ({ deposit: 'Income', transfer: 'Transfer', withdrawal: 'Expense' } as Record<string, string>)[type]) : '',
    out.amount ? chip('Amount', money(num(out.amount))) : '',
    out.date ? chip('Date', dayLabel(out.date)) : '',
    sp.category && (out.category || out.catHint) ? chip('Category', sp.category) : '',
    out.tags?.length ? chip(out.tags.length === 1 ? 'Tag' : 'Tags', out.tags.join(', ')) : '',
  ]) : '';
  const caret = el<HTMLInputElement>('nlq') ? el<HTMLInputElement>('nlq').selectionStart : text.length;
  renderTxForm();
  const q = el<HTMLInputElement>('nlq'); if (q && document.activeElement !== q) { q.focus(); try { q.setSelectionRange(caret, caret); } catch (e) { /* ignore */ } }
  if (q) drawOffer(q);
  if (payee && type !== 'transfer') payeeFill(0, payee);   // explicit #category/@tag values are kept; missing fields can still use payee history
  if (submit) {      // only what was typed counts here; saving then waits for the payee's own category (saveTx)
    if (num(sp.amount) > 0 && sp.description.trim()) el<HTMLFormElement>('txForm').requestSubmit();
    else { const miss = el('drawerBody').querySelector<HTMLElement>(num(sp.amount) > 0 ? '[data-k=description]' : '[data-k=amount]'); if (miss) miss.focus(); toast(num(sp.amount) > 0 ? 'Add a description' : 'Add an amount'); }
  }
}

// The methods markup handlers call (see events.ts), added to App and to its type
const methods = {
  nlParse,
  nlAccept,
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
