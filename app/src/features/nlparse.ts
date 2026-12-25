import { html, htmlList } from '../core/html';
import { App, S, el, money, num, parseAmount } from '../core/base';
import { toast } from '../core/dom';
import { dayLabel } from '../core/feed';
import { type Account, isAsset, isLiab } from '../core/lists';
import { nlDate } from './nldate';
import { payeeFill } from './polish';
import { smsToQuick } from './smsparse';
import { REFUND_TAG, isRefundTag } from './refunds';
import { collectTx, renderTxForm } from './txform';

/* ---------- Natural-language quick add ---------- */
const FILLER = new Set(['on', 'with', 'via', 'using', 'at', 'for', 'to', 'from', 'paid', 'spent', 'bought', 'got', 'and', 'the', 'a', 'my', 'in']);
const GENERIC = new Set(['card', 'checking', 'savings', 'saving', 'account', 'bank', 'credit', 'debit', 'loan', 'gold', 'the']);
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
// The payee already in Firefly that the words mean. Only whole words count, so "rent" is not "Elm Grove Rentals" and
// "coffee" is not whichever shop has Coffee somewhere in its name
function nlPayee(pool: Account[], text: string) {
  const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(), q = norm(text), tight = q.replace(/ /g, '');
  if (!q) return undefined;
  const names = pool.map(a => ({ a, n: norm(a.name) })).sort((x, y) => x.n.length - y.n.length);
  const exact = names.find(x => x.n === q) || names.find(x => x.n.replace(/ /g, '') === tight);
  const words = exact || names.find(x => x.n.startsWith(q + ' ')) || (q.includes(' ') ? names.find(x => (' ' + x.n + ' ').includes(' ' + q + ' ')) : undefined);
  if (words) return words.a;
  const starts = q.length >= 5 ? names.filter(x => x.n.startsWith(q)) : [];      // half typed: only when one payee fits
  return starts.length === 1 ? starts[0].a : undefined;
}
export function nlParse(text: string, submit?: boolean) {
  const f = S.form; if (!f || f.id) return;
  collectTx();
  if (!f.nlBase) { const s0 = f.splits[0]; f.nlBase = { type: f.type, date: f.date, main: f.main, src: f.src, dst: f.dst, defMain: f.defMain, catPre: f.catPre, split: { amount: s0.amount, description: s0.description, counter: s0.counter, category: s0.category, tags: s0.tags } }; }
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
  const accs: { a: Account, i: number, from: boolean, to: boolean }[] = [];
  const free = (i: number) => !used.has(i) && !FILLER.has(ws[i].toLowerCase());
  ws.forEach((w, i) => {
    if (!free(i)) return;
    const m = nlAccount(ws, i, free); if (!m || accs.some(x => x.a.id === m.a.id)) return;
    const { a, n } = m;
    // one word of a loan's name is too little ("car wash", "with Sam"): it takes "from"/"to" or more of the name
    const parts = nameWords(a.name);
    if (isLiab(a) && n === 1 && a.name.toLowerCase() !== w.toLowerCase() && !/^(from|to)$/i.test(ws[i - 1] || '') && !parts.includes((ws[i - 1] || '').toLowerCase())) return;
    accs.push({ a, i, from: /^from$/i.test(ws[i - 1] || ''), to: /^to$/i.test(ws[i - 1] || '') });
    for (let j = 0; j < n; j++) used.add(i + j);
  });
  // "for groceries" → category if it names one
  ws.forEach((w, i) => { if (!used.has(i) && /^for$/i.test(ws[i - 1] || '') && !out.category) { const c = L.categories.find(c => c.name.toLowerCase().startsWith(w.toLowerCase())); if (c && w.length >= 3) { out.category = c.name; used.add(i); } } });
  if (accs.length >= 2 && !out.type) out.type = 'transfer';
  const payeeWords = ws.filter((w, i) => !used.has(i) && !FILLER.has(w.toLowerCase()));
  let payee = payeeWords.map(w => w.replace(/^["']|["']$/g, '')).join(' ').replace(/[,.]$/, '');
  const type = out.type || base.type;
  if (payee) {
    const pool = type === 'deposit' ? L.revenue : L.expense;
    const hit = nlPayee(pool, payee);
    payee = hit ? hit.name : payee.replace(/(^|[\s-])\p{Ll}/gu, c => c.toUpperCase());
  }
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
    if (f.src === f.dst) f.src = '';
    if (!payee && to) sp.description = 'Transfer to ' + to.a.name;
  } else if (accs[0]) f.main = accs[0].a.id;
  const chip = (l: string, v: string) => html`<span class="nlchip"><em>${l}</em>${v}</span>`;
  f.nl = text;
  f.nlChips = text.trim() ? htmlList([
    type !== base.type ? chip('Type', ({ deposit: 'Income', transfer: 'Transfer', withdrawal: 'Expense' } as Record<string, string>)[type]) : '',
    out.amount ? chip('Amount', money(num(out.amount))) : '',
    out.date ? chip('Date', dayLabel(out.date)) : '',
    type === 'transfer' ? (accs.length ? html`${chip('From', (L.byId[f.src] || {}).name || '?')}${f.dst ? chip('To', (L.byId[f.dst] || {}).name || '?') : ''}` : '') : accs[0] ? chip('Account', accs[0].a.name) : '',
    payee && type !== 'transfer' ? chip(type === 'deposit' ? 'From' : 'Payee', payee) : '',
    sp.category && (out.category || out.catHint) ? chip('Category', sp.category) : '',
    out.tags?.length ? chip(out.tags.length === 1 ? 'Tag' : 'Tags', out.tags.join(', ')) : '',
  ]) : '';
  const caret = el<HTMLInputElement>('nlq') ? el<HTMLInputElement>('nlq').selectionStart : text.length;
  renderTxForm();
  const q = el<HTMLInputElement>('nlq'); if (q && document.activeElement !== q) { q.focus(); try { q.setSelectionRange(caret, caret); } catch (e) { /* ignore */ } }
  if (payee && type !== 'transfer') payeeFill(0, payee);   // explicit #category/@tag values are kept; missing fields can still use payee history
  if (submit) {      // only what was typed counts here; saving then waits for the payee's own category (saveTx)
    if (num(sp.amount) > 0 && sp.description.trim()) el<HTMLFormElement>('txForm').requestSubmit();
    else { const miss = el('drawerBody').querySelector<HTMLElement>(num(sp.amount) > 0 ? '[data-k=description]' : '[data-k=amount]'); if (miss) miss.focus(); toast(num(sp.amount) > 0 ? 'Add a description' : 'Add an amount'); }
  }
}

// The methods markup handlers call (see events.ts), added to App and to its type
const methods = {
  nlParse,
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
