import { type Html, html, htmlList } from '../core/html';
import { AuthError, api, getAll, type ApiError } from '../core/api';
import { showLogin } from '../core/auth';
import { App, S, arr, el, fmtDate, fmtDay, isoDate, money, moneyIn, approx, num, sameName, nowTime, stampNow, todayIso, type AppApi, type Field } from '../core/base';
import { LS, fmtSize, lookedAt } from '../core/helpers';
import { BUZZ_SAVE, buzz } from '../core/haptics';
import { closeDrawer, confirmBox, drawerDirty, emptyState, formError, icon, openDrawer, opt, toast } from '../core/dom';
import { type Group, amtInner, avatarHtml, normGroup, payeeOf, signed, signedNative, DATE_KEYS, type DateKey } from '../core/feed';
import { hoursText, lensOn } from '../core/worklens';
import { type Account, invalidate, isAsset, isCard, isLiab, lists } from '../core/lists';
import { REFUND_TAG, isRefundTag, refundLinkType } from './refunds';
import { arrive, fly, restRect, still } from '../core/motion';
import { route } from '../core/router';
import { countAdded } from './quirks';
import { score } from './namesearch';
import { decimalsOf } from '../core/fx';
import { fromUnits, leftOver, shareTax, toUnits } from './splitmath';
import { MAX_FILE, sendFile } from './attachments';
import type { At, FFGroup, FFPiggy, FFSplit, One } from '../core/firefly';

/* ================= Transaction form ================= */
// The transaction form's state (S.form while it's open). Fields hold what the inputs hold, as text.
export type SplitForm = { jid: string, description: string, amount: string, counter: string, category: string, budget: string, bill: string,
  tags: string, notes: string, location: string, fa: string, fc: string, orig: Partial<Record<string, string>>,
  auto?: boolean, taxed?: string, piggy?: string } & Partial<Record<DateKey, string>>;      // piggy: a new transfer also counts in this piggy bank; auto: gets whatever is left of the total; taxed: how much of it sales tax was paid on ('' = all of it)
export type TxForm = { id: string, type: string, date: string, fullDate?: string, time?: string,
  autoTime?: string,                                      // the time filled in for a new one: left as it is, it is saved as the moment of adding
  title: string, main: string, src: string, dst: string, rules: boolean, splits: SplitForm[], total?: string,
  nlBase?: Pick<TxForm, 'type' | 'date' | 'main' | 'src' | 'dst' | 'defMain' | 'catPre'> & { split: Pick<TxForm['splits'][number], 'amount' | 'description' | 'counter' | 'category' | 'tags'> }, nl?: string, nlChips?: Html | '',   // quick add: what was typed and the chips it was read as
  nlFix?: { words: Record<string, { n: number, acc: string }>, names: Record<string, string> },   // what was put right on them: words that are an account ('' = the shop), and payees by what was typed
  refundOf?: { jid: string, label: string },              // a refund made from this purchase: linked to it when saved
  draft?: string,
  defMain?: string,                                       // the account the form opened with: a payee's usual account replaces it only while it is untouched
  catPre?: string,                                        // a category filled in from the last transaction: a payee's own category replaces it
  files?: number,                                         // how many files wait to be attached (the files themselves are in FILES), so closing asks first
  maybeSaved?: boolean };                              // a save got no answer: check for a copy in Firefly before saving again                                    // the draft this form was opened from (see drafts below)
