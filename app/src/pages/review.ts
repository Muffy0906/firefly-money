import { type Html, html, htmlList, joinHtml } from '../core/html';
import { AuthError, api, eachLimited, getAll } from '../core/api';
import { showLogin, withAuth } from '../core/auth';
import { App, S, el, fmtDay, fmtDays, money, moneyIn, todayIso } from '../core/base';
import { baseWindow } from '../core/data/base';
import { confirmBox, head, opt, toast } from '../core/dom';
import { type Past, type RawGroup, other } from '../core/filing';
import { type Group, type Split, avatarHtml, catDot, fxEq, keepTx, nameAvatar, normGroup, payeeOf, signed, signedNative } from '../core/feed';
import { buzz } from '../core/haptics';
import { LS, addDays, daysBetween, lookedAt } from '../core/helpers';
import { invalidate, lists } from '../core/lists';
import { type Paint, VIEWS, parseHash, route } from '../core/router';
import { saveParts } from '../core/save';
import { t as tr } from '../core/spanish';
import { doneState } from '../core/ui';
import { copyFile } from '../features/attachments';
import { type FilingNow, filing } from '../features/filing';
import { catColors } from '../features/catcolors';
import { pickCategory } from '../features/picker';
import { wantedStores } from '../features/stores';
import { type Answer, type Bunch, type Found, type Item, answered, filedOf, label, newOnes, outdated, pastOf, span, toCheck, todoOf } from '../features/todo';
import { doneBar } from '../features/txform';
import { type Flag, loadUnusual, setFine, stillOdd } from '../features/unusual';
import { suggestStores } from '../features/map';
import type { FFAttachment, FFGroup } from '../core/firefly';

/* ================= To do =================
   Everything that still needs you, in one list: charges that look wrong (features/unusual.ts), what was filed for you or is
   ready to be (core/filing.ts), transfers that came in as two, and one question per payee (features/todo.ts). Two folded
   lists can be skipped: new ones that already have a category, and purchases to pin to a store. */

/* ---------- New ones, until you've looked at them ----------
   Firefly has no "reviewed" flag, so these are the transactions added (created_at) after the moment you last cleared the
   list (reviewedAt), minus the ones dealt with one by one since (reviewed; what you add yourself goes there too). Both
   follow you between devices. The first time, it starts two weeks back. */
const LOOKBACK = 60;
type Raw = Found & FFGroup;      // as Firefly sends it (core/filing.ts only names the fields it looks at)
const at = (g: RawGroup | FFGroup) => Date.parse((g.attributes || {}).created_at!) || 0;
export function reviewQueue<G extends FFGroup>(raw: G[], reviewedAt: string, done: string[]) {
  // Times come with different offsets (Firefly's own, and this device's), so compare them as moments
  const skip = new Set(done), mark = Date.parse(reviewedAt) || 0;
  return raw.filter(g => at(g) > mark && !skip.has(String(g.id))).sort((a, b) => at(b) - at(a));
}
const since = () => LS.get('reviewedAt', '') || addDays(todayIso(), -14) + 'T00:00:00';

/* ---------- Transfers to match ----------
   Two banks' imports often record one move as two transactions: money leaving one of your accounts as an expense and
   arriving in another as income. A pair with the same amount within 4 days is offered as one transfer. */
