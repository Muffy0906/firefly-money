import { type Html, html, htmlList } from '../core/html';
import { render } from '../core/view';
import { api, getAll } from '../core/api';
import { busy, withAuth } from '../core/auth';
import { App, el, type Field, fmtDate, fmtDay, isoDate, moneyIn, num, parseIso, S, sameName, todayIso } from '../core/base';
import { closeDrawer, confirmBox, formError, openDrawer, opt, toast } from '../core/dom';
import { invalidate, isLiab, lists } from '../core/lists';
import { swap } from '../core/motion';
import { route } from '../core/router';
import { t as tr } from '../core/spanish';
import { accountOptions, collectTx, type TxForm } from './txform';
import type { At, FFRecurrence, FFSplit } from '../core/firefly';

/* ================= Recurring transactions =================
   A section of the Bills page (pages/bills.ts fills it in once the bills are up), and the form to add or change one,
   which the search opens too. */
const REPEAT_LABEL: Record<string, string> = { daily: 'day(s)', weekly: 'week(s)', monthly: 'month(s)', ndom: 'month(s), on the same weekday', yearly: 'year(s)' };
const NTH = ['first', 'second', 'third', 'fourth', 'fifth'], DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
// Firefly's way of saying "the second Tuesday", from a date: which one of its weekday it is in the month, and the weekday (Monday = 1)
export function ndomMoment(date: string) { const d = parseIso(date); return Math.ceil(d.getDate() / 7) + ',' + (d.getDay() || 7); }
function repeatHint(freq: string, moment: string) {
  const [n, day] = moment.split(',').map(Number);
  return freq === 'ndom' && NTH[n - 1] && DAYS[day - 1] ? tr('It repeats on the {nth} {weekday} of the month.', { nth: tr(NTH[n - 1]), weekday: tr(DAYS[day - 1]) })
    : tr('It repeats on the same day as the first date (e.g. the 1st of each month).');
}
// A part of a split: what it is for, its amount, its category and budget
type Part = Partial<FFSplit> & { id?: string, piggy_bank_id?: string | null };
function partRow(t: Part, type: string, i: number) {
  const L = S.lists!;
  return html`<div class="split rc-part" data-i="${i}"><div class="split-head"><span>Another part</span><button type="button" class="link" data-onclick="App.recurPartOut(this)">Remove</button></div><div class="grid2"><label>Description<input type="text" data-r="description" value="${
    t.description || ''}" required></label><label>Amount<input type="number" step="0.01" min="0.01" data-r="amount" value="${
    t.amount ? num(t.amount) : ''}" required></label></div><div class="grid2"><label>Category<input type="text" data-r="category" list="rc-dlcat" value="${t.category_name || ''}"></label>${
    type === 'withdrawal' ? html`<label>Budget<select data-r="budget">${opt('', 'None', t.budget_id || '')}${
      htmlList(L.budgets.filter(b => b.active || b.id === t.budget_id).map(b => opt(b.id, b.name, String(t.budget_id || ''))))}</select></label>` : html`<span></span>`
  }</div></div>`;
}
// (the bills above it don't depend on this, so when Firefly can't list them only this part says so)
export const recurringPanel = (): Promise<Html> => recurringList().catch(() =>
  render(<section class="panel" id="recurring"><h2>Recurring transactions</h2><p class="empty">Couldn’t load your recurring transactions. Try again in a moment.</p></section>));
