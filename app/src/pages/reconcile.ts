import { html, htmlList } from '../core/html';
import { api, eachLimited, getAll } from '../core/api';
import { withAuth } from '../core/auth';
import { App, S, el, fmtDay, moneyIn, num, todayIso } from '../core/base';
import { confirmBox, head, toast, backLink } from '../core/dom';
import { keepTx, nativeFor, normGroup } from '../core/feed';
import { addDays } from '../core/helpers';
import { type Account, isCard, isLiab, lists, normAccount } from '../core/lists';
import { VIEWS, route } from '../core/router';
import { saveParts } from '../core/save';
import { newTx } from '../features/txform';
import { kpi } from '../core/ui';
import type { FFAccount, FFGroup, One } from '../core/firefly';

/* ================= Reconcile ================= */
type RecRow = { gid: string, jid: string, date: string, desc: string, amt: number, rec: boolean };
// The statement being reconciled (S.rec): the account, its rows, and the journal ids ticked off so far
export type Rec = { a: Account, rows: RecRow[], startBal: number, owed: boolean, start: string, end: string, checked: Set<string>, diff?: number | null };
// One account against its statement, so everything here is in the account's own currency, never converted
const recMoney = (v: number) => moneyIn(v, S.rec ? S.rec.a.currency : '');
VIEWS.reconcile = async (r, paint) => {
  if (!r.id) { location.replace('#/accounts'); return; }      // no account in the address: back to the list, not an error screen
  await lists();
  const a = normAccount((await api<One<FFAccount>>('/accounts/' + r.id)).data);
  const end = r.q.end || todayIso(), start = r.q.start || end.slice(0, 8) + '01';
  const [before, txs] = await Promise.all([
    api<One<FFAccount>>('/accounts/' + r.id, { params: { date: addDays(start, -1) } }),
    getAll<FFGroup>('/accounts/' + r.id + '/transactions', { start, end, type: 'all' }),      // earlier adjustments and an opening balance too: they are in the balance
  ]);
  const owed = isCard(a) || isLiab(a);
  const rows: RecRow[] = [];
  txs.map(g => keepTx(normGroup(g))).forEach(g => g.splits.forEach(s => {
    if (s.source_id !== a.id && s.destination_id !== a.id) return;
    rows.push({ gid: g.id, jid: s.jid, date: s.date, desc: s.description, amt: s.source_id === a.id ? -nativeFor(s, a.currency) : nativeFor(s, a.currency), rec: s.reconciled });
  }));
  rows.sort((x, y) => String(x.date).localeCompare(String(y.date)));
  if (!paint.live) return;
  S.rec = { a, rows, startBal: num(before.data.attributes.current_balance), owed, start, end, checked: new Set(rows.filter(x => x.rec).map(x => x.jid)) };
  const fig = recFigures(r.q.balance || '');      // in the page itself: it may still be sliding in, with no boxes to fill yet
  paint(html`${backLink('#/account/' + a.id, a.name)}${
    head('Reconcile ' + a.name, 'Tick what’s on your statement', '')
    }<section class="panel" style="margin-bottom:var(--card-gap)"><div class="grid2 rc-fields"><label>Statement start<input type="date" id="rc-start" value="${
    start}" data-onchange="App.recDates()"></label><label>Statement end<input type="date" id="rc-end" value="${
    end}" data-onchange="App.recDates()"></label><label>${
    owed ? 'Statement balance owed' : 'Statement ending balance'}<input type="number" step="0.01" id="rc-bal" value="${
    r.q.balance || ''}" data-oninput="App.recCalc()" placeholder="From your statement"></label></div><div class="kpis" id="rc-kpis" style="margin:4px 0 0">${
    fig.kpis}</div><div id="rc-actions" style="display:flex;gap:12px;flex-wrap:wrap;margin-top:16px">${
    fig.actions}</div></section><section class="panel flush">${
    rows.length ? html`<table class="tbl"><thead><tr><th class="sel"><input type="checkbox" data-onchange="App.recAll(this.checked)" aria-label="Tick all"></th><th>Date</th><th>Description</th><th class="r">Amount</th></tr></thead><tbody>${
      htmlList(rows.map(x => html`<tr data-ctx="tx:${x.gid}"><td class="sel"><input type="checkbox" data-rec="${x.jid}" aria-label="Tick ${x.desc || 'transaction'}"${
        S.rec!.checked.has(x.jid) ? ' checked' : ''}${
        x.rec ? html` disabled title="Already reconciled"` : ''} data-onchange="App.recTick(this)"></td><td class="date">${
        fmtDay(x.date)}</td><td class="desc">${x.desc}${x.rec ? html` <span class="chip good" data-ui>Reconciled</span>` : ''}</td><td class="amt${
        x.amt < 0 ? '' : ' pos'}">${x.amt > 0 ? '+' : ''}${recMoney(x.amt)}</td></tr>`))
      }</tbody></table>`
      : html`<div class="center-empty">No transactions in this period.</div>`}</section>`);
};
// The figures and buttons for what is ticked and the statement's balance as typed
function recFigures(typed: string) {
  const R = S.rec!;
  const disp = (v: number) => R.owed ? -v : v;
  const cleared = R.startBal + R.rows.filter(x => R.checked.has(x.jid)).reduce((s, x) => s + x.amt, 0);
  const raw = typed.trim(), stmt = raw === '' ? null : (R.owed ? -num(raw) : num(raw));
  const diff = stmt === null ? null : Math.round((stmt - cleared) * 100) / 100;
  const newly = R.rows.filter(x => R.checked.has(x.jid) && !x.rec).length;
  R.diff = diff;
  return {
    kpis: html`${kpi(html`Balance before ${fmtDay(R.start)}`, recMoney(disp(R.startBal)), null)}${kpi('Ticked balance', recMoney(disp(cleared)), null)}${kpi('Difference', diff === null ? '—' : diff === 0 ? 'Balanced ✓' : recMoney(disp(diff)), null, diff === null ? '' : diff === 0 ? 'pos' : 'neg')}`,
    actions: html`<button class="btn primary" data-onclick="App.recFinish()"${newly ? '' : ' disabled'}>Mark ${newly} as reconciled</button>${diff ? html`<button class="btn" data-onclick="App.recAdjust()">Add a ${recMoney(Math.abs(diff))} adjustment</button>` : ''}`,
  };
}
function recCalc() {
  if (!S.rec) return;
  const fig = recFigures(el<HTMLInputElement>('rc-bal').value);
  el('rc-kpis').innerHTML = String(fig.kpis); el('rc-actions').innerHTML = String(fig.actions);
}
function recTick(cb: HTMLInputElement) { cb.checked ? S.rec!.checked.add(cb.dataset.rec!) : S.rec!.checked.delete(cb.dataset.rec!); recCalc(); }
function recAll(on: boolean) { document.querySelectorAll<HTMLInputElement>('input[data-rec]:not(:disabled)').forEach(cb => { cb.checked = on; on ? S.rec!.checked.add(cb.dataset.rec!) : S.rec!.checked.delete(cb.dataset.rec!); }); recCalc(); }
function recDates() { location.hash = '#/reconcile/' + S.rec!.a.id + '?start=' + el<HTMLInputElement>('rc-start').value + '&end=' + el<HTMLInputElement>('rc-end').value + (el<HTMLInputElement>('rc-bal').value ? '&balance=' + encodeURIComponent(el<HTMLInputElement>('rc-bal').value) : ''); }
async function recFinish() {
  const R = S.rec!, todo: { gid: string, jid: string }[] = R.rows.filter(x => R.checked.has(x.jid) && !x.rec);
  if (R.diff && !await confirmBox('The difference isn’t zero', 'You can still mark the ticked transactions as reconciled, but the account won’t match the statement yet.', 'Mark anyway')) return;
  await withAuth(async () => {
    // one request per transaction, so parts of the same one aren't saved over each other
    const jids = new Set(todo.map(x => x.jid)), gids = [...new Set(todo.map(x => x.gid))];
    let n = 0;
    await eachLimited(gids, 4, async gid => {
      const g = await saveParts(gid, s => jids.has(s.jid) ? { reconciled: true } : null);
      n += g ? g.splits.filter(s => jids.has(s.jid)).length : 0;
    });
    toast(n + ' transaction' + (n === 1 ? '' : 's') + ' reconciled'); route();
  });
}
// Firefly has a type of its own for this, which corrects the balance without counting as spending or income. It takes the
// account alone (Firefly adds the other side), and asset accounts only: a loan's difference is an ordinary entry.
async function recAdjust() {
  const R = S.rec!, d = R.diff; if (!d) return;
  const entry = { amount: String(Math.abs(d)), description: 'Reconciliation adjustment', date: R.end };
  if (isLiab(R.a)) { await lists(); return newTx({ ...entry, type: d > 0 ? 'deposit' : 'withdrawal', account: R.a.id }); }
  if (!await confirmBox('Add a ' + recMoney(Math.abs(d)) + ' adjustment?', 'It corrects the balance on ' + fmtDay(R.end) + '. It doesn’t count as spending or income.', 'Add adjustment')) return;
  await withAuth(async () => {
    await api('/transactions', { method: 'POST', body: { transactions: [{ ...entry, type: 'reconciliation', reconciled: true, [d > 0 ? 'destination_id' : 'source_id']: R.a.id }] } });
    toast('Adjustment added'); route();
  });
}

// The methods markup handlers call (see events.ts), added to App and to its type
const methods = {
  recCalc,
  recTick,
  recAll,
  recDates,
  recFinish,
  recAdjust,
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