export type XferPair = { id: string, out: Group, in: Group, amount: number };
export function matchTransfers(groups: Group[], own: Set<string>, skip: Set<string>) {
  const one = (g: Group) => g.splits.length === 1 && !g.splits[0].cur ? g.splits[0] : null;      // not foreign-currency ones: their amounts here are converted, and the transfer made from a pair is written to Firefly
  const outs = groups.filter(g => g.type === 'withdrawal' && one(g) && own.has(one(g)!.source_id) && !own.has(one(g)!.destination_id));
  const ins = groups.filter(g => g.type === 'deposit' && one(g) && own.has(one(g)!.destination_id) && !own.has(one(g)!.source_id));
  const used = new Set<string>(), out: XferPair[] = [];
  outs.sort((a, b) => a.date.localeCompare(b.date)).forEach(o => {
    const so = one(o)!, d = String(so.date).slice(0, 10);
    const best = ins.filter(i => !used.has(i.id) && one(i)!.destination_id !== so.source_id && Math.abs(one(i)!.amount - so.amount) < .005 && !skip.has(o.id + ':' + i.id))
      .map(i => ({ i, gap: Math.abs(daysBetween(d, String(one(i)!.date).slice(0, 10))) })).filter(x => x.gap <= 4).sort((a, b) => a.gap - b.gap)[0];
    if (best) { used.add(best.i.id); out.push({ id: o.id + ':' + best.i.id, out: o, in: best.i, amount: so.amount }); }
  });
  return out;
}
function pairsPanel(pairs: XferPair[]) {
  if (!pairs.length) return '';
  return html`<section class="panel" id="tdPairs"><div class="panel-head"><h2>Transfers to match</h2><span class="neutral">${
    pairs.length
    } found</span></div><p class="lead">These look like one move between your accounts, imported as an expense and an income. Make each one a transfer so it isn’t counted as spending.</p><div class="td-list">${
    htmlList(pairs.map(p => {
      const a = p.out.splits[0], b = p.in.splits[0];
      return html`<div class="td-row xfer-pair" data-id="${p.id}"><div class="td-who"><span class="txt"><span class="desc">${
        a.source_name} → ${b.destination_name}</span><span class="sub-s desc">${
        fmtDay(a.date)} “${a.description}” · ${fmtDay(b.date)} “${b.description}”</span></span><span class="num">${
        money(p.amount)}</span></div><div class="td-act"><button type="button" class="btn small primary" data-onclick="App.mergeTransfer('${
        p.id}')">Make a transfer</button><button type="button" class="btn small ghost" data-onclick="App.skipPair('${p.id}')">Not a pair</button></div></div>`;
    }))
    }</div></section>`;
}
async function mergeTransfer(id: string) {
  const p = M?.pairs.find(x => x.id === id); if (!p || !T) return;
  const a = p.out.splits[0], b = p.in.splits[0];
  // A transfer of the same amount between the same two accounts that day may already be there (Firefly isn't asked: this is what was just loaded)
  const have = T.moves.map(normGroup).some(g => g.splits.some(x => x.source_id === a.source_id && x.destination_id === b.destination_id && Math.abs(x.amount - p.amount) < 0.005 && String(x.date).slice(0, 10) === String(a.date).slice(0, 10)));
  if (!await confirmBox(have ? 'A transfer like this exists' : 'Make this one transfer?',
      (have ? 'There is already a transfer of ' + money(p.amount) + ' between these accounts on ' + fmtDay(a.date) + '. ' : '') + 'Money adds a transfer of '
        + money(p.amount) + ' from ' + a.source_name + ' to ' + b.destination_name + ' on ' + fmtDay(a.date) + ', then deletes the two separate transactions.',
      have ? 'Make it anyway' : 'Make a transfer'))
    return;
  await withAuth(async () => {
    const files = (await Promise.all([p.out.id, p.in.id].map(g => getAll<FFAttachment>('/transactions/' + g + '/attachments')))).flat();
    const tx: Record<string, unknown> = { type: 'transfer', date: String(a.date).slice(0, 10), amount: String(p.amount), description: a.description || b.description, source_id: a.source_id, destination_id: b.destination_id };
    if (a.category) tx.category_name = a.category;
    if (a.tags.length || b.tags.length) tx.tags = [...new Set([...a.tags, ...b.tags])];
    if (a.notes || b.notes) tx.notes = [a.notes, b.notes].filter(Boolean).join('\n');
    const res = await api('/transactions', { method: 'POST', body: { apply_rules: false, fire_webhooks: true, error_if_duplicate_hash: false, transactions: [tx] } });
    const made = String(res?.data?.id || ''), undo = () => api('/transactions/' + made, { method: 'DELETE' });
    // Their files go along, before anything is deleted. If one can't be copied, the two stay as they were
    try { for (const f of files) await copyFile(String(res.data.attributes.transactions![0].transaction_journal_id), f); }
    catch (e) { await undo().catch(() => {}); invalidate(); throw e instanceof AuthError ? e : new Error('Couldn’t copy the attached files, so nothing was changed. ' + (e as Error).message); }
    lookedAt([made]);
    App.softDeleteTx([p.out.id, p.in.id], { said: 'Transfer made', undo }); repaint();
  });
}
function skipPair(id: string) { LS.set('xferSkip', [...new Set([...LS.get('xferSkip', []), id])].slice(-200)); repaint(); }

/* ---------- Unusual charges: a second look, until you say they're fine ---------- */
function oddPanel(odd: Flag[]) {
  if (!odd.length) return '';
  const row = ({ charge: c, why }: Flag) => html`<div class="td-row td-odd" data-id="odd:${
    c.id}"><button type="button" class="td-who review-main" data-onclick="App.editTx('${c.id}')">${nameAvatar(c.payee)}<span class="txt"><span class="desc">${
    c.payee}</span><span class="sub-s">${fmtDay(c.date)} · ${tr(why)}</span></span><span class="num">${
    money(c.amount)}</span></button><div class="td-act"><button type="button" class="btn small" data-onclick="App.oddFine('${
    c.id}')">Looks right</button></div></div>`;
  return html`<section class="panel" id="tdOdd"><div class="panel-head"><h2>${odd.length} unusual charge${s(odd.length)}</h2>${
    odd.length > 1 ? html`<button type="button" class="btn small" data-onclick="App.oddFine()">All look right</button>` : ''
    }</div><p class="lead">From the last 30 days. Tap one to look at it.</p><div class="td-list">${
    htmlList(odd.map(row))}</div></section>`;
}
function oddFine(id?: string) {
  const done = (M?.odd || []).filter(f => !id || f.charge.id === id), ids = done.map(f => f.charge.id); if (!ids.length) return;
  setFine(ids, true); repaint();
  doneBar(done.length === 1 ? done[0].charge.payee + ' looks right' : done.length + ' charges look right', () => { setFine(ids, false); repaint(); });
}