type Rep = NonNullable<At<FFRecurrence>['repetitions']>[number];
async function recurringList(): Promise<Html> {
  await lists();
  const recs = await getAll('/recurrences');
  S.recCache = Object.fromEntries(recs.map(x => [String(x.id), x.attributes]));
  const Row = ({ x }: { x: FFRecurrence }) => {
    const at = x.attributes, parts = at.transactions || [], t = parts[0] || {}, rep: Partial<Rep> = (at.repetitions || [])[0] || {};
    const next = (at.repetitions || []).flatMap(p => p.occurrences || []).sort().filter(d => String(d).slice(0, 10) >= todayIso()).slice(0, 3);
    const sign = at.type === 'withdrawal' ? 'neg' : at.type === 'deposit' ? 'pos' : 'neutral';
    const ends = at.repeat_until ? 'until ' + fmtDate(at.repeat_until) : at.nr_of_repetitions ? at.nr_of_repetitions + ' times' : '';
    return (
      <tr class="click" data-onclick={`App.recurForm('${x.id}')`} style={at.active === false ? 'opacity:.5' : undefined}>
        <td><div class="desc"><button type="button" class="open-row">{at.title}</button>{at.active === false ? <>{' '}<span class="chip">Inactive</span></> : null}</div><div class="sub-s">{rep.description || ''}{ends ? ' · ' + ends : ''}</div></td>
        <td class="fromto hide-s">{t.source_name || ''} → {t.destination_name || ''}</td>
        <td class="hide-s">{next.length ? next.map((d: string) => <span class="chip">{fmtDay(d)}</span>) : <span class="neutral">—</span>}</td>
        <td class={'amt ' + sign}>{moneyIn(parts.reduce((a, b) => a + num(b.amount), 0), t.currency_code)}</td>
      </tr>
    );
  };
  const add = <button class="btn small" data-onclick="App.recurForm()">+ New recurring</button>;
  if (!recs.length) return render(<section class="panel" id="recurring"><div class="panel-head"><h2>Recurring transactions</h2>{add}</div><p class="sub-s" style="margin:8px 0 0">Add rent, a salary or a subscription and Firefly will create each one for you on schedule.</p></section>);
  return render(<section class="panel flush" id="recurring">
    <div style="padding:var(--card-pad) var(--card-pad) 8px"><div class="panel-head"><h2>Recurring transactions</h2>{add}</div><p class="lead" style="margin-top:8px">Firefly adds these by itself when they are due, as long as its daily cron job is set up.</p></div>
    <table class="tbl"><thead><tr><th>Name</th><th class="hide-s">From → To</th><th class="hide-s">Next</th><th class="r">Amount</th></tr></thead><tbody>{recs.map(x => <Row x={x} />)}</tbody></table>
  </section>);
}
function recurForm(id?: string, forceType?: string, from?: Repeat) {
  const L = S.lists!, at: Partial<At<FFRecurrence>> | null = id ? S.recCache![id] : from?.at || null, rep: Partial<Rep> = at ? (at.repetitions || [])[0] || {} : {};
  const type = forceType || (at ? at.type : 'withdrawal');
  const t: Partial<FFSplit> = at && at.type === type ? (at.transactions || [])[0] || {} : at ? { amount: ((at.transactions || [])[0] || {}).amount, description: ((at.transactions || [])[0] || {}).description } : {};
  const all: Part[] = (at && at.transactions) || [], next = id && at ? (at.repetitions || []).flatMap(x => x.occurrences || []).map(d => String(d).slice(0, 10)).filter(d => d >= todayIso()).sort()[0] : '';
  S.form = { id, from, type, origType: type, currency: (all[0] || {}).currency_code || '', parts: all, moment: rep.type === 'ndom' ? rep.moment : '', first0: at ? String(at.first_date).slice(0, 10) : '' };
  const main = type === 'deposit' ? t.destination_id : t.source_id;
  const counter = type === 'deposit' ? t.source_name : t.destination_name;
  const firstDate = at ? String(at.first_date).slice(0, 10) : todayIso();
  const endMode = at && at.repeat_until ? 'date' : at && at.nr_of_repetitions ? 'count' : 'never';
  const typeBtn = (v: string, l: string) => html`<button type="button" class="${type === v ? 'on' : ''}" data-onclick="App.recurType('${v}')">${l}</button>`;
  const counterList = type === 'withdrawal' ? [...L.expense, ...L.own.filter(isLiab)] : [...L.revenue, ...L.own.filter(isLiab)];
  openDrawer(id ? 'Edit recurring transaction' : 'New recurring transaction',
    html`<form id="recForm" data-onsubmit="event.preventDefault();App.saveRecur()">${
      from ? html`<p class="sub-s">Filled in from your transaction. The first date is the next one still ahead, so nothing is added twice.</p>${
        from.tags.length ? html`<p class="sub-s">Its tags come along: ${from.tags.join(', ')}</p>` : ''}` : ''}<div class="seg even">${
      typeBtn('withdrawal', 'Expense')}${typeBtn('deposit', 'Income')}${
      typeBtn('transfer', 'Transfer')}</div><label>Name<input type="text" id="rc-title" value="${
      at ? at.title : ''
      }" required placeholder="e.g. Rent"></label><div class="grid2"><label>Amount<input type="number" step="0.01" min="0.01" id="rc-amount" value="${
      t.amount ? num(t.amount) : ''}" required></label><label>Description on each transaction<input type="text" id="rc-desc" value="${
      t.description || ''}" placeholder="Same as name"></label></div>${
      type === 'transfer' ? html`<div class="grid2"><label>From<select id="rc-src">${
        accountOptions(t.source_id!, true)}</select></label><label>To<select id="rc-dst">${accountOptions(t.destination_id!, true)}</select></label></div>`
      : html`<div class="grid2"><label>${type === 'withdrawal' ? 'Paid from' : 'Deposited into'}<select id="rc-main">${
        accountOptions(main || (L.own[0] || {}).id, true)}</select></label><label>${
        type === 'withdrawal' ? 'Paid to' : 'Received from'}<input type="text" id="rc-counter" list="rc-dl" value="${
        counter && counter !== 'Cash account' ? counter : ''}" required></label></div><datalist id="rc-dl">${
        htmlList(counterList.map(a => html`<option value="${a.name}">`))}</datalist>`
      }<div class="grid2"><label>Category<input type="text" id="rc-cat" list="rc-dlcat" value="${
      t.category_name || ''}"></label>${
      type === 'withdrawal' ? html`<label>Budget<select id="rc-bud">${opt('', 'None', t.budget_id || '')}${
          htmlList(L.budgets.filter(b => b.active).map(b => opt(b.id, b.name, String(t.budget_id || ''))))}</select></label>`
        : html`<span></span>`
      }</div><datalist id="rc-dlcat">${
      htmlList(L.categories.map(c => html`<option value="${c.name}">`))
      }</datalist><div id="rc-parts">${htmlList(all.slice(1).map((x, i) => partRow(x, type!, i + 1)))}</div><div class="tx-tools"><button type="button" class="btn small" data-onclick="App.recurPart()">+ Split into another part</button></div><div class="grid2"><label>First date<input type="date" id="rc-first" data-onchange="App.recurHint()" value="${
      firstDate
      }" required></label><label>Repeats every<div style="display:flex;gap:8px;margin-top:4px"><input type="number" min="1" step="1" id="rc-every" value="${
      (rep.skip || 0) + 1}" style="width:70px"><select id="rc-freq" aria-label="Repeats" style="flex:1" data-onchange="App.recurHint()">${
      htmlList(['monthly', 'ndom', 'weekly', 'yearly', 'daily'].map(v => opt(v, REPEAT_LABEL[v], rep.type || 'monthly')))
      }</select></div></label></div><p class="hint" id="rc-hint">${repeatHint(rep.type || 'monthly', rep.type === 'ndom' ? rep.moment || ndomMoment(firstDate) : ndomMoment(firstDate))}</p><div class="grid2"><label>If it falls on a weekend<select id="rc-weekend">${
      htmlList([[1, 'Create it anyway'], [2, 'Skip it'], [3, 'Move to the Friday before'],
        [4, 'Move to the Monday after']].map(([v, l]) => opt(v, l, rep.weekend || 1)))
      }</select></label><label>Ends<select id="rc-endmode" data-onchange="App.recurEnds()">${
      opt('never', 'Never', endMode)}${opt('date', 'On a date', endMode)}${
      opt('count', 'After a number of times', endMode)}</select></label></div><div class="grid2"><label id="rc-until-l"${
      endMode === 'date' ? '' : ' hidden'}>End date<input type="date" id="rc-until" value="${
      at && at.repeat_until ? String(at.repeat_until).slice(0, 10) : ''}"></label><label id="rc-count-l"${
      endMode === 'count' ? '' : ' hidden'}>Number of times<input type="number" min="1" id="rc-count" value="${
      at && at.nr_of_repetitions || ''}"></label></div><label>Notes<textarea id="rc-notes" rows="2">${
      at ? at.notes || '' : ''}</textarea></label><label class="check"><input type="checkbox" id="rc-rules"${
      !at || at.apply_rules ? ' checked' : ''}> Run my rules on each transaction it creates</label><label class="check"><input type="checkbox" id="rc-active"${
      !at || at.active !== false ? ' checked' : ''}> Active</label>${
      next && at!.active !== false ? html`<div class="tx-tools"><button type="button" class="btn small" id="rc-now" data-onclick="App.recurNow('${id}','${next}')">Create the next one now</button></div><p class="hint">Adds the one due ${fmtDate(next)} now, dated that day. Firefly won’t add it again.</p>` : ''
      }<button type="submit" hidden></button></form>`,
    html`${
      id ? html`<button class="btn danger" data-onclick="App.deleteRecur('${id}')">Delete</button>` : ''
      }<span class="grow"></span><button class="btn" data-onclick="App.closeDrawer()">Cancel</button><button class="btn primary" id="recSave" data-onclick="App.submit('recForm')">${
      id ? 'Save' : 'Create'}</button>`);
}
function recurType(t: string) {
  const keep = ['rc-title', 'rc-amount', 'rc-desc', 'rc-cat', 'rc-first', 'rc-every', 'rc-notes'].map(k => [k, el<Field>(k) ? el<Field>(k).value : '']);
  const parts = [...document.querySelectorAll<HTMLElement>('#rc-parts .rc-part')].map(readPart);
  recurForm(S.form.id, t, S.form.from);
  el('rc-parts').innerHTML = parts.map(x => String(partRow(x, t, x.i))).join('');
  keep.forEach(([k, v]) => { if (el(k)) el<Field>(k).value = v; });
}
function readPart(row: HTMLElement): Part & { i: number } {
  const v = (k: string) => row.querySelector<HTMLInputElement>('[data-r=' + k + ']')?.value.trim() || '';
  return { i: Number(row.dataset.i), description: v('description'), amount: v('amount'), category_name: v('category'), budget_id: v('budget') };
}
function recurPart() {
  const rows = document.querySelectorAll<HTMLElement>('#rc-parts .rc-part'), i = Math.max(S.form.parts.length - 1, ...[...rows].map(x => Number(x.dataset.i))) + 1;
  el('rc-parts').insertAdjacentHTML('beforeend', String(partRow({}, S.form.type, Math.max(1, i))));
  el('rc-parts').lastElementChild!.querySelector('input')!.focus();
}
function recurPartOut(b: HTMLElement) { b.closest('.rc-part')!.remove(); }
function recurHint() {
  const first = el<Field>('rc-first').value, freq = el<Field>('rc-freq').value;
  if (first) el('rc-hint').textContent = repeatHint(freq, freq === 'ndom' && first === S.form.first0 && S.form.moment ? S.form.moment : ndomMoment(first));
}
// Firefly makes the transaction of one coming date now, and marks that date as done
async function recurNow(id: string, date: string) {
  if (!await confirmBox('Create the one due ' + fmtDate(date) + ' now?', 'It is added to Firefly with that date, from the recurring transaction as saved.', 'Create it')) return;
  await busy(el('rc-now'), async () => {
    const res = await api<{ data?: unknown[] }>('/recurrences/' + id + '/trigger', { method: 'POST', params: { date } });
    invalidate(); closeDrawer(); toast(res?.data?.length ? 'Transaction added' : 'Firefly didn’t add one. It may be there already.'); route();
  });
}
function recurEnds() {
  const m = el<HTMLSelectElement>('rc-endmode').value, all = { date: el('rc-until-l'), count: el('rc-count-l') };
  swap(Object.values(all).find(n => !n.hidden), all[m as keyof typeof all]);
}
async function accountIdFor(name: string, kind: string) {
  const L = S.lists!, pool = kind === 'withdrawal' ? [...L.expense, ...L.own.filter(isLiab)] : [...L.revenue, ...L.own.filter(isLiab)];
  const hit = pool.find(a => sameName(a.name, name));
  if (hit) return hit.id;
  const res = await api('/accounts', { method: 'POST', body: { name: name.trim(), type: kind === 'withdrawal' ? 'expense' : 'revenue' } });
  return String(res.data.id);
}
async function categoryIdFor(name: string) {
  if (!name) return '';
  const hit = S.lists!.categories.find(c => sameName(c.name, name));
  if (hit) return hit.id;
  const res = await api('/categories', { method: 'POST', body: { name: name.trim() } });
  return String(res.data.id);
}
async function saveRecur() {
  const f = S.form, v = (x: string) => el<Field>(x) ? el<Field>(x).value.trim() : '';
  const type = f.type;
  if (!v('rc-title')) return formError('Give it a name.');
  if (!(num(v('rc-amount')) > 0)) return formError('Enter an amount above zero.');
  await busy(el('recSave'), async () => {
    const tx: Record<string, unknown> = { description: v('rc-desc') || v('rc-title'), amount: String(num(v('rc-amount'))), currency_code: S.form.currency || S.currency };
    if (type === 'transfer') {
      if (!v('rc-src') || !v('rc-dst') || v('rc-src') === v('rc-dst')) throw new Error('Choose two different accounts.');
      tx.source_id = v('rc-src'); tx.destination_id = v('rc-dst');
    } else {
      if (!v('rc-main')) throw new Error('Choose the account.');
      if (!v('rc-counter')) throw new Error('Say who it is ' + (type === 'withdrawal' ? 'paid to.' : 'received from.'));
      const other = await accountIdFor(v('rc-counter'), type);
      if (type === 'withdrawal') { tx.source_id = v('rc-main'); tx.destination_id = other; } else { tx.source_id = other; tx.destination_id = v('rc-main'); }
    }
    const cat = await categoryIdFor(v('rc-cat')); if (cat) tx.category_id = cat;
    if (type === 'withdrawal' && v('rc-bud')) tx.budget_id = v('rc-bud');
    // The other parts share the accounts; each keeps its own payee where it had one and the main one wasn't changed
    const orig: Part[] = f.parts, head = orig[0] || {}, rows = [...document.querySelectorAll<HTMLElement>('#rc-parts .rc-part')].map(readPart);
    const txs: Record<string, unknown>[] = [tx];
    const same = !!f.id && type === f.origType && rows.length + 1 === orig.length, side = type === 'deposit' ? 'source_id' : 'destination_id';
    for (const [n, x] of rows.entries()) {
      if (!x.description) throw new Error('Every part needs a description.');
      if (!(num(x.amount) > 0)) throw new Error('Every part needs an amount above zero.');
      const was = orig[x.i] || {}, part: Record<string, unknown> = { description: x.description, amount: String(num(x.amount)), currency_code: tx.currency_code, source_id: tx.source_id, destination_id: tx.destination_id };
      if (type !== 'transfer' && was[side] && was[side] !== head[side] && tx[side] === String(head[side])) part[side] = was[side];
      const c = await categoryIdFor(x.category_name || ''); if (c) part.category_id = c;
      if (type === 'withdrawal' && x.budget_id) part.budget_id = x.budget_id;
      txs.push(part);
      if (same) part.id = orig[n + 1]?.id;
    }
    if (same) txs.forEach((x, n) => { if (orig[n]?.id) x.id = orig[n].id; });
    else txs.forEach((x, n) => {      // Firefly makes these afresh, so send what the form has no field for
      const was = orig[n ? rows[n - 1].i : 0]; if (!was) return;
      if (was.tags?.length) x.tags = was.tags;
      if (type === 'withdrawal' && was.bill_id && String(was.bill_id) !== '0') x.bill_id = was.bill_id;
      if (was.piggy_bank_id && String(was.piggy_bank_id) !== '0' && type === f.origType) x.piggy_bank_id = was.piggy_bank_id;
      if (was.foreign_amount && was.foreign_currency_code && type === f.origType && num(x.amount as string) === num(was.amount))      // the foreign amount only holds while the amount does
        Object.assign(x, { foreign_amount: was.foreign_amount, foreign_currency_code: was.foreign_currency_code });
    });
    const first = v('rc-first'), freq = v('rc-freq'), d = parseIso(first);
    const moment = freq === 'ndom' ? (first === f.first0 && f.moment) || ndomMoment(first) : freq === 'monthly' ? String(d.getDate()) : freq === 'weekly' ? String(d.getDay() || 7) : freq === 'yearly' ? first : '';
    const body: Record<string, unknown> = { type, title: v('rc-title'), first_date: first, apply_rules: el<HTMLInputElement>('rc-rules').checked, active: el<HTMLInputElement>('rc-active').checked, notes: el<HTMLTextAreaElement>('rc-notes').value,
      repetitions: [{ type: freq, moment, skip: Math.max(0, parseInt(v('rc-every') || '1', 10) - 1), weekend: parseInt(v('rc-weekend'), 10) }], transactions: txs };
    const mode = v('rc-endmode');
    if (mode === 'date') { if (!v('rc-until')) throw new Error('Pick the end date.'); body.repeat_until = v('rc-until'); }
    if (mode === 'count') { if (!(parseInt(v('rc-count'), 10) > 0)) throw new Error('Enter how many times.'); body.nr_of_repetitions = parseInt(v('rc-count'), 10); }
    await api(f.id ? '/recurrences/' + f.id : '/recurrences', { method: f.id ? 'PUT' : 'POST', body });
    invalidate(); closeDrawer(); toast(f.id ? 'Recurring transaction saved' : 'Recurring transaction created'); route();
  });
}
/* ---------- Make this repeat: the form filled in from a transaction ---------- */
type Repeat = { at: Partial<At<FFRecurrence>>, tags: string[] };
// The same day a month on, and further still until it is ahead of today (the 31st becomes a short month's last day)
export function nextMonthly(date: string, today: string): string {
  const d = parseIso(date);
  for (let n = 1; ; n++) {
    const y = d.getFullYear(), m = d.getMonth() + n, out = isoDate(new Date(y, m, Math.min(d.getDate(), new Date(y, m + 1, 0).getDate())));
    if (out > today) return out;
  }
}
// From the transaction open in the form, or from one in a list (by its id)
async function repeatTx(gid?: string) {
  const g = gid ? S.txMeta[gid]?.g : null;
  if (!gid) collectTx();
  const L = await lists(), f: TxForm | null = gid ? null : S.form, s = f?.splits[0], row = g?.splits[0];
  if (!row && !s) return;
  const type = g ? g.type : f!.type, date = String(g ? g.date : f!.date).slice(0, 10), main = f?.main || '';
  const src = row ? row.source_id : type === 'transfer' ? f!.src : type === 'withdrawal' ? main : '';
  const dst = row ? row.destination_id : type === 'transfer' ? f!.dst : type === 'deposit' ? main : '';
  const currency = L.byId[type === 'deposit' ? dst : src]?.currency || '';
  const transactions: Part[] = g ? g.splits.map(x => ({ description: x.description, amount: String(Math.abs(x.native)), source_id: x.source_id, destination_id: x.destination_id,
    source_name: x.source_name, destination_name: x.destination_name, category_name: x.category, budget_id: x.budget_id, bill_id: x.bill_id, tags: x.tags, currency_code: currency,
    ...(num(x.fa) > 0 && x.fc ? { foreign_amount: String(Math.abs(num(x.fa))), foreign_currency_code: x.fc } : {}) }))
    : f!.splits.map(x => ({ description: x.description, amount: String(num(x.amount)), source_id: src, destination_id: dst,
      source_name: type === 'deposit' ? x.counter : '', destination_name: type === 'withdrawal' ? x.counter : '', category_name: x.category, budget_id: x.budget, bill_id: x.bill,
      tags: x.tags.split(',').map(t => t.trim()).filter(Boolean), currency_code: currency,
      ...(num(x.fa) > 0 && x.fc ? { foreign_amount: String(Math.abs(num(x.fa))), foreign_currency_code: x.fc } : {}) }));
  const at = { type, title: g?.title || f?.title || (row || s!).description, first_date: nextMonthly(date, todayIso()), apply_rules: true, active: true, notes: (row || s!).notes,
    repetitions: [{ type: 'monthly' }], transactions } as Partial<At<FFRecurrence>>;
  S.drawerHero = null;
  recurForm(undefined, undefined, { at, tags: transactions[0].tags || [] });
}
async function deleteRecur(id: string) {
  if (!await confirmBox('Delete this recurring transaction?', 'Transactions it already created stay. It won’t create new ones.')) return;
  await withAuth(async () => { await api('/recurrences/' + id, { method: 'DELETE' }); closeDrawer(); toast('Recurring transaction deleted'); route(); });
}

// The methods markup handlers call (see events.ts), added to App and to its type
const methods = {
  recurForm,
  recurType,
  recurEnds,
  recurPart,
  recurPartOut,
  recurHint,
  recurNow,
  repeatTx,
  saveRecur,
  deleteRecur,
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