export function blankSplit(): SplitForm { return { jid: '', description: '', amount: '', counter: '', category: '', budget: '', bill: '', tags: '', notes: '', location: '', fa: '', fc: '', orig: {} }; }
/* ---------- Last used: a new transaction starts from the account and category you used last (this device) ---------- */
export type LastTx = { acc?: Record<string, string>, src?: string, dst?: string, cat?: Record<string, string> };
export function lastUsed(): LastTx { const v = LS.get('lastTx', {}) as LastTx; return v && typeof v === 'object' ? v : {}; }
export function rememberTx(f: TxForm) {
  const l = lastUsed(), cat = f.splits[0] ? f.splits[0].category.trim() : '';
  if (f.type === 'transfer') { l.src = f.src; l.dst = f.dst; }
  else { l.acc = { ...l.acc, [f.type]: f.main }; if (cat) l.cat = { ...l.cat, [f.type]: cat }; }
  LS.set('lastTx', l);
  rememberRecent(f);
}
/* ---------- Again: the last few expenses, one tap to start a new one from them (this device) ---------- */
export type Recent = { d: string, a: string, p: string, c: string, b: string };
export const recents = (): Recent[] => { const v = LS.get('recentTx', []); return Array.isArray(v) ? (v as Recent[]).filter(r => r && r.d) : []; };
export function pushRecent(list: Recent[], r: Recent): Recent[] {
  return [r, ...list.filter(x => x.d.toLowerCase() !== r.d.toLowerCase())].slice(0, 5);
}
function rememberRecent(f: TxForm) {
  const s = f.splits[0]; if (f.type !== 'withdrawal' || f.splits.length !== 1 || !s || !s.description.trim()) return;
  LS.set('recentTx', pushRecent(recents(), { d: s.description.trim(), a: s.amount, p: s.counter, c: s.category, b: s.budget }));
}
function useRecent(i: number) {
  const r = recents()[i], f = S.form; if (!r || !f || f.id) return;
  collectTx();
  const s = f.splits[0]; f.type = 'withdrawal';
  s.description = r.d; s.amount = r.a; s.counter = r.p; s.category = r.c; s.budget = r.b; f.catPre = undefined;
  renderTxForm();
  if (r.p) void App.payeeFill(0, r.p);
  el('drawerBody').querySelector<HTMLInputElement>('[data-k=amount]')?.select();
}
/* ---------- Description: earlier ones that match what's typed, from Firefly III (so ones entered elsewhere count too) ---------- */
let descFound: string[] = [], descAsk = 0, descWait = 0;
const descClear = () => { descAsk++; clearTimeout(descWait); document.querySelectorAll('#txForm .dsugg').forEach(b => { b.innerHTML = ''; }); };
function descType(input: HTMLInputElement, i: number) {
  descClear();
  const q = input.value.trim(), ask = descAsk, box = input.closest('.split')?.querySelector('.dsugg');
  if (!box || q.length < 2) return;
  descWait = window.setTimeout(async () => {
    const res = await api<{ description: string }[]>('/autocomplete/transactions', { params: { query: q, limit: 30 } }).catch((): { description: string }[] => []);
    if (ask !== descAsk || !input.isConnected) return;      // typed on, or moved to another field, while it was on its way
    // Firefly III answers one row per transaction, so the same words come back many times
    const seen = new Map(res.map(r => [r.description.toLowerCase(), r.description]));
    const low = q.toLowerCase();      // the ones that start with it, or have a word that does, come first
    descFound = [...seen.values()].filter(d => d !== input.value).sort((a, b) => score(b, low) - score(a, low)).slice(0, 6);
    box.innerHTML = String(htmlList(descFound.map((d, k) => html`<button type="button" class="chip" data-onclick="App.descPick(${i},${k})" data-onkeydown="App.descKey(event)">${d}</button>`)));
  }, 200);
}
function descPick(i: number, k: number) {
  const input = document.querySelector<HTMLInputElement>('#txForm .split[data-i="' + i + '"] [data-k=description]');
  if (!input || !descFound[k]) return;
  input.value = descFound[k]; input.focus(); descClear();
}
// Arrow keys go from the box into the suggestions and back
function descKey(e: KeyboardEvent) {
  const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
  const at = e.target as HTMLElement, split = at.closest('.split');
  if (!step || !split || (at.tagName === 'INPUT' && e.key !== 'ArrowDown')) return;
  const list = [split.querySelector<HTMLElement>('[data-k=description]')!, ...split.querySelectorAll<HTMLElement>('.dsugg button')];
  const to = list[list.indexOf(at) + step];
  if (to) { e.preventDefault(); e.stopPropagation(); to.focus(); }
}
// Moving to another field puts them away. (A tap on one leaves the focus where it was, on an iPhone too.)
document.addEventListener('focusin', e => {
  const t = e.target as Element;
  if (!t.matches('#txForm [data-k=description], #txForm .dsugg button')) descClear();
});
const NL_HINTS = ['Describe it — e.g. starbucks 5.40 amex yesterday #Food @Work', 'Try: coffee 4.50 #Dining', 'Try: uber 18 yesterday @Work', 'Try: salary 3000 income'];
const nlHint = () => NL_HINTS[new Date().getDate() % NL_HINTS.length];
const recentChips = (f: TxForm) => {
  const l = f.id || f.refundOf || f.draft || f.splits.length > 1 || f.splits[0].description ? [] : recents();
  return l.length ? html`<div class="recents" aria-label="Again">${htmlList(l.map((r, i) => html`<button type="button" class="chip" data-onclick="App.useRecent(${i})">${r.d}${r.a ? html` <span>${money(num(r.a))}</span>` : ''}</button>`))}</div>` : '';
};
// Fills the account and category from the last transaction, unless the caller already chose them
export function prefillLast(f: TxForm, last: LastTx, ownIds: Set<string>, preset: { account?: string, category?: string, description?: string }) {
  const t = f.type;
  if (t === 'transfer') return;
  if (!preset.account && last.acc && last.acc[t] && ownIds.has(last.acc[t])) f.main = f.src = last.acc[t];
  if (!preset.category && !preset.description && last.cat && last.cat[t]) f.splits[0].category = f.catPre = last.cat[t];
}
export function newTx(preset: { type?: string, date?: string, account?: string, description?: string, amount?: string, counter?: string, category?: string, budget?: string, bill?: string, dest?: string,
  // A payment into an account in another currency: what it gets in its own currency (fa in fc), with amount the main-currency figure
  fa?: string, fc?: string } = {}) {
  const L = S.lists!; S.drawerHero = null;
  // A new Firefly has no account to pay from yet: the form couldn't be saved, so it starts with making one
  if (!L.own.length) {
    S.form = null;
    return openDrawer('New transaction',
      emptyState('list', 'Add an account first', 'A transaction needs the account it was paid from, or paid into.',
        html`<button type="button" class="btn primary" data-onclick="App.accountForm(null,'asset')">Add an account</button>`));
  }
  const firstAsset = (L.own.find(a => isAsset(a) && !isCard(a)) || L.own[0] || {}).id || '';
  S.form = { id: '', type: preset.type || 'withdrawal', date: preset.date || todayIso(), ...timeNow(), title: '', main: preset.account || firstAsset, src: preset.account || firstAsset, dst: '', rules: true, splits: [blankSplit()] };
  prefillLast(S.form, lastUsed(), new Set(L.own.map(a => a.id)), preset);
  S.form.defMain = preset.account ? '' : S.form.main;
  if (preset.description) S.form.splits[0].description = preset.description;
  if (preset.amount) S.form.splits[0].amount = preset.amount;
  for (const k of ['counter', 'category', 'budget', 'bill'] as const) if (preset[k]) S.form.splits[0][k] = preset[k]!;
  if (preset.dest) S.form.dst = preset.dest;
  if (preset.fa && preset.fc) {
    // Firefly keeps a transfer in the paying account's currency. Paid from an account in the same currency, the
    // amount is simply that figure; from any other, the amount is the paying side and this is the foreign amount.
    const src = L.byId[S.form.src];
    if (src && src.currency === preset.fc) S.form.splits[0].amount = preset.fa;
    else { S.form.splits[0].fa = preset.fa; S.form.splits[0].fc = preset.fc; }
  }
  renderTxForm();
}
const EDITABLE = ['withdrawal', 'deposit', 'transfer'];
// Payee lookups still on their way (features/polish.ts). A save waits for them, so it has the payee's own category, but not
// for long: a slow answer leaves the category empty.
export const filling = new Set<Promise<void>>();
const filled = () => filling.size ? Promise.race([Promise.allSettled(filling), new Promise(r => setTimeout(r, 4000))]) : null;
let saving = false;      // guards against a double-tap or double-click firing two saves of the same form
// The time of day, as Firefly has it (midnight is what a transaction entered as a day only gets)
const timeOf = (date: string) => { const t = date.slice(11, 16); return t === '00:00' ? '' : t; };
// A new transaction's time field starts at this device's time
const timeNow = () => { const t = nowTime(); return { time: t, autoTime: t }; };
// The edit form for a saved transaction
function formOf(g: Group): TxForm {
  const f = g.splits[0];
  return {
    id: g.id, type: g.type, date: String(g.date).slice(0, 10), fullDate: String(g.date), time: timeOf(String(g.date)), title: g.title, rules: false,
    main: g.type === 'deposit' ? f.destination_id : f.source_id, src: f.source_id, dst: f.destination_id,
    splits: g.splits.map(s => {
      const x: SplitForm = { jid: s.jid, description: s.description, amount: String(s.native), counter: g.type === 'deposit' ? s.source_name : s.destination_name,
        category: s.category, budget: s.budget_id, bill: s.bill_id, tags: s.tags.join(', '), notes: s.notes, location: s.lat != null && s.lng != null ? s.lat + ', ' + s.lng : '', fa: s.fa, fc: s.fc, orig: {} };
      for (const [k] of DATE_KEYS) if (s.dates?.[k]) x[k] = s.dates[k];
      const { orig, auto, taxed, ...fields } = x; x.orig = fields as SplitForm['orig'];
      return x;
    }),
  };
}
// A foreign-currency transaction's amount at the top of the drawer: its own currency, then the main-currency figure
function heroNative(g: Group, accountId: string | undefined, v: number) {
  const xfer = !accountId && g.type === 'transfer', nv = xfer ? g.nativeTotal || 0 : signedNative(g, accountId);
  return (!xfer && nv > 0 ? '+' : '') + moneyIn(nv, g.cur!) + (g.unconv ? ' · not converted' : ' · ' + approx(Math.abs(xfer ? g.total : v)));
}
export async function editTx(id: string) {
  const meta = S.txMeta && S.txMeta[id], row = document.querySelector<HTMLElement>('#view tr[data-gid="' + id + '"]');
  if (meta) {
    const g = meta.g, v = signed(g, meta.accountId);
    S.drawerHero = { id, av: avatarHtml(g, 'lg'), name: payeeOf(g).name, date: g.date, kicker: 'Transaction',
      amount: g.cur ? heroNative(g, meta.accountId, v) : !meta.accountId && g.type === 'transfer' ? money(g.total) : (v > 0 ? '+' : '') + money(v) + (v < 0 && lensOn() && hoursText(v) ? ' · ' + hoursText(v) + ' of work' : '') };
  } else S.drawerHero = null;
  // The list already has the whole transaction, so the form opens filled in straight away; the copy fetched
  // from Firefly III replaces it only if it differs and you haven't started editing.
  const known = meta && S.lists && !S.lists.partial && EDITABLE.includes(meta.g.type) ? meta.g : null;
  const loading = html`<div style="padding:8px 0">${htmlList(['60%', '100%', '100%', '80%'].map(w => html`<div class="sk" style="width:${w};height:38px;margin-bottom:16px"></div>`))}</div>`;
  const rowAv = row?.querySelector<HTMLElement>('.av'), from = rowAv?.getBoundingClientRect(), d = el('drawer');
  let shown = null as TxForm | null, shownJson = '', typed = '';
  if (known) { shown = S.form = formOf(known); shownJson = JSON.stringify(shown); renderTxForm(); collectTx(); typed = JSON.stringify(S.form); }
  else openDrawer('Loading…', loading);
  // The row's picture goes up into the sheet's header while the sheet comes in
  const av = d.querySelector<HTMLElement>('.dhero .av');
  if (av && rowAv && from?.width) fly(av, from, restRect(av, d), d, [av, rowAv]);
  try {
    const [res] = await Promise.all([api<One<FFGroup>>('/transactions/' + id), lists()]);
    const g = normGroup(res.data);
    if (shown) {
      if (S.form !== shown || !el('drawer').classList.contains('open')) return;      // closed, or moved on to another form
      const fresh = formOf(g);
      if (JSON.stringify(fresh) === shownJson || !EDITABLE.includes(g.type)) return;
      collectTx();
      if (JSON.stringify(S.form) !== typed || el('txForm')!.contains(document.activeElement)) return;   // you're already editing
    }
    if (!EDITABLE.includes(g.type)) {
      openDrawer('Transaction', html`<p>This is a <strong>${g.type}</strong> transaction (${money(g.total)} on ${fmtDate(g.date)}). Edit it in Firefly III.</p>`,
        html`<button class="btn danger" data-onclick="App.deleteTx()">Delete</button><span class="grow"></span><button class="btn" data-onclick="App.closeDrawer()">Close</button>`);
      return;
    }
    S.form = formOf(g);
    renderTxForm();
  } catch (e) {
    if (e instanceof AuthError) return showLogin(e.message);
    openDrawer('Transaction', html`<div class="form-err">${(e as Error).message}</div>`);
  }
}
export function accountOptions(sel: string, allowEmpty?: boolean) {
  const L = S.lists!;
  const group = (label: string, list: Account[]) => list.length ? html`<optgroup label="${label}">${htmlList(list.map(a => opt(a.id, a.name, sel)))}</optgroup>` : '';
  return html`${allowEmpty ? opt('', 'Choose…', sel) : ''}${group('Bank accounts', L.own.filter(a => isAsset(a) && !isCard(a)))}${group('Credit cards', L.own.filter(isCard))}${group('Loans & debts', L.own.filter(isLiab))}`;
}
let another = false;         // Add another after this: ticked until the form is closed
let txMoreOpen = false;      // the More details fold, kept while the form redraws (not part of the form, so it isn't an unsaved change)
export function renderTxForm() {
  const f: TxForm = S.form, L = S.lists!, multi = f.splits.length > 1;
  if (!(el('drawer').classList.contains('open') && el('txForm'))) txMoreOpen = taxOpen = another = false;
  const typeBtn = (t: string, label: string) => html`<button type="button" class="${f.type === t ? 'on' : ''}" data-onclick="App.txType('${t}')">${label}</button>`;
  const counterList = f.type === 'withdrawal' ? [...L.expense, ...L.own.filter(isLiab)] : [...L.revenue, ...L.own.filter(isLiab)];
  let accountsHtml;
  if (f.type === 'transfer') {
    accountsHtml = html`<div class="grid2"><label>From<select id="f-src" required data-onchange="App.txPiggy()">${accountOptions(f.src, true)}</select></label><label>To<select id="f-dst" required data-onchange="App.txPiggy()">${accountOptions(f.dst, true)}</select></label></div>`;
  } else {
    accountsHtml = html`<label>${f.type === 'withdrawal' ? 'Paid from' : 'Deposited into'}<select id="f-main" required>${accountOptions(f.main, true)}</select></label>`;
  }
  const dateAcct = html`<div class="grid2"><label>Date<input type="date" id="f-date" value="${f.date}" required></label><label>Time (optional)<input type="time" id="f-time" value="${
    f.time || ''}"></label></div>${accountsHtml}`;
  const splitHtml = htmlList(f.splits.map((s, i) =>
    html`<div class="split" data-i="${i}">${
      multi ? html`<div class="split-head"><span>Split ${i + 1}</span><button type="button" class="link" data-onclick="App.removeSplit(${
        i})">Remove</button></div>` : ''
      }<label>Description<input type="text" data-k="description" value="${
      s.description}" required${f.id ? '' : html` autocomplete="off" data-oninput="App.descType(this,${i})" data-onkeydown="App.descKey(event)"`}></label>${
      f.id ? '' : html`<div class="recents dsugg" role="group" aria-label="Description"></div>`}<div class="grid2"><label>Amount<input type="number" data-k="amount" value="${
      s.amount}" step="0.01" min="0.01" inputmode="decimal" required data-oninput="App.splitCalc(${i})"></label>${
      f.type !== 'transfer' ? html`<label>${
          f.type === 'withdrawal' ? 'Paid to' : 'Received from'}<input type="text" data-k="counter" list="dl-counter" value="${
          s.counter}" placeholder="Store or person" autocomplete="off" data-onchange="App.payeeFill(${i}, this.value)"></label>`
        : html`<span></span>`
      }</div>${
      i === 0 && !multi ? dateAcct : ''}${f.type === 'transfer' && !f.id ? html`<div data-piggy="${i}">${piggyPick(f, i)}</div>` : ''}<div class="grid2"><label>Category<input type="text" data-k="category" list="dl-cat" value="${
      s.category}" placeholder="None"></label>${
      f.type === 'withdrawal' ? html`<label>Budget<select data-k="budget">${
          opt('', 'None', s.budget)}${htmlList(L.budgets.filter(b => b.active || b.id === s.budget).map(b => opt(b.id, b.name, s.budget)))}</select></label>`
        : html`<span></span>`
      }</div><details class="tx-more"${
      txMoreOpen || s.bill || s.tags || s.notes || s.location || s.fa ? ' open' : ''
      }><summary data-onclick="App.txMore(this)">More details</summary><div class="grid2">${
      f.type === 'withdrawal' ? html`<label>Bill<select data-k="bill">${
          opt('', 'None', s.bill)}${htmlList(L.bills.map(b => opt(b.id, b.name, s.bill)))}</select></label>`
        : html`<span></span>`
      }<label>Tags<input type="text" data-k="tags" list="dl-tags" value="${
      s.tags}" placeholder="Comma separated"></label></div><label>Location<input type="text" data-k="location" value="${
      s.location}" placeholder="Coordinates or Apple Maps link"></label>${
      L.foreign.length ? html`<div class="grid2 ends"><label>Foreign amount (optional)<input type="number" data-k="fa" step="0.01" min="0" value="${
        s.fa}"></label><label>Foreign currency<select data-k="fc">${opt('', 'None', s.fc)}${
        htmlList(L.foreign.map(c => opt(c.code, c.code + ' · ' + c.name, s.fc)))}</select></label></div>` : ''
      }<label>Notes<textarea data-k="notes" rows="2">${
      s.notes}</textarea></label><details class="tx-dates"${DATE_KEYS.some(([k]) => s[k]) ? ' open' : ''}><summary>Other dates</summary><div class="grid2">${
      htmlList(DATE_KEYS.map(([k, label]) => html`<label>${label}<input type="date" data-k="${k}" value="${s[k] || ''}"></label>`))
      }</div></details></details></div>`));
  const body =
    html`<form id="txForm" data-haptic="saved" data-onsubmit="event.preventDefault();App.saveTx(this)">${
      f.refundOf ? html`<p class="sub-s refund-of">Refund of ${
        f.refundOf.label}. It goes back into the account you paid from, and Reports and Budgets take it off that spending.</p>` : ''
      }${
      f.id ? '' : html`<div class="nlq">${icon('spark')}<input type="text" id="nlq" value="${f.nl || ''}" placeholder="${
        nlHint()
        }" autocomplete="off" enterkeyhint="done" data-oninput="App.nlParse(this.value)" data-onkeydown="App.nlKey(event,this)"><div id="nlChips" class="nlchips">${
        f.nlChips || ''}</div></div>${recentChips(f)}`
      }<div class="seg even">${
      typeBtn('withdrawal', 'Expense')}${typeBtn('deposit', 'Income')}${typeBtn('transfer', 'Transfer')}</div>${
      multi ? dateAcct : ''}${multi ? html`<label>Title for the whole transaction<input type="text" id="f-title" value="${f.title}" required></label>` : ''}${
      multi ? totalHtml(f) : ''}${splitHtml}${multi ? taxHtml(f) : ''}${
      f.id ? html`<div class="tx-tools"><button type="button" class="btn small" data-onclick="App.addSplit()">+ Split into another part</button>${
          html`<button type="button" class="btn small" data-onclick="App.repeatTx()" title="A recurring transaction filled in from this one">Make this repeat</button>`}</div>`
        : html`<div class="tx-tools"><button type="button" class="btn small" data-onclick="App.addSplit()">+ Split into another part</button><label class="btn small">+ Attach a file<input type="file" class="sr-only" multiple data-onchange="App.txFiles(this)"></label></div><div id="txFiles">${
          filesHtml(f)}</div>`
      }<label class="check"><input type="checkbox" id="f-rules"${
      f.rules ? ' checked' : ''}> Run my Firefly rules on this transaction</label>${
      f.id || f.refundOf ? '' : html`<label class="check"><input type="checkbox" id="f-another"${
        another ? ' checked' : ''} data-onchange="App.txAnother(this.checked)"> Add another after this one</label>`
      }<datalist id="dl-counter">${
      htmlList(counterList.map(a => html`<option value="${a.name}">`))}</datalist><datalist id="dl-cat">${
      htmlList(L.categories.map(c => html`<option value="${c.name}">`))}</datalist><datalist id="dl-tags">${
      htmlList(L.tags.map(t => html`<option value="${t.name}">`))}</datalist><button type="submit" hidden></button></form>${
      f.id ? html`<div id="txExtras"><p class="sub-s">Loading attachments and links…</p></div>` : ''}`;
  // The extra actions: inline on a roomy screen, behind a "more actions" button on a phone, so the footer keeps just Cancel and Save
  const extra = f.id ? html`<button class="btn danger" type="button" data-onclick="App.deleteTx()">Delete</button><button class="btn" type="button" data-onclick="App.duplicateTx()" title="A new transaction with the same details, dated today">Duplicate</button>${
      f.type === 'withdrawal' ? html`<button class="btn" type="button" data-onclick="App.refundTx()" title="Money back for this purchase, into the account it was paid from">Refund</button>` : ''
      }`
    : html`<button class="btn" type="button" data-onclick="App.saveDraft()" title="Keep it on this list to finish later; nothing goes to Firefly yet">${
      f.draft ? 'Update draft' : 'Save as draft'}</button>`;
  const phone = matchMedia('(max-width: 600px)').matches;
  const foot = html`${
    phone ? html`<details class="foot-more"><summary class="btn" aria-label="More actions">${icon('more')}</summary><div class="foot-menu">${
      extra}</div></details>` : extra
    }<span class="grow"></span><button class="btn" type="button" data-onclick="App.closeDrawer()">Cancel</button><button class="btn primary" type="button" id="txSave" data-onclick="App.submit('txForm')">${
    f.id ? 'Save changes' : 'Add transaction'}</button>`;
  const wasOpen = el('drawer').classList.contains('open') && el('txForm');
  const scroll = wasOpen ? el('drawerBody').scrollTop : 0;
  // Typing in "Describe it" redraws the form on every key. Keep that box itself, so the iPhone keyboard stays as it is:
  // a new box, even focused straight away, puts the keyboard back on letters after each number.
  const typing = wasOpen ? el<HTMLInputElement>('nlq') : null;
  if (typing && document.activeElement === typing) {
    const t = document.createElement('template'); t.innerHTML = String(body);
    const form = el('txForm'), box = typing.closest('.nlq')!, fresh = t.content.querySelector('form')!;
    [...form.children].forEach(c => { if (c !== box) c.remove(); });
    let before = true;
    [...fresh.children].forEach(c => {
      if (c.classList.contains('nlq')) { before = false; el('nlChips').innerHTML = c.querySelector('#nlChips')!.innerHTML; return; }
      if (before) box.before(c); else form.append(c);
    });
    const ft = el('drawer').querySelector(':scope > footer'); if (ft) ft.innerHTML = String(foot);
    el('drawerBody').scrollTop = scroll;
    loadPiggies(f);
    return;
  }
  openDrawer(f.id ? 'Edit transaction' : f.draft ? 'Draft' : f.refundOf ? 'Refund' : 'New transaction', body, foot);
  if (!wasOpen) { collectTx(); S.formBase = JSON.stringify(S.form); }     // what it looked like when it opened, to tell later whether anything was typed
  if (wasOpen) el('drawerBody').scrollTop = scroll;
  loadPiggies(f);
  if (f.id && (window.App as Partial<AppApi>).loadTxExtras) App.loadTxExtras(f.id, f.splits.map(s => s.jid).filter(Boolean));
}
// Browser back, or a link to another page, closes a form nobody has typed in; a form with changes stays open so nothing typed is lost
addEventListener('hashchange', () => {
  if (!S.form || !el('txForm') || !el('drawer').classList.contains('open')) return;
  collectTx();
  if (JSON.stringify(S.form) === S.formBase) closeDrawer();
});
export function collectTx() {
  const f: TxForm | null = S.form; if (!f || !el('txForm')) return;
  const v = (id: string) => el<Field>(id) ? el<Field>(id).value : undefined;
  f.date = v('f-date') ?? f.date; f.time = v('f-time') ?? f.time; f.title = v('f-title') ?? f.title; f.rules = el<HTMLInputElement>('f-rules') ? el<HTMLInputElement>('f-rules').checked : f.rules;
  if (el('f-main')) f.main = v('f-main')!;
  if (el('f-src')) f.src = v('f-src')!;
  if (el('f-dst')) f.dst = v('f-dst')!;
  document.querySelectorAll<HTMLElement>('#txForm .split').forEach(card => {
    const s = f.splits[Number(card.dataset.i)];
    card.querySelectorAll<HTMLInputElement>('[data-k]').forEach(inp => { (s as unknown as Record<string, string>)[inp.dataset.k!] = inp.value; });
  });
  if (el('f-total')) f.total = v('f-total')!;
  document.querySelectorAll<HTMLInputElement>('#txForm [data-tax]').forEach(inp => { const s = f.splits[Number(inp.dataset.tax)]; if (s) s.taxed = inp.value === '' ? undefined : inp.value; });
}
/* ---------- Piggy bank on a new transfer: Firefly takes it only when the transaction is made ---------- */
let piggies: FFPiggy[] = [];
// The piggy banks this transfer can count in: linked to one of the two accounts (linked to both, Firefly leaves it alone)
function piggyPick(f: TxForm, i: number) {
  const fits = piggies.flatMap(p => {
    const linked = (p.attributes.accounts || []).map(a => String(a.account_id ?? a.id)), from = linked.includes(f.src), to = linked.includes(f.dst);
    return from === to ? [] : [{ id: String(p.id), label: p.attributes.name + (to ? ' · adds to it' : ' · takes from it') }];
  });
  if (!fits.length) return '';
  return html`<label>Piggy bank<select data-k="piggy">${opt('', 'None', f.splits[i].piggy || '')}${htmlList(fits.map(p => opt(p.id, p.label, f.splits[i].piggy || '')))}</select></label>`;
}
function fillPiggies(f: TxForm) {
  document.querySelectorAll<HTMLElement>('#txForm [data-piggy]').forEach(box => {
    const i = Number(box.dataset.piggy), now = String(piggyPick(f, i));
    if (box.innerHTML !== now) box.innerHTML = now;
    if (piggies.length && !box.querySelector('option[value="' + f.splits[i].piggy + '"]')) f.splits[i].piggy = undefined;
  });
}
function loadPiggies(f: TxForm) {
  if (f.id || f.type !== 'transfer') return;
  getAll('/piggy-banks').then(all => { piggies = all; if (S.form === f) { collectTx(); fillPiggies(f); } }).catch(() => {});      // without them the form still saves
}
function txPiggy() { collectTx(); if (S.form) fillPiggies(S.form); }
/* ---------- Files picked before the transaction exists: kept with the open form, sent once it's saved ---------- */
const FILES = new WeakMap<TxForm, File[]>();
const filesHtml = (f: TxForm) => {
  const l = FILES.get(f) || [];
  return l.length ? html`<div class="list tx-files">${
    htmlList(l.map((x, i) => html`<div class="row"><span class="name">${x.name} <span class="sub-s">${
      fmtSize(x.size)}</span></span><button type="button" class="link" aria-label="Remove ${x.name}" data-onclick="App.txFileOut(${i})">Remove</button></div>`))
    }</div>` : '';
};
function setFiles(l: File[]) { const f: TxForm = S.form; FILES.set(f, l); f.files = l.length || undefined; el('txFiles').innerHTML = String(filesHtml(f)); }
function txFiles(input: HTMLInputElement) {
  if (!S.form) return;
  const picked = [...input.files!], big = picked.filter(x => x.size > MAX_FILE); input.value = '';      // so the same file can be picked again after removing it
  setFiles([...FILES.get(S.form) || [], ...picked.filter(x => x.size <= MAX_FILE)]);
  if (big.length) toast(big[0].name + ' can’t be attached: it’s over 50 MB');
}
function txFileOut(i: number) { setFiles((FILES.get(S.form) || []).filter((_, k) => k !== i)); }
/* ---------- Splitting a receipt: what's left of the charge, and its sales tax ----------
   The first split keeps the charge as the total. A new part gets whatever is left until you type an amount in it yourself.
   Sales tax: enter each part before tax, and what's left over is the tax; it's shared over the taxed amounts. */
const splitCur = (f: TxForm) => S.lists?.byId[f.type === 'transfer' ? f.src : f.main]?.currency || S.currency;
const splitDec = (f: TxForm) => Math.min(2, decimalsOf(splitCur(f)));
const splitLeft = (f: TxForm) => leftOver(f.total || '', f.splits.map(s => s.amount), splitDec(f));
const splitMoney = (f: TxForm, units: number) => moneyIn(units / 10 ** splitDec(f), splitCur(f));
function leftText(f: TxForm): [string, string] {
  const left = splitLeft(f);
  if (!(num(f.total || '') > 0)) return ['The parts add up to ' + splitMoney(f, -left), ''];
  return left > 0 ? [splitMoney(f, left) + ' left to assign', 'left'] : left < 0 ? [splitMoney(f, -left) + ' over the total', 'over'] : ['Adds up', 'even'];
}
function totalHtml(f: TxForm) {
  const [text, k] = leftText(f);
  return html`<div class="split-total"><label>Total charged<input type="number" id="f-total" value="${
    f.total || ''}" step="0.01" min="0" inputmode="decimal" placeholder="Optional" data-oninput="App.splitCalc(-1)"></label><output id="splitLeft" data-k="${
    k}" aria-live="polite">${text}</output></div>`;
}
const taxedUnits = (f: TxForm) => f.splits.map(s => { const all = toUnits(s.amount, splitDec(f)); return (s.taxed ?? '') === '' ? all : Math.min(all, Math.max(0, toUnits(s.taxed, splitDec(f)))); });
function taxText(f: TxForm): string {
  const left = splitLeft(f), sum = taxedUnits(f).reduce((a, b) => a + b, 0);
  if (!(num(f.total || '') > 0)) return 'Enter the total charged first.';
  if (left <= 0) return 'Enter each part before tax. What’s left of the total is the tax.';
  if (sum <= 0) return 'Enter a taxed amount for at least one part.';
  return splitMoney(f, left) + ' tax on ' + splitMoney(f, sum) + ' is ' + (left / sum * 100).toFixed(2) + '%';
}
const taxReady = (f: TxForm) => num(f.total || '') > 0 && splitLeft(f) > 0 && taxedUnits(f).some(x => x > 0);
let taxOpen = false;
const partName = (s: SplitForm, i: number) => { const n = s.category.trim() || s.description.trim(); return 'Split ' + (i + 1) + (n ? ' · ' + n : ''); };      // numbered like the parts above: they often share a name
function taxHtml(f: TxForm) {
  if (f.type !== 'withdrawal') return '';
  return html`<details class="split-tax" id="splitTax"${
    taxOpen ? ' open' : ''}><summary data-onclick="App.splitTaxOpen(this)">Add sales tax</summary><p class="sub-s" id="taxText" role="status">${
    taxText(f)}</p>${
    htmlList(f.splits.map((s, i) => html`<label class="tax-row"><span data-part="${i}">${
      partName(s, i)}</span><input type="number" data-tax="${i}" value="${s.taxed ?? ''}" step="0.01" min="0" inputmode="decimal" placeholder="${
      s.amount || '0'}" aria-label="Taxed amount, part ${i + 1}" data-oninput="App.splitCalc(-1)"></label>`))
    }<p class="sub-s">How much of each part was taxed. Leave empty for all of it, or enter 0 for none.</p><button type="button" class="btn small" id="taxGo" data-onclick="App.splitTax()"${
    taxReady(f) ? '' : ' disabled'}>Add the tax to the parts</button></details>`;
}
// While typing: fill the part that takes what's left, and refresh the sums in place (a redraw would take the keyboard away)
function splitCalc(i: number) {
  collectTx(); const f: TxForm = S.form; if (!f || f.splits.length < 2) return;
  if (i >= 0) f.splits[i].auto = false;
  const at = f.splits.findIndex(s => s.auto);
  if (at >= 0 && num(f.total || '') > 0) {
    const rest = leftOver(f.total!, f.splits.filter((_, k) => k !== at).map(s => s.amount), splitDec(f));
    f.splits[at].amount = rest > 0 ? fromUnits(rest, splitDec(f)) : '';
    const inp = document.querySelector<HTMLInputElement>('#txForm .split[data-i="' + at + '"] [data-k="amount"]'); if (inp) inp.value = f.splits[at].amount;
  }
  const out = el('splitLeft'), [text, k] = leftText(f); if (out) { out.textContent = text; out.dataset.k = k; }
  if (el('splitTax')) {
    el('taxText').textContent = taxText(f); el<HTMLButtonElement>('taxGo').disabled = !taxReady(f);
    f.splits.forEach((s, n) => { const t = document.querySelector<HTMLInputElement>('[data-tax="' + n + '"]'); if (t) t.placeholder = s.amount || '0'; });
  }
}
function addSplit() {
  collectTx(); const f: TxForm = S.form, first = f.splits[0];
  if (f.splits.length === 1) { f.total = first.amount; if (!f.title.trim()) f.title = first.description; }
  else if (!(num(f.total || '') > 0)) f.total = fromUnits(-leftOver('', f.splits.map(s => s.amount), splitDec(f)), splitDec(f));
  if (!(num(f.total) > 0)) f.total = '';
  f.splits.forEach(s => { s.auto = false; });
  const left = Math.max(0, splitLeft(f));
  // One receipt: the same shop and tags, so only the category and the amounts are left to fill in
  f.splits.push({ ...blankSplit(), description: first.description, counter: first.counter, tags: first.tags, amount: f.total && left ? fromUnits(left, splitDec(f)) : '', auto: true });
  renderTxForm();
  const cards = [...document.querySelectorAll<HTMLElement>('#txForm .split')].slice(f.splits.length === 2 ? 0 : -1); cards.forEach(n => arrive(n, 0));
  setTimeout(() => cards[0]?.scrollIntoView({ block: 'nearest', behavior: still() ? 'auto' : 'smooth' }), 60);
}
function removeSplit(i: number) {
  collectTx(); const f: TxForm = S.form; f.splits.splice(i, 1);
  if (f.splits.length === 1) { if (num(f.total || '') > 0) f.splits[0].amount = f.total!; f.total = ''; f.splits[0].auto = false; f.splits[0].taxed = undefined; }
  renderTxForm(); splitCalc(-1);
}
function splitTax() {
  collectTx(); const f: TxForm = S.form; if (!taxReady(f)) return;
  const dec = splitDec(f), add = shareTax(splitLeft(f), taxedUnits(f));
  f.splits.forEach((s, i) => { if (add[i]) s.amount = fromUnits(toUnits(s.amount, dec) + add[i], dec); s.auto = false; s.taxed = undefined; });
  taxOpen = false; renderTxForm(); toast('Tax added to the parts');
}
function resolveCounter(name: string, kind: string): { id?: string, name?: string } {
  const L = S.lists!, pool = kind === 'withdrawal' ? [...L.expense, ...L.own.filter(isLiab)] : [...L.revenue, ...L.own.filter(isLiab)];
  const hit = pool.find(a => sameName(a.name, name));
  return hit ? { id: hit.id } : { name: name.trim() };
}
export function parseLocation(value: string): { latitude: number, longitude: number } | null | undefined {
  let raw = value.trim(); if (!raw) return null;
  const link = /[?&]ll=([^&]+)/i.exec(raw);
  if (link) { try { raw = decodeURIComponent(link[1]); } catch (e) { return undefined; } }
  const parts = raw.split(/[\s,;]+/).filter(Boolean);
  if (parts.length !== 2) return undefined;
  const latitude = Number(parts[0]), longitude = Number(parts[1]);
  return Number.isFinite(latitude) && Number.isFinite(longitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180
    ? { latitude, longitude } : undefined;
}
function buildTxPayload() {
  const f: TxForm = S.form, edit = !!f.id;
  const txs = f.splits.map(s => {
    // the day and time it had, untouched; else the time typed; else (none, or the one filled in) the moment of adding
    const kept = edit && f.fullDate && f.fullDate.slice(0, 10) === f.date && (f.time || '') === timeOf(f.fullDate);
    const o: Record<string, unknown> = { type: f.type, date: kept ? f.fullDate : f.time && f.time !== f.autoTime ? f.date + 'T' + f.time + ':00' : stampNow(f.date), amount: String(Math.abs(num(s.amount))), description: s.description.trim() };
    if (edit && s.jid) o.transaction_journal_id = s.jid;
    const changed = (k: string) => !edit || !s.jid || String((s as unknown as Record<string, string>)[k] || '') !== String((s.orig || {})[k] || '');
    if (f.type === 'withdrawal') {
      o.source_id = f.main;
      if (s.counter.trim()) { const c = resolveCounter(s.counter, 'withdrawal'); c.id ? (o.destination_id = c.id) : (o.destination_name = c.name); }
      if (changed('budget')) o.budget_id = s.budget || '0';
      if (changed('bill')) o.bill_id = s.bill || '0';
    } else if (f.type === 'deposit') {
      o.destination_id = f.main;
      if (s.counter.trim()) { const c = resolveCounter(s.counter, 'deposit'); c.id ? (o.source_id = c.id) : (o.source_name = c.name); }
    } else {
      o.source_id = f.src; o.destination_id = f.dst;
      if (!edit && s.piggy) o.piggy_bank_id = s.piggy;
    }
    if (changed('category')) o.category_name = s.category.trim();
    if (changed('tags')) o.tags = s.tags.split(',').map(t => t.trim()).filter(Boolean);
    if (changed('notes')) o.notes = s.notes;
    if (changed('location')) {
      const spot = parseLocation(s.location);
      if (spot) Object.assign(o, { ...spot, zoom_level: 16 });
      else if (edit && s.jid) Object.assign(o, { latitude: null, longitude: null, zoom_level: null });
    }
    if (changed('fa') || changed('fc')) {
      if (s.fa && num(s.fa) > 0 && s.fc) { o.foreign_amount = String(num(s.fa)); o.foreign_currency_code = s.fc; }
      else if (edit && s.jid) { o.foreign_amount = '0'; }
    }
    for (const [k] of DATE_KEYS) if (changed(k) && (s[k] || (edit && s.jid))) o[k] = s[k] || '';
    // On edit, fields left out stay as they are in Firefly, so only changed ones are sent.
    return o;
  });
  const body: Record<string, unknown> = { apply_rules: f.rules, fire_webhooks: true, transactions: txs };
  if (txs.length > 1) body.group_title = f.title.trim();
  if (!edit) body.error_if_duplicate_hash = false;
  return body;
}
/* ---------- Saved already? (a reply that never came back) ----------
   If the connection drops after Firefly saved a new transaction, the form shows an error and pressing Save again
   would add it twice. So after a save that got no answer, the next Save first asks Firefly whether a transaction
   with the same description, amount and date was created in the last minute. Nothing is sent or changed by this. */
export const SAVED_WINDOW_MS = 60000;
export function looksSaved(groups: FFGroup[], body: { transactions?: Record<string, unknown>[] }, now = Date.now()): boolean {
  const want = body.transactions || [];
  return groups.some(g => {
    const a: Partial<At<FFGroup>> = (g && g.attributes) || {}, at = Date.parse(a.created_at || '');
    const have = a.transactions || [];
    if (!(now - at <= SAVED_WINDOW_MS && at - now < 5000) || have.length !== want.length) return false;
    return want.every(w => have.some(h => String(h.description || '').trim() === String(w.description || '').trim()
      && Math.abs(num(h.amount) - num(w.amount)) < 0.005 && String(h.date || '').slice(0, 10) === String(w.date || '').slice(0, 10)));
  });
}
async function alreadySaved(body: ReturnType<typeof buildTxPayload>): Promise<boolean> {
  const day = String(((body.transactions as Record<string, unknown>[])[0] || {}).date || '').slice(0, 10);
  if (!day) return false;
  try { return looksSaved(arr(await api('/transactions', { params: { start: day, end: day, type: 'all', limit: 50 }, fresh: true })), body); }
  catch (e) { if (e instanceof AuthError) throw e; return false; }      // can't tell: let the save go ahead
}
/* ---------- Same one already there? ----------
   Before a new transaction is saved, the day's transactions are checked for one with the same description and amount
   (Firefly's own duplicate guard is off here on purpose, so a deliberate repeat can still be saved: it only asks). */
export function duplicateOf(groups: FFGroup[], body: { transactions?: Record<string, unknown>[] }): boolean {
  const want = body.transactions || [], norm = (v: unknown) => String(v || '').trim().toLowerCase();
  return want.length > 0 && groups.some(g => {
    const have = ((g && g.attributes) || {} as At<FFGroup>).transactions || [];
    return have.length === want.length && want.every(w => have.some(h => norm(h.description) === norm(w.description)
      && Math.abs(num(h.amount) - num(w.amount)) < 0.005 && String(h.date || '').slice(0, 10) === String(w.date || '').slice(0, 10)
      && (!w.type || !h.type || h.type === w.type)));
  });
}
async function alreadyThere(body: ReturnType<typeof buildTxPayload>): Promise<boolean> {
  const day = String(((body.transactions as Record<string, unknown>[])[0] || {}).date || '').slice(0, 10);
  if (!day) return false;
  try { return duplicateOf(arr(await api('/transactions', { params: { start: day, end: day, type: 'all', limit: 50 }, fresh: true })), body); }
  catch (e) { if (e instanceof AuthError) throw e; return false; }      // can't tell: let the save go ahead
}
/* ---------- Undo for edits: the payload that puts a saved transaction back as it was when its form opened ---------- */
function restoreBody(base: string | undefined) {
  if (!base) return null;
  try {
    const o: TxForm = JSON.parse(base), now = S.form;
    const every = Object.fromEntries(['budget', 'bill', 'category', 'tags', 'notes', 'location', 'fa', 'fc', ...DATE_KEYS.map(d => d[0])].map(k => [k, '\u0000']));   // nothing counts as "unchanged", so every field is sent back
    o.splits.forEach(x => { x.orig = every; });
    S.form = o;
    try { return buildTxPayload(); } finally { S.form = now; }
  } catch (e) { return null; }
}
// The bar after a save: what happened, Undo, and View when `view` is given
export function doneBar(text: string, undo: () => void, view?: () => void) {
  const box = el('undo');
  if (S.undoCommit || !box) return false;      // a delete is waiting for its own Undo: keep the plain toast
  clearTimeout(S.undoT); el('toast').classList.remove('show');      // "Saving…" sits in the same place
  box.innerHTML = String(html`<span>${text}</span>${view ? html`<button type="button" class="quiet" data-act="view">View</button>` : ''}<button type="button" data-act="undo">Undo</button><span class="bar" style="animation-duration:8s"></span>`);
  box.classList.toggle('over', el('drawer').classList.contains('open'));      // clear of an open form's buttons
  box.hidden = false;
  box.querySelectorAll('button').forEach(b => { b.onclick = () => { clearTimeout(S.undoT); box.hidden = true; if (b.dataset.act === 'view') view!(); else undo(); }; });
  S.undoT = setTimeout(() => { box.hidden = true; }, 8000);
  return true;
}
const undoEditBar = (id: string, body: Record<string, unknown>) => doneBar('Transaction updated', async () => {
  try { await api('/transactions/' + id, { method: 'PUT', body }); invalidate(); toast('Change undone'); route(); }
  catch (e) { toast('Couldn’t undo that change'); }
});
// After adding: Undo takes it out of Firefly again (and puts its draft back), View opens it
function undoAddBar(id: string, text: string, draft: Draft | undefined, canView: boolean) {
  return doneBar(text, async () => {
    try {
      await api('/transactions/' + id, { method: 'DELETE' });
      if (draft) LS.set('drafts', [...drafts().filter(d => d.id !== draft.id), draft]);
      invalidate(); toast('Transaction removed'); route();
    } catch (e) { if (e instanceof AuthError) return showLogin(e.message); toast('Couldn’t undo that. The transaction is still there.'); }
  }, canView ? async () => {
    if (S.form && el('txForm')) { await closeDrawerAsk(); if (S.form) return; }      // something else is being typed: ask first
    void editTx(id);
  } : undefined);
}
// Add another: a fresh form in the same drawer, with the same kind, date and accounts
function nextTx(f: TxForm) {
  newTx({ type: f.type, date: f.date, account: f.type === 'transfer' ? f.src : f.main, dest: f.dst });
  S.form.rules = f.rules; el<HTMLInputElement>('f-rules').checked = f.rules;
  collectTx(); S.formBase = JSON.stringify(S.form);
  el('drawerBody').scrollTop = 0;
  if (innerWidth > 900) el('nlq').focus();
}
async function saveTx(formEl: HTMLFormElement) {
  if (saving) return;      // a second click/tap while the first save is still in flight
  saving = true;
  try {
    const f = S.form; await filled();
    if (S.form === f) await saveTxInner(formEl);      // not closed while it waited
  } finally { saving = false; }
}
async function saveTxInner(formEl: HTMLFormElement) {
  collectTx();
  const f: TxForm = S.form;
  if (f.type === 'transfer') {
    if (!f.src || !f.dst) return formError('Choose both accounts for the transfer.');
    if (f.src === f.dst) return formError('A transfer needs two different accounts.');
  } else if (!f.main) return formError('Choose the account.');
  const srcCur = f.type === 'transfer' ? S.lists?.byId[f.src]?.currency : '';
  const dstCur = f.type === 'transfer' ? S.lists?.byId[f.dst]?.currency : '';
  for (const s of f.splits) {
    if (f.type === 'transfer' && s.fa && num(s.fa) > 0 && !s.fc && srcCur && dstCur && srcCur !== dstCur) s.fc = dstCur;
    if (s.fa && num(s.fa) > 0 && !s.fc) return formError('Pick the currency for the foreign amount.');
    if (s.location.trim() && !parseLocation(s.location)) return formError('Enter a location as latitude, longitude or an Apple Maps link.');
    if (!s.description.trim()) return formError('Every part needs a description.');
    if (num(s.amount) < 0) return formError('Enter the amount without a minus sign. The type above (expense, income or transfer) sets the direction.');
    if (!(num(s.amount) > 0)) return formError('Every part needs an amount above zero.');
  }
  if (f.splits.length > 1 && num(f.total || '') > 0 && splitLeft(f) && !await confirmBox('The parts don’t add up to the total', leftText(f)[0] + '. Save it anyway?', 'Save anyway')) return;
  // A number or date far outside what's plausible is usually a typo (an extra digit, the wrong year): ask before saving it
  const hugeAmt = f.splits.find(s => num(s.amount) >= 1000000);
  if (hugeAmt && !await confirmBox('That’s a big amount', money(num(hugeAmt.amount)) + ' for “' + hugeAmt.description + '” — save it anyway?', 'Save anyway')) return;
  const yr = +f.date.slice(0, 4), thisYr = +todayIso().slice(0, 4);
  if ((yr < thisYr - 10 || yr > thisYr + 5) && !await confirmBox('Check the date', fmtDate(f.date) + ' — save it anyway?', 'Save anyway')) return;
  // Optimistic: close right away and show the change; if Firefly refuses, reopen the form with the error.
  const body = buildTxPayload();
  if (!f.id && f.maybeSaved) {
    let saved = false;
    try { saved = await alreadySaved(body); } catch (e) { if (e instanceof AuthError) return showLogin(e.message); }
    if (saved && !await confirmBox('This looks already saved', 'A transaction with the same description, amount and date was added a moment ago. Save anyway?', 'Save anyway')) return;
  } else if (!f.id) {
    let dup = false;
    try { dup = await alreadyThere(body); } catch (e) { if (e instanceof AuthError) return showLogin(e.message); }
    if (dup && !await confirmBox('Already have this one?', 'A transaction with the same description, amount and date is already there. Save it again?', 'Save anyway')) return;
  }
  const row = f.id && document.querySelector<HTMLElement>('#view tr[data-gid="' + f.id + '"]');
  const undoBody = f.id && !f.draft ? restoreBody(S.formBase) : null;      // reopened after signing in: what it was before isn't known
  // Adding another: the form waits for the answer, so a refused save never lands on top of the next one you're typing
  const again = !f.id && !f.refundOf && another, files = (!f.id && FILES.get(f)) || [], draft = f.draft ? drafts().find(d => d.id === f.draft) : undefined;
  if (again) { el('txForm')!.inert = true; el<HTMLButtonElement>('txSave').disabled = true; } else closeDrawer();
  if (row) {
    row.classList.add('saving');
    const d = row.querySelector('.desc'); if (d && f.splits.length === 1) d.textContent = f.splits[0].description;
    const a = row.querySelector('.amt'); if (a && f.splits.length === 1 && f.type !== 'transfer') a.innerHTML = String(amtInner((f.type === 'deposit' ? 1 : -1) * Math.abs(num(f.splits[0].amount))));
    const c = row.querySelector('.catcol span'); if (c && f.splits.length === 1) { c.textContent = f.splits[0].category || '—'; }
  } else toast('Saving…');
  let landed = false;      // Firefly has it: whatever fails after this, it must not be offered again
  try {
    let gid = '', unsent = '';
    if (f.id) { await api('/transactions/' + f.id, { method: 'PUT', body }); landed = true; }
    else {
      const res = await api('/transactions', { method: 'POST', body }); landed = true;
      if (f.refundOf && f.type === 'deposit') await linkRefund(res, f.refundOf.jid);
      gid = String(res?.data?.id || ''); if (gid) lookedAt([gid]);      // you know this one: To do doesn't show it as new
      // The transaction is in Firefly now, so a file that fails must not bring the form back
      const jid = String(res?.data?.attributes?.transactions?.[0]?.transaction_journal_id || '');
      for (const x of files) { try { if (!jid) throw new Error(); await sendFile(jid, x); } catch (e) { unsent = unsent || x.name; } }
    }
    if (f.draft) dropDraft(f.draft);
    if (!f.id && !f.refundOf) rememberTx(f);
    buzz(BUZZ_SAVE); invalidate(); const paid = !f.id && f.type === 'withdrawal' && f.splits[0] && f.splits[0].bill ? S.lists!.bills.find(b => b.id === f.splits[0].bill) : null;
    if (f.id && undoBody && undoEditBar(f.id, undoBody)) { route(); return; }
    const said = f.id ? 'Transaction updated' : paid ? 'Paid · ' + paid.name + ' is ticked off' : (f.refundOf ? '' : countAdded()) || 'Transaction added';
    const open = () => again && S.form === f && !!el('txForm');      // not closed while it was saving
    if (open()) { await lists(); if (open()) nextTx(f); }
    if (unsent) toast('Transaction added, but ' + unsent + ' couldn’t be attached. Open it to try again.');
    else if (!gid || !undoAddBar(gid, said, draft, !again)) toast(said);
    route();
  } catch (e) {
    if (e instanceof AuthError) { closeDrawer(); if (!landed) keepForSignIn(f); return showLogin(e.message); }
    if (row) row.classList.remove('saving');
    // no answer came back (dropped connection, timeout, server error): Firefly may have saved it all the same
    if (!f.id && (!(e as ApiError).status || (e as ApiError).status! >= 500)) f.maybeSaved = true;
    S.drawerHero = null; S.form = f; renderTxForm(); formError((e as Error).message);
  }
}
async function deleteTx() {
  const f = S.form; if (!f || !f.id) return;
  closeDrawer();
  App.softDeleteTx([f.id]);
}

/* ---------- Duplicate ---------- */
// The open transaction, splits and all, as a new one dated today
export function copyForm(f: TxForm, date: string): TxForm {
  return { ...f, id: '', date, ...timeNow(), rules: true, draft: undefined, refundOf: undefined, files: undefined, nl: '', nlChips: '', nlFix: undefined, splits: f.splits.map(s => ({ ...s, jid: '', orig: {} })) };
}
function duplicateTx() {
  collectTx(); if (!S.form) return;
  S.drawerHero = null; S.form = copyForm(S.form, todayIso()); renderTxForm();
  toast('Copy ready · change anything, then add it');
}

/* ---------- Refund: money back for the open purchase ---------- */
// An income form filled in from the purchase: the same account, payee and category, the whole amount, tagged Refund
export function refundForm(f: TxForm, date: string): TxForm {
  const s0 = f.splits[0], total = f.splits.reduce((s, x) => s + Math.abs(num(x.amount)), 0), what = f.title || s0.description;
  const tags = [...s0.tags.split(',').map(t => t.trim()).filter(t => t && !isRefundTag(t)), REFUND_TAG].join(', ');
  return { id: '', type: 'deposit', date, ...timeNow(), title: '', main: f.main, src: f.main, dst: '', rules: true, nl: '', nlChips: '',
    refundOf: { jid: s0.jid, label: what + ' (' + fmtDay(f.date) + ', ' + money(total) + ')' },
    splits: [{ ...blankSplit(), description: 'Refund: ' + what, amount: total.toFixed(2), counter: s0.counter, category: s0.category, tags }] };
}
function refundTx() {
  collectTx(); if (!S.form || S.form.type !== 'withdrawal') return;
  S.drawerHero = null; S.form = refundForm(S.form, todayIso()); renderTxForm();
  toast('Refund ready · change the amount if only part came back');
}
// Links a new refund to its purchase with Firefly's Refund link type ("… (partially) refunds …"), if it still has one
async function linkRefund(res: One<FFGroup>, origJid: string) {
  try {
    const jid = String((((res && res.data && res.data.attributes.transactions) || [])[0] || {} as Partial<FFSplit>).transaction_journal_id || ''), type = await refundLinkType();
    if (jid && origJid && type) await api('/transaction-links', { method: 'POST', body: { link_type_id: type.id, outward_id: jid, inward_id: origJid } });
  } catch (e) { if (e instanceof AuthError) throw e; toast('Refund added, but it could not be linked to the purchase'); }
}

/* ---------- Drafts: a new transaction kept on this list (synced like other settings) until it's added ---------- */
export type Draft = { id: string, t: number, form: TxForm };
export const drafts = (): Draft[] => (LS.get('drafts', []) as Draft[]).filter(d => d && d.form && d.form.splits);
const draftTotal = (f: TxForm) => f.splits.reduce((s, x) => s + Math.abs(num(x.amount)), 0);
export const draftLabel = (d: Draft) => d.form.title || d.form.splits.map(s => s.description).filter(Boolean).join(', ') || 'Untitled';
function saveDraft() {
  collectTx(); const f: TxForm | null = S.form; if (!f) return;
  const id = f.draft || 'd' + Date.now().toString(36), form: TxForm = { ...f, draft: id, files: undefined, nlBase: undefined, nlChips: '' };
  LS.set('drafts', [...drafts().filter(d => d.id !== id), { id, t: Date.now(), form }]);
  closeDrawer(); toast(f.files ? 'Saved as a draft without its files · attach them when you add it' : f.draft ? 'Draft updated' : 'Saved as a draft · find it at the top of Transactions'); route();
}
/* ---------- The sign-in ended with a transaction half typed: kept as a draft, and opened again after signing in ---------- */
function keepForSignIn(f: TxForm) {
  const id = f.draft || 'd' + Date.now().toString(36), form: TxForm = { ...f, draft: id, files: undefined, nlBase: undefined, nlChips: '' };
  LS.set('drafts', [...drafts().filter(d => d.id !== id), { id, t: Date.now(), form }]);
  LS.set('reopen', { id, files: !!f.files });
}
// Called as the sign-in screen comes up. True when something waits for the next sign-in
function keepTyped() {
  if (S.form && el('txForm') && el('drawer').classList.contains('open')) {
    collectTx();
    if (JSON.stringify(S.form) !== S.formBase) keepForSignIn(S.form);
  }
  return !!LS.get('reopen', null);
}
async function reopenKept() {
  const kept = LS.get('reopen', null) as { id: string, files: boolean } | null; if (!kept) return;
  LS.set('reopen', null);
  await lists(); openDraft(kept.id);
  toast('Here’s what you were typing' + (kept.files ? ' · attach its files again' : ''));
}
function dropDraft(id: string) { LS.set('drafts', drafts().filter(d => d.id !== id)); }
function openDraft(id: string) {
  const d = drafts().find(x => x.id === id); if (!d) return;
  S.drawerHero = null; S.form = { ...d.form, draft: id }; renderTxForm();
}
function deleteDraft(id: string) { dropDraft(id); toast('Draft deleted'); route(); }
// Esc or a tap on the backdrop: ask first if a transaction form has anything typed that isn't saved (Save as draft, or
// Cancel in the footer, closes without asking — this is only for the two ways to dismiss the drawer by accident).
async function closeDrawerAsk() {
  if (saving) return closeDrawer();      // already on its way to Firefly: nothing to discard
  if (S.form && el('txForm')) {
    collectTx();
    if (JSON.stringify(S.form) !== S.formBase && !await confirmBox('Discard this transaction?', 'What you’ve typed hasn’t been saved.', 'Discard')) return;
  } else if (drawerDirty() && !await confirmBox('Discard your changes?', 'What you’ve typed hasn’t been saved.', 'Discard')) return;
  closeDrawer();
}
export function draftsPanel() {
  const list = drafts().sort((a, b) => b.t - a.t);
  if (!list.length) return '';
  return html`<section class="panel drafts"><div class="panel-head"><h2>Drafts</h2><span class="neutral">${
    list.length} to finish</span></div><div class="list">${
    htmlList(list.map(d => html`<div class="row"><button type="button" class="link name" data-onclick="App.openDraft('${d.id}')" style="text-align:left">${
      draftLabel(d)}<span class="sub-s" style="display:block">${d.form.date ? fmtDay(d.form.date) + ' · ' : ''}saved ${
      fmtDay(isoDate(new Date(d.t)))}</span></button><span style="display:flex;gap:12px;align-items:center"><span class="num">${
      draftTotal(d.form) ? money(draftTotal(d.form)) : ''}</span><button type="button" class="link" data-onclick="App.deleteDraft('${
      d.id}')" aria-label="Delete draft">Delete</button></span></div>`))
    }</div></section>`;
}

// The methods markup handlers call (see events.ts), added to App and to its type
function txMore(summary: HTMLElement) { txMoreOpen = !(summary.parentElement as HTMLDetailsElement).open; }   // the click comes before the fold flips
const methods = {
  txMore,
  duplicateTx,
  txPiggy,
  refundTx,
  saveDraft,
  openDraft,
  keepTyped,
  reopenKept,
  deleteDraft,
  editTx,
  saveTx,
  deleteTx,
  closeDrawerAsk,
  useRecent,
  descType,
  descPick,
  descKey,
  txFiles,
  txFileOut,
  txAnother: (on: boolean) => { another = on; },
  addSplit,
  removeSplit,
  splitCalc,
  splitTax,
  splitTaxOpen: (s: HTMLElement) => { taxOpen = !(s.parentElement as HTMLDetailsElement).open; },
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