/* ---------- The page ---------- */
// older: how many before `from` have no category (null: not counted yet). buys: a year of purchases, for the stores to pin
type Todo = { money: Raw[], moves: Raw[], odd: Flag[], from: string, older: number | null, buys: Group[], pin: number, filing: FilingNow | null, paint: Paint };
// What it comes down to right now: worked out again after every answer, without asking Firefly
type Model = { past: Past, odd: Flag[], ready: Bunch[], asks: Bunch[], filed: Bunch[], pairs: XferPair[], fresh: Raw[] };
let T: Todo | null = null, M: Model | null = null;
// What you set on the page. Kept while the app is open, so a refresh doesn't undo it.
const off = new Set<string>(), rules = new Set<string>(), buds = new Map<string, string>(), swaps = new Map<string, string>();      // left out of the answer; "make a rule"; a budget you picked; another category for ones ready to file
let later: string[] = [], shown = 20, readyAll = false, filingNow: { done: number, total: number } | null = null, ran = '';
// Answers being saved, or saved a moment ago: a list loaded meanwhile may not have them yet
const saved = new Map<string, Answer & { until: number }>(), cleared = new Set<string>();      // cleared: filed ones whose category you took out again
const FILED_DAYS = 14, STEP = 20, READY = 6;
const dated = (g: RawGroup) => String(g.attributes.transactions[0]?.date || '').slice(0, 10);

VIEWS.review = async (r, paint) => {
  await lists();
  const win = baseWindow(), today = todayIso(), load = (fresh = false) => Promise.all(['withdrawal', 'deposit'].map(type => getAll('/transactions', { type, ...win }, fresh))).then(x => x.flat() as Raw[]);
  const [rows, moves, now, odd] = await Promise.all([load(), getAll('/transactions', { type: 'transfer', start: addDays(today, -LOOKBACK), end: addDays(today, 7) }),
    filing().catch(e => { if (e instanceof AuthError) throw e; return null; }), loadUnusual().catch(() => []), catColors()]);
  let own = rows;
  if (now && outdated(own, now.log.filter(e => !cleared.has(e.j)))) {      // filed since these were loaded
    own = await load(true);
    now.log.forEach(e => { if (outdated(own, [e])) cleared.add(e.j); });
  }
  const buys = own.filter(g => dated(g) >= addDays(today, -365) && g.attributes.transactions[0]?.type === 'withdrawal').map(normGroup);
  const was = T?.from === win.start ? T : null, have = new Set(own.map(g => g.id));
  const t: Todo = { money: [...own, ...(was ? was.money.filter(g => dated(g) < win.start && !have.has(g.id)) : [])],      // older ones you asked for stay in the list
    moves: moves as Raw[], odd, from: win.start, older: was ? was.older : null, buys, pin: wantedStores(buys).reduce((n, w) => n + w.groups.length, 0), filing: now, paint };
  // Forget ticked-off ids that have left the stretch this looks at
  const ids = new Set([...t.money, ...t.moves].map(g => String(g.id))), done: string[] = LS.get('reviewed', []);
  if (done.some(id => !ids.has(id))) LS.set('reviewed', done.filter(id => ids.has(id)));
  if (now && LS.get('filingOn', false) !== now.on) LS.set('filingOn', now.on);
  const m = build(t);
  if (paint.live) { T = t; M = m; }
  paint(draw(t, m));
  if (!paint.live) return;
  if ((document.getElementById('tdStores') as HTMLDetailsElement | null)?.open) void suggestStores(buys, true, false);
  void countOlder(t); void fileNew(t, m);
};
function build(t: Todo): Model {
  const now = Date.now(), over = new Map<string, Answer>();
  for (const [j, a] of saved) if (a.until < now) saved.delete(j); else over.set(j, a);
  const groups = answered(t.money, over).filter(g => !S.pendingDel.has(String(g.id))), recent = groups.filter(g => dated(g) >= addDays(todayIso(), -LOOKBACK));
  const pairs = matchTransfers(recent.map(g => keepTx(normGroup(g))), new Set(S.lists!.own.map(a => a.id)), new Set(LS.get('xferSkip', [])));
  const past = pastOf(groups, todayIso()), log = t.filing?.log || [];
  // Without the list of what was filed there is nothing to undo from, so everything is a question then
  const { ready, asks } = todoOf(groups, past, new Set(pairs.flatMap(p => [p.out.id, p.in.id])), t.filing && new Set([...t.filing.no, ...log.map(e => e.j)]));
  asks.sort((a, b) => later.indexOf(a.key) - later.indexOf(b.key));      // the ones put off go to the end (-1: not put off)
  return { past, odd: stillOdd(t.odd), ready, asks, pairs, filed: filedOf(groups, log, now / 1000 - FILED_DAYS * 86400), fresh: newOnes(reviewQueue([...recent, ...t.moves], since(), LS.get('reviewed', [])), log) };
}
const redraw = () => { if (T?.paint.live && M) T.paint(draw(T, M)); };
const repaint = () => { if (T?.paint.live) { M = build(T); redraw(); } };

