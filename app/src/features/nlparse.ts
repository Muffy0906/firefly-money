import { html, htmlList } from '../core/html';
import { App, S, el, money, num, parseAmount } from '../core/base';
import { ICON_DOWN, toast } from '../core/dom';
import { dayLabel } from '../core/feed';
import { type Account, isAsset, isCard, isLiab } from '../core/lists';
import { nlDate } from './nldate';
import { payeeFill } from './polish';
import { smsToQuick } from './smsparse';
import { REFUND_TAG, isRefundTag } from './refunds';
import { type TxForm, collectTx, lastUsed, renderTxForm } from './txform';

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
  const w = nameWords(ws[i])[0]; if (w.length < 3) return null;
  const full = ownAccounts().find(a => a.name.toLowerCase() === ws[i].toLowerCase());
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
const NAMES = new WeakMap<Account[], Name[]>();
function namesOf(pool: Account[]) {
  let l = NAMES.get(pool);
  if (!l) NAMES.set(pool, l = pool.map(a => ({ a, n: plain(a.name) })).map(x => ({ ...x, pays: /\b(payment|autopay|pymt|pmt|epay|card|bank)\b/.test(x.n) })).sort((x, y) => x.n.length - y.n.length));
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

/* ---------- A chip that was read wrong: tap it and pick what the words are ---------- */
type Choice = { label: string, on?: boolean, run: (fix: NonNullable<TxForm['nlFix']>) => void };
let choices: Choice[] = [];
// A native list lies unseen over the chip, so a phone shows its own picker and the keyboard works
function chipHtml(label: string, value: string, groups: [string, Choice[]][] = []) {
  if (groups.reduce((n, g) => n + g[1].length, 0) < 2) return html`<span class="nlchip"><em>${label}</em>${value}</span>`;
  return html`<span class="nlchip tap"><em>${label}</em>${value}${ICON_DOWN}<select aria-label="${label}" data-onchange="App.nlFix(this)">${
    htmlList(groups.filter(g => g[1].length).map(([name, list]) => html`<optgroup label="${name}">${
      htmlList(list.map(c => html`<option value="${choices.push(c) - 1}"${c.on ? ' selected' : ''}>${c.label}</option>`))}</optgroup>`))}</select></span>`;
}
function nlFix(list: HTMLSelectElement) {
  const f: TxForm | null = S.form, c = choices[Number(list.value)]; if (!f || !c) return;
  const at = [...document.querySelectorAll('#nlChips select')].indexOf(list);
  c.run(f.nlFix ||= { words: {}, names: {} });
  nlParse(f.nl || '', false, true);
  const all = document.querySelectorAll<HTMLElement>('#nlChips select'); all[Math.min(at, all.length - 1)]?.focus({ preventScroll: true });
}

export function nlParse(text: string, submit?: boolean, fixing?: boolean) {
  const f = S.form; if (!f || f.id) return;
  collectTx();
  if (!f.nlBase) { const s0 = f.splits[0]; f.nlBase = { type: f.type, date: f.date, main: f.main, src: f.src, dst: f.dst, defMain: f.defMain, catPre: f.catPre, split: { amount: s0.amount, description: s0.description, counter: s0.counter, category: s0.category, tags: s0.tags } }; }
  if (!text.trim()) f.nlFix = undefined;
  const base = f.nlBase, L = S.lists!, ws = (smsToQuick(text) ?? text).trim().match(/(?:[#@](?:"[^"]+"|'[^']+')|"[^"]+"|'[^']+'|\S+)/g)?.map(w => /^[#@]?["']/.test(w) ? w : w.replace(/(?<=[^.,!?;:])[.,!?;:]+$/, '')) || [], used = new Set(), out: any = {};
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
  type Found = { a: Account, i: number, n: number, from: boolean, to: boolean, shop?: boolean, set?: boolean };
  const accs: Found[] = [], held = new Set<number>();      // held: words that are the shop, whatever accounts are called
  const free = (i: number) => i >= 0 && i < ws.length && !used.has(i) && !FILLER.has(ws[i].toLowerCase()), open = (i: number) => free(i) && !held.has(i);
  const before = (i: number) => (ws[i - 1] || '').toLowerCase(), span = (i: number, n: number) => Array.from({ length: n }, (_, k) => i + k);
  const said = (i: number, n: number) => ws.slice(i, i + n).join(' ').toLowerCase();
  const word = (i: number) => free(i) && !/^pay$/i.test(ws[i]), left = () => ws.some((_, i) => word(i));
  const shop = (t: string) => isShop(L.expense, t) || (out.type === 'deposit' && isShop(L.revenue, t));
  const take = (a: Account, i: number, n: number, more: Partial<Found> = {}) => {
    accs.push({ a, i, n, from: before(i) === 'from', to: before(i) === 'to', ...more }); span(i, n).forEach(j => used.add(j));
  };
  const drop = (x: Found) => { accs.splice(accs.indexOf(x), 1); span(x.i, x.n).forEach(j => used.delete(j)); };
  // Whether one word goes with the words beside it ("blue bottle"). Not when those are a shop by themselves ("blue starbucks")
  const glued = (i: number) => {
    let a = i, b = i; while (word(a - 1)) a--; while (word(b + 1)) b++;
    return a !== b && !(a < i && shop(said(a, i - a))) && !(b > i && shop(said(i + 1, b - i)));
  };
  // What was put right on a chip comes first
  const fixed: TxForm['nlFix'] = f.nlFix;
  for (const [key, { n, acc }] of Object.entries(fixed?.words || {})) {
    const i = ws.findIndex((_, i) => said(i, n) === key && span(i, n).every(open)), a = ownAccounts().find(a => a.id === acc);
    if (i < 0) continue;
    if (a) take(a, i, n, { set: true }); else span(i, n).forEach(j => held.add(j));
  }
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
    const { a, n } = m, whole = a.name.toLowerCase() === w.toLowerCase(), by = /^(on|with|using|via)$/.test(before(i));
    // named twice, "megamart 10 on megamart visa": the fuller name is the card and the other one the shop
    const twice = accs.find(x => x.a.id === a.id); if (twice && (twice.set || (n <= twice.n && !by))) return;
    // one word of a loan's name is too little ("car wash", "with Sam"): it takes "from"/"to" or more of the name
    if (isLiab(a) && n === 1 && !whole && !/^(from|to)$/.test(before(i)) && !nameWords(a.name).includes(before(i))) return;
    if (n === 1 && !whole && !by && WEAK.has(nameWords(w)[0]) && glued(i)) return;
    if (twice) drop(twice);
    take(a, i, n, { shop: !whole && !by && !said(i, n).split(' ').some(x => ISSUERS.has(x)) && shop(said(i, n)) });
  });
  accs.sort((x, y) => x.i - y.i);
  // A purchase has one shop and one account. Words that can be both are the shop when nothing else is, and with several
  // accounts the ones that could be the shop go to it. Not when the text says that money moves between accounts
  if (kind() !== 'transfer' && !(accs.some(x => x.from) && accs.some(x => x.to))) {
    const last = (ok: (x: Found) => boolean | undefined) => accs.filter(x => !x.set && ok(x)).pop();
    const only = left() ? undefined : last(x => x.shop); if (only) drop(only);
    for (let x; accs.length > 1 && left() && (x = last(x => x.shop || (x.n === 1 && !GENERIC.has(ws[x.i].toLowerCase()) && glued(x.i))));) drop(x);
  }
  // "pay zephyr 200" with no shop: money to that card or loan
  const paid = !out.type && !left() ? accs.find(x => /^(pay|paid)$/.test(before(x.i)) && (isCard(x.a) || isLiab(x.a))) : undefined;
  if (paid) { out.type = 'transfer'; paid.to = true; used.add(paid.i - 1); }
  // "for groceries" → category if it names one
  ws.forEach((w, i) => { if (!used.has(i) && /^for$/i.test(ws[i - 1] || '') && !out.category) { const c = L.categories.find(c => c.name.toLowerCase().startsWith(w.toLowerCase())); if (c && w.length >= 3) { out.category = c.name; used.add(i); } } });
  if (accs.length >= 2 && !out.type) out.type = 'transfer';
  let who = ws.flatMap((_, i) => free(i) ? [i] : []);
  const unpaid = who.filter(word); if (unpaid.length && shop(unpaid.map(i => ws[i]).join(' '))) who = unpaid;      // "pay megamart 20"
  const typed = titled(who.map(i => ws[i].replace(/^["']|["']$/g, '')).join(' ').replace(/[,.]$/, '')), key = typed.toLowerCase();
  const type = kind(), pool = type === 'deposit' ? L.revenue : L.expense;
  const payee = fixed?.names[key] || nlPayee(pool, typed)?.name || typed;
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
  choices = [];
  // An account that was typed can be another one, or the shop
  const accChip = (l: string, id: string) => {
    const x = accs.find(x => x.a.id === id), name = L.byId[id]?.name || '?'; if (!x) return chipHtml(l, name);
    const k = said(x.i, x.n), group = (ok: (a: Account) => boolean): Choice[] => ownAccounts().filter(ok).map(a => ({ label: a.name, on: a.id === id, run: fix => { fix.words[k] = { n: x.n, acc: a.id }; } }));
    return chipHtml(l, name, [['Store or person', [{ label: titled(k), run: fix => { fix.words[k] = { n: x.n, acc: '' }; } }]],
      ['Bank accounts', group(a => isAsset(a) && !isCard(a))], ['Credit cards', group(isCard)], ['Loans & debts', group(isLiab)]]);
  };
  // A payee can be the name as typed, another one with those words, or an account that has one of them in its name
  const payeeChip = () => {
    const q = plain(typed), names = [...new Set([payee, typed, ...namesOf(pool).filter(x => (' ' + x.n + ' ').includes(' ' + q + ' ')).slice(0, 5).map(x => x.a.name)])], seen = new Set<string>();
    const cards = who.flatMap(i => nameWords(ws[i])[0].length < 3 ? [] : nlAccounts(ws[i]).filter(a => !accs.some(x => x.a.id === a.id) && !seen.has(a.id) && seen.add(a.id)).map((a): Choice => {
      let n = 1; while (who.includes(i + n) && nlAccounts(ws[i + n], [a]).length) n++;
      return { label: a.name, run: fix => { fix.words[said(i, n)] = { n, acc: a.id }; } };
    }));
    return chipHtml(type === 'deposit' ? 'From' : 'Payee', payee, [['Store or person', names.map(l => ({ label: l, on: l === payee, run: fix => { fix.names[key] = l; } }))], ['Account', cards]]);
  };
  f.nl = text;
  f.nlChips = text.trim() ? htmlList([
    type !== base.type ? chipHtml('Type', ({ deposit: 'Income', transfer: 'Transfer', withdrawal: 'Expense' } as Record<string, string>)[type]) : '',
    out.amount ? chipHtml('Amount', money(num(out.amount))) : '',
    out.date ? chipHtml('Date', dayLabel(out.date)) : '',
    type === 'transfer' ? (accs.length ? html`${accChip('From', f.src)}${f.dst ? accChip('To', f.dst) : ''}` : '') : accs[0] ? accChip('Account', accs[0].a.id) : '',
    payee && type !== 'transfer' ? payeeChip() : '',
    sp.category && (out.category || out.catHint) ? chipHtml('Category', sp.category) : '',
    out.tags?.length ? chipHtml(out.tags.length === 1 ? 'Tag' : 'Tags', out.tags.join(', ')) : '',
  ]) : '';
  const caret = el<HTMLInputElement>('nlq') ? el<HTMLInputElement>('nlq').selectionStart : text.length;
  renderTxForm();
  const q = el<HTMLInputElement>('nlq'); if (q && !fixing && document.activeElement !== q) { q.focus(); try { q.setSelectionRange(caret, caret); } catch (e) { /* ignore */ } }
  if (payee && type !== 'transfer') payeeFill(0, payee);   // explicit #category/@tag values are kept; missing fields can still use payee history
  if (submit) {      // only what was typed counts here; saving then waits for the payee's own category (saveTx)
    if (num(sp.amount) > 0 && sp.description.trim()) el<HTMLFormElement>('txForm').requestSubmit();
    else { const miss = el('drawerBody').querySelector<HTMLElement>(num(sp.amount) > 0 ? '[data-k=description]' : '[data-k=amount]'); if (miss) miss.focus(); toast(num(sp.amount) > 0 ? 'Add a description' : 'Add an amount'); }
  }
}

// The methods markup handlers call (see events.ts), added to App and to its type
const methods = {
  nlParse,
  nlFix,
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