/* ---------- Drawing it ---------- */
const s = (n: number) => n === 1 ? '' : 's';
const many = (b: Bunch, n = b.items.length) => n + (b.type === 'deposit' ? ' deposit' : ' purchase') + s(n);
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const partOf = (i: Item): Split => keepTx(normGroup(i.g as Raw)).splits.find(x => x.jid === i.j)!;
const amount = (v: number, type: string, native?: Html | string) => html`<span class="num ${type === 'deposit' ? 'pos' : ''}">${type === 'deposit' ? '+' : ''}${native || money(v)}</span>`;
function sum(xs: Split[], type: string) {
  const v = xs.reduce((n, x) => n + x.amount, 0), cur = xs[0].cur;
  return amount(v, type, cur && xs.every(x => x.cur === cur) ? html`${moneyIn(xs.reduce((n, x) => n + x.native, 0), cur)}${fxEq(v, xs.some(x => x.unconv))}` : undefined);
}
const chosen = (b: Bunch) => b.items.filter(i => !off.has(i.j));
// One payee: who and how much (opens to its transactions), then the answer
function payeeRow(b: Bunch, kind: 'ask' | 'ready' | 'filed', act: Html, more: Html | string = '') {
  const xs = b.items.map(partOf), n = xs.length, k = kind === 'ask' ? chosen(b).length : n, x = xs[0];
  const about = [k < n ? k + ' of ' + many(b) : n > 1 ? many(b) : '', fmtDays(...span(b)),
    n === 1 && !same(x.description, b.name) ? html`<span class="desc">${x.description}</span>` : '',
    n === 1 ? html`<span class="acct">${b.type === 'deposit' ? x.destination_name : x.source_name}</span>` : '', b.split ? 'split before' : '',
    b.names > 1 ? b.names + ' similar names' : ''].filter(Boolean);
  return html`<div class="td-row" data-id="${kind}:${b.key}" data-kind="${kind}" data-q="${b.key}"${n > 1 ? html` data-ctx="payee:${b.name}"` : ''}><details><summary>${
    nameAvatar(b.name)}<span class="txt"><span class="desc">${b.name}</span><span class="sub-s">${joinHtml(about, ' · ')}</span></span>${
    sum(xs, b.type)}</summary><div class="td-in">${
    htmlList(b.items.map((i, at) => {
      const p = xs[at], who = label(i.t), text = b.names > 1 && !same(who, p.description) ? who + ' · ' + p.description : p.description || who;
    return html`<div class="td-tx" data-id="${i.j}">${
      kind === 'ask' ? html`<input type="checkbox" data-q="${i.j}" data-onchange="App.todoTick(this.dataset.q,this.checked)"${
        off.has(i.j) ? '' : ' checked'} aria-label="${fmtDay(p.date)} ${text}">` : ''
      }<span class="sub-s">${
      fmtDay(p.date)}</span><button type="button" class="link desc" data-onclick="App.editTx('${i.g.id}')">${text}</button>${
      amount(p.amount, b.type, p.cur ? moneyIn(p.native, p.cur) : undefined)}</div>`;
  }))
    }${
    more}</div></details><div class="td-act">${act}</div></div>`;
}
function askRow(b: Bunch, past: Past, first: boolean) {
  const offers = past.suggest(b.items[0].t), bud = buds.get(b.key) || '';
  return payeeRow(b, 'ask', html`${
    htmlList(offers.map((o, i) => html`<button type="button" class="btn small${o.seen ? ' seen' : ''}" data-q="${b.key}" data-cat="${
      o.cat}" data-onclick="App.todoPick(this.dataset.q,this.dataset.cat)">${
      first ? html`<span class="neutral kbd-hint">${i + 1}</span>` : ''}<span class="cat">${catDot(o.cat)}${o.cat}</span></button>`))
    }<button type="button" class="btn small ghost" data-q="${
    b.key}" data-onclick="App.todoOther(this,this.dataset.q)">${offers.length ? 'Other…' : 'Pick a category…'}</button>${
    b.split && b.items.length === 1 ? html`<button type="button" class="btn small ghost" data-onclick="App.editTx('${b.items[0].g.id}')">Split…</button>` : ''
    }`,
    html`<div class="td-more">${
      b.split && b.items.length > 1 ? html`<p class="sub-s">You’ve split one of these before. Open a purchase to split it.</p>` : ''}${
      b.type === 'withdrawal' ? html`<label>Budget<select data-q="${b.key}" data-onchange="App.todoBudget(this.dataset.q,this.value)">${
        opt('', 'The usual one', bud)}${opt('0', 'None', bud)}${
        htmlList(S.lists!.budgets.filter(x => x.active).map(x => opt(x.id, x.name, bud)))}</select></label>` : ''
      }<label class="check"><input type="checkbox" data-q="${
      b.key}" data-onchange="App.todoRule(this.dataset.q,this.checked)"${
      rules.has(b.key) ? ' checked' : ''}> Also make a Firefly rule for these</label><button type="button" class="link" data-q="${
      b.key}" data-onclick="App.todoLater(this.dataset.q)">Ask later</button></div>`);
}
const readyRow = (b: Bunch) => payeeRow(b, 'ready',
  html`<button type="button" class="btn small" data-q="${b.key}" data-onclick="App.todoSwap(this,this.dataset.q)" title="Change the category"${
    filingNow ? ' disabled' : ''}><span class="cat">${catDot(swaps.get(b.key) || b.cat)}${swaps.get(b.key) || b.cat}</span><span class="neutral" aria-hidden="true">▾</span></button>`);
const filedRow = (b: Bunch) => payeeRow(b, 'filed', html`<span class="cat">${catDot(b.cat)}${b.cat}</span><button type="button" class="btn small ghost" data-q="${b.key}" data-onclick="App.todoUndo(this.dataset.q)">Undo</button>`);
const autoRow = (f: FilingNow | null) => f
  && html`<label class="set-row td-auto"><span class="set-label"><span>File automatically</span><span class="sub-s" style="display:block">${
    !f.on ? 'When a payee’s last three went to the same category, Money files the next one too. Each one is listed here and can be undone.'
      : f.byServer ? 'Money looks for new ones every few minutes, also while it’s closed.' : 'Money looks for new ones when you open this page.'
    }</span></span><input type="checkbox" class="switch" role="switch" data-onchange="App.todoAuto(this)"${
    f.on ? ' checked' : ''}></label>`;
function newRow(raw: Raw) {
  const g = keepTx(normGroup(raw)), f = g.splits[0], v = signed(g, ''), cats = [...new Set(g.splits.map(x => x.category).filter(Boolean))], name = g.splits.length > 1 ? g.title || f.description : f.description, who = payeeOf(g).name || '';
  return html`<div class="review-row" data-id="${g.id}"><button type="button" class="review-main" data-onclick="App.editTx('${g.id}')">${
    avatarHtml(g)}<span class="txt"><span class="desc">${name}</span><span class="sub-s">${
    fmtDay(g.date)}${same(who, name) ? '' : html` · <span class="payee">${who}</span>`} · ${
    g.type === 'transfer' ? 'Transfer' : html`<span class="cat">${cats.length === 1 ? catDot(cats[0]) : ''}${cats.join(', ')}</span>`}${
    toCheck(raw) ? html` · <span class="chip warn">Check amount</span>` : ''}</span></span><span class="num${v < 0 ? '' : v > 0 ? ' pos' : ' neutral'}">${
    v > 0 ? '+' : ''}${
    g.cur && g.type !== 'transfer' ? html`${moneyIn(Math.abs(signedNative(g)), g.cur)}${fxEq(v, g.unconv)}` : money(g.type === 'transfer' ? g.total : v)
    }</span></button></div>`;
}
function draw(t: Todo, m: Model) {
  const f = t.filing, count = (list: Bunch[]) => list.reduce((n, b) => n + b.items.length, 0), nReady = count(m.ready), nFiled = count(m.filed), more = m.asks.length - shown;
  const sub = [m.odd.length ? m.odd.length + ' unusual' : '', m.asks.length ? m.asks.length + ' question' + s(m.asks.length) : '', nReady ? nReady + ' to file' : '', m.pairs.length ? m.pairs.length + ' transfer' + s(m.pairs.length) : ''].filter(Boolean).join(' · ');
  const names = m.filed.slice(0, 3).map(b => b.name), rest = m.filed.length - names.length;
  const filed = nFiled ? html`<section class="panel" id="tdFiled"><div class="panel-head"><h2>${
    nFiled
    } filed for you</h2><button type="button" class="btn small" data-onclick="App.todoSeen()">Looks right</button></div><details class="td-fold"><summary><span class="sub-s"><span class="name">${
    names.join(', ')}</span>${rest ? ' and ' + rest + ' more' : ''}</span></summary><div class="td-list">${
    htmlList(m.filed.map(filedRow))}</div><p class="sub-s">Undo one and Money won’t file it again.</p></details></section>` : '';
  const ready = nReady ? html`<section class="panel" id="tdReady"><div class="panel-head"><h2>Ready to file</h2><button type="button" class="btn small primary" data-onclick="App.todoFile()"${
    filingNow ? ' disabled' : ''}>${
    filingNow ? 'Filing ' + filingNow.done + ' of ' + filingNow.total + '…' : 'File ' + nReady
    }</button></div><p class="lead">The last three from each of these went to the same category.</p><div class="td-list">${
    htmlList(m.ready.slice(0, readyAll ? undefined : READY).map(readyRow))}</div>${
    readyAll || m.ready.length <= READY ? ''
      : html`<button type="button" class="btn td-show" data-onclick="App.todoReady()">Show ${m.ready.length - READY} more</button>`
    }${
    autoRow(f)}</section>` : '';
  const asks = m.asks.length ? html`<section class="panel" id="tdAsks"><h2>Which category?</h2><p class="lead" id="tdLead">One answer covers the whole row. Open a row to leave some out.</p><div class="td-list">${
    htmlList(m.asks.slice(0, shown).map((b, i) => askRow(b, m.past, !i)))}</div>${
    more > 0 ? html`<button type="button" class="btn td-show" data-onclick="App.todoMore()">Show ${Math.min(more, STEP)} more</button>` : ''
    }<p class="sub-s td-keys"><span class="kbd-hint">Keys: 1–3 answer the first one, S puts it off.</span><span class="swipe-hint">Swipe a row right for its first suggestion, or left to put it off.</span></p></section>`
    : nReady || m.pairs.length || m.odd.length ? '' : html`<section class="panel" id="tdDone">${doneState('All caught up', 'Every transaction has a category.', nFiled ? 32 : 60)}</section>`;
  const older = t.older ? html`<p class="sub-s td-older">${t.older} older purchase${s(t.older)} ha${t.older === 1 ? 's' : 've'} no category either. <button type="button" class="link" data-onclick="App.todoOlder(this)">Add to this list</button></p>` : '';
  const pins = t.pin ? html`<details class="panel td-fold" id="tdStores"><summary><h2>${t.pin} purchase${s(t.pin)} to pin to a store</h2></summary><div id="storeList"></div></details>` : '';
  const fresh = m.fresh.length ? html`<details class="panel td-fold" id="tdNew"${m.fresh.some(toCheck) ? ' open' : ''}><summary><h2>${
    m.fresh.length} new, already with a category</h2></summary><div class="panel-head"><p class="lead">Added since ${
    fmtDay(since().slice(0, 10))
    }, by an import or another app.</p><button type="button" class="btn small" data-onclick="App.reviewAll()">Looks right</button></div><div class="review-list">${
    htmlList(m.fresh.slice(0, 100).map(newRow))}</div></details>` : '';
  return html`${head('To do', sub || 'Nothing left to do')}<div class="todo">${oddPanel(m.odd)}${filed}${ready}${pairsPanel(m.pairs)}${asks}${older}${fresh}${pins}${nReady || !f ? '' : html`<section class="panel" id="tdAuto">${autoRow(f)}</section>`}</div>`;
}

/* ---------- Answering a question ---------- */
const failed = (e: unknown, what: string) => e instanceof AuthError ? showLogin(e.message) : toast(what + (e as Error).message, true);
const find = (list: Bunch[] | undefined, key: string) => list?.find(b => b.key === key);
// Takes the category out again on the page (with the budget that came with it)
const empty = (items: Item[]) => { items.forEach(i => saved.delete(i.j)); if (T) T.money = answered(T.money, new Map(items.map(i => [i.j, { cat: '', bud: i.t.category_name && i.bud ? '' : String(i.t.budget_id || '') }]))); };
// Fills in the category (and the budget) where there is none. Resolves to what it changed, for Undo, and what it couldn't
type Change = { g: string, cat: Set<string>, bud: Set<string> };
async function save(items: Item[], cat: string, budget: (i: Item) => string) {
  const by = new Map<string, Item[]>(), changed: Change[] = [], errors: { items: Item[], e: unknown }[] = [];
  items.forEach(i => { const g = String(i.g.id); by.set(g, [...(by.get(g) || []), i]); });
  await eachLimited([...by], 4, async ([g, list]) => {
    const c: Change = { g, cat: new Set(), bud: new Set() };
    try {
      await saveParts(g, x => {
        const i = list.find(y => y.j === x.jid); if (!i || x.category) return null;
        const b = x.type === 'withdrawal' && !x.budget_id ? budget(i) : '';
        c.cat.add(x.jid); if (b) c.bud.add(x.jid);
        return { category_name: cat, ...(b ? { budget_id: b } : {}) };
      });
      changed.push(c);
    } catch (e) { errors.push({ items: list, e }); }
  });
  return { changed, errors };
}
let queue: Promise<unknown> = Promise.resolve();      // one answer at a time, so quick answers don't crowd Firefly
function answer(b: Bunch, cat: string) {
  const items = chosen(b); if (!items.length) return toast('Tick at least one of them first.');
  const picked = buds.get(b.key), withRule = rules.has(b.key), past = M!.past, budget = (i: Item) => picked === '0' ? '' : picked || past.budgetFor(i.t, cat);
  const mark = (until: number) => items.forEach(i => saved.set(i.j, { cat, bud: String(i.t.budget_id || '') || budget(i), until }));
  // Off the list right away; saving goes on behind it, and what fails comes back
  mark(Infinity); buzz(8); lookedAt(items.map(i => String(i.g.id))); rules.delete(b.key); buds.delete(b.key); b.items.forEach(i => off.delete(i.j));
  const gone = [...document.querySelectorAll<HTMLElement>('.td-row')].find(n => n.dataset.id === 'ask:' + b.key);
  gone?.classList.add('gone'); setTimeout(repaint, gone ? 200 : 0);
  let undone = false;
  const job = queue.then(async () => {
    const { changed, errors } = await save(items, cat, budget), bad = errors.flatMap(x => x.items);
    mark(Date.now() + 60000);
    let rule = '';
    if (bad.length) { if (!changed.length) el('undo').hidden = true; empty(bad); repaint(); failed(errors[0].e, 'Couldn’t save ' + (bad.length === 1 ? 'one of them: ' : bad.length + ' of them: ')); }
    else if (withRule && !undone) try { rule = await makeRule(b, cat, items.map(budget).find(Boolean) || ''); } catch (e) { failed(e, 'Saved, but the rule couldn’t be made: '); }
    return { changed, rule };
  });
  queue = job;
  const text = cat + ' · ' + many(b, items.length);
  if (!doneBar(text, async () => {
    undone = true; const { changed, rule } = await job;
    try {
      await eachLimited(changed, 4, c => saveParts(c.g, x => c.cat.has(x.jid) && same(x.category, cat) ? { category_name: '', ...(c.bud.has(x.jid) ? { budget_id: '0' } : {}) } : null));
      if (rule) await api('/rules/' + rule, { method: 'DELETE' });
      empty(items); repaint(); toast('Put back');
    } catch (e) { failed(e, 'Couldn’t undo: '); invalidate(); if (parseHash().name === 'review') route({ quiet: true }); }
  })) toast(text);
}
async function makeRule(b: Bunch, cat: string, bud: string): Promise<string> {
  const title = '5. Inbox rules', have = (await getAll('/rule-groups')).find(x => x.attributes.title === title)
    || (await api('/rule-groups', { method: 'POST', body: { title, description: 'Made in Money, from To do. Runs after your other groups.', active: true } })).data;
  // One payee by its name, look-alikes by how their names start, and cash or Venmo by what the description says
  const side = b.type === 'deposit' ? 'source_account' : 'destination_account', first = b.items[0].t, who = other(first), start = b.name.toLowerCase();
  const by = who.anyone || !who.name.toLowerCase().startsWith(start) ? { type: 'description_contains', value: b.name } : b.names > 1 ? { type: side + '_starts', value: b.name } : { type: side + '_is', value: who.name };
  const budget = S.lists!.budgets.find(x => x.id === bud)?.name, list = (xs: { type: string, value: string }[]) => xs.map(x => ({ ...x, active: true, stop_processing: false }));
  const res = await api('/rules', { method: 'POST', body: { title: b.name + ' → ' + cat, rule_group_id: String(have.id), trigger: 'store-journal', strict: true, stop_processing: false, active: true,
    triggers: list([by, { type: 'transaction_type', value: b.type }]), actions: list([{ type: 'set_category', value: cat }, ...(budget ? [{ type: 'set_budget', value: budget }] : [])]) } });
  return String(res?.data?.id || '');
}
function todoPick(key: string, cat: string) { const b = find(M?.asks, key); if (b) answer(b, cat); }
// A category you make here is there for the next question too (the lists are only read again on another page)
const named = (cat: string, created: boolean) => { if (created) S.lists!.categories.push({ id: '', name: cat, notes: '' }); return cat; };
function todoOther(node: HTMLElement, key: string) { pickCategory(node, '', (cat, created) => todoPick(key, named(cat, created))); }
function todoTick(j: string, on: boolean) { if (on) off.delete(j); else off.add(j); redraw(); }
function todoBudget(key: string, id: string) { if (id) buds.set(key, id); else buds.delete(key); }
function todoRule(key: string, on: boolean) { if (on) rules.add(key); else rules.delete(key); }
function todoMore() { shown += STEP; redraw(); }
function todoReady() { readyAll = true; redraw(); }
function todoLater(key: string) { later = [...later.filter(k => k !== key), key]; repaint(); }

/* ---------- Filing by habit ---------- */
const took = (f: FilingNow, js: string[]) => { const mine = new Set(js); for (const e of f.log) if (mine.has(e.j)) saved.set(e.j, { cat: e.c, bud: e.b, until: Date.now() + 60000 }); };
async function todoFile() {
  if (!T || !M || filingNow) return;
  const { ready, past } = M, list = ready.flatMap(b => b.items.map(i => { const c = swaps.get(b.key) || b.cat; return { g: String(i.g.id), j: i.j, c, b: c === b.cat ? i.bud : past.budgetFor(i.t, c) }; })); if (!list.length) return;
  filingNow = { done: 0, total: list.length }; redraw();
  let n = 0;
  try {
    for (let i = 0; i < list.length; i += STEP) {
      const now = list.slice(i, i + STEP), f = await filing({ file: now });
      n += f.filed || 0; took(f, now.map(x => x.j)); if (T) T.filing = f;
      filingNow.done += now.length; repaint();
    }
    buzz(8);
  } catch (e) { failed(e, n ? n + ' of ' + list.length + ' filed, then it stopped: ' : 'Couldn’t file them: '); }
  filingNow = null; swaps.clear(); repaint();
  if (n < list.length && parseHash().name === 'review') { invalidate(); route({ quiet: true }); }      // some weren't as shown here any more: draw what's there now
}
// Switched on, and something came in that the server hasn't got to yet
async function fileNew(t: Todo, m: Model) {
  const from = Date.parse(t.filing?.since || '') || 0, js = t.filing?.on ? m.ready.flatMap(b => b.items).filter(i => at(i.g) >= from).map(i => i.j) : [];
  if (!js.length || ran === js.join()) return;
  ran = js.join();      // once: what it leaves is up to you
  try { const f = await filing({ run: true }); took(f, js); if (T) T.filing = f; if (f.filed) repaint(); } catch (e) { if (e instanceof AuthError) showLogin(e.message); }
}
async function todoAuto(box: HTMLInputElement) {
  const on = box.checked;
  try { const f = await filing({ on }); if (T) T.filing = f; LS.set('filingOn', on); } catch (e) { box.checked = !on; failed(e, 'Couldn’t change that: '); }
  redraw();
}
async function todoUndo(key: string) {
  const b = find(M?.filed, key); if (!b) return;
  try { const f = await filing({ undo: b.items.map(i => i.j) }); if (T) T.filing = f; empty(b.items); toast('Put back'); } catch (e) { failed(e, 'Couldn’t undo: '); }
  repaint();
}
async function todoSeen() {
  const log = T?.filing?.log || [], ids = (M?.filed || []).flatMap(b => b.items.map(i => String(i.g.id))); if (!log.length) return;
  try { const f = await filing({ seen: Math.max(...log.map(e => e.t)) }); if (T) T.filing = f; lookedAt(ids); } catch (e) { failed(e, 'Couldn’t clear them: '); }
  repaint();
}
function todoSwap(node: HTMLElement, key: string) { const b = find(M?.ready, key); if (b) pickCategory(node, swaps.get(key) || b.cat, (cat, created) => { swaps.set(key, named(cat, created)); redraw(); }); }

/* ---------- Ones from before the past year or so ---------- */
const olderQuery = (from: string, rest: string) => { const query = 'has_no_category:true date_before:' + addDays(from, -1) + rest; return { query, search: query }; };
async function countOlder(t: Todo) {
  if (t.older != null) return;
  try { const r = await api('/search/transactions', { params: { ...olderQuery(t.from, ' transaction_type:withdrawal'), limit: 1, page: 1 } }); t.older = r?.meta?.pagination?.total || 0; if (T === t && t.older) redraw(); } catch (e) { /* only a hint */ }
}
async function todoOlder(btn: HTMLButtonElement) {
  const t = T; if (!t) return;
  btn.disabled = true; btn.textContent = 'Loading…';
  try {
    const have = new Set(t.money.map(g => g.id)), found = (await getAll('/search/transactions', olderQuery(t.from, ' -transaction_type:transfer'))).filter(g => !have.has(g.id));
    t.money = [...t.money, ...found.map(g => ({ ...g, part: !!g.attributes.group_title }) as Raw)]; t.older = 0;
  } catch (e) { btn.disabled = false; btn.textContent = 'Add to this list'; failed(e, 'Couldn’t load them: '); }
  repaint();
}

// "Looks right" for the new ones: everything loaded here has been looked at, what comes in later hasn't
function reviewAll() {
  if (!T) return;
  LS.set('reviewedAt', new Date([...T.money, ...T.moves].reduce((max, g) => Math.max(max, at(g)), Date.parse(since()) || 0)).toISOString()); LS.set('reviewed', []); repaint();
}

/* ---------- Without the buttons: keys on a computer, a swipe on a phone ---------- */
document.addEventListener('keydown', e => {
  if (parseHash().name !== 'review' || !M?.asks.length || e.metaKey || e.ctrlKey || e.altKey || !T?.paint.live) return;
  if (el('drawer').classList.contains('open') || !el('palette').hidden || !el('pickpop').hidden || el<HTMLDialogElement>('confirm').open) return;
  if (/^(INPUT|SELECT|TEXTAREA)$/.test((e.target as HTMLElement).tagName) && (e.target as HTMLInputElement).type !== 'checkbox') return;
  const b = M.asks[0], c = /^[123]$/.test(e.key) ? M.past.suggest(b.items[0].t)[+e.key - 1]?.cat : '';
  if (c) { e.preventDefault(); answer(b, c); } else if (e.key === 's' || e.key === 'S') { e.preventDefault(); todoLater(b.key); }
});
export const SWIPE_PX = 90;
export function swipeAction(dx: number, dy: number): 'accept' | 'skip' | '' {
  if (Math.abs(dx) < SWIPE_PX || Math.abs(dy) > Math.abs(dx) * .6) return '';
  return dx > 0 ? 'accept' : 'skip';
}
// Drag a question sideways. Not from the screen edges (the back swipe) or a field, so it never meets the sheet drag or scrolling.
(function swipeRow() {
  if (!('ontouchstart' in window)) return;
  let row: HTMLElement | null = null, x0 = 0, y0 = 0, dx = 0, dy = 0, dir = 0;
  const reset = () => { if (row) { row.style.transform = ''; row.style.transition = ''; row.removeAttribute('data-sw'); } row = null; };
  document.addEventListener('touchstart', e => {
    row = null;
    const t = e.target as HTMLElement, n = t.closest<HTMLElement>('.td-row[data-kind=ask]'), x = e.touches[0].clientX;
    if (!n || e.touches.length > 1 || t.closest('input, select, .td-in') || x < 24 || x > innerWidth - 24 || el('drawer').classList.contains('open')) return;
    row = n; x0 = x; y0 = e.touches[0].clientY; dx = dy = dir = 0;
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (!row || dir === 2) return;
    dx = e.touches[0].clientX - x0; dy = e.touches[0].clientY - y0;
    if (!dir) { if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return; dir = Math.abs(dy) > Math.abs(dx) ? 2 : 1; if (dir === 2) { reset(); return; } row.style.transition = 'none'; }
    row.style.transform = 'translateX(' + dx.toFixed(1) + 'px)';
    const a = swipeAction(dx, dy);
    if (a && (a === 'skip' || row.querySelector('.seen'))) row.setAttribute('data-sw', a); else row.removeAttribute('data-sw');      // nothing to accept without a suggestion
  }, { passive: true });
  document.addEventListener('touchend', () => {
    if (!row) return;
    const a = dir === 1 ? swipeAction(dx, dy) : '', key = row.dataset.q!, cat = row.querySelector<HTMLElement>('.seen')?.dataset.cat;      // only one that comes from this payee or a similar one
    reset();
    if (a === 'accept') { if (cat) todoPick(key, cat); else toast('No suggestion yet. Pick a category.'); } else if (a === 'skip') todoLater(key);
  });
  document.addEventListener('touchcancel', reset);
})();
// The stores are looked up when their list is opened
document.addEventListener('toggle', e => { const d = e.target as HTMLDetailsElement; if (d.id === 'tdStores' && d.open && T) void suggestStores(T.buys, true, false); }, true);

// The methods markup handlers call (see events.ts), added to App and to its type
const methods = {
  reviewAll,
  mergeTransfer,
  skipPair,
  oddFine,
  todoPick,
  todoOther,
  todoTick,
  todoBudget,
  todoRule,
  todoMore,
  todoReady,
  todoLater,
  todoFile,
  todoAuto,
  todoUndo,
  todoSeen,
  todoSwap,
  todoOlder,
};
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
