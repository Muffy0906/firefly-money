import { anomaly, quantile } from './predict';
import { DATA, PAGES, getAll } from '../core/api';
import { money0, monthOf, monthRange, nowMonth, parseIso, S, todayIso } from '../core/base';
import { type Group, normGroup, payeeOf } from '../core/feed';
import { LS, addDays, daysBetween } from '../core/helpers';

/* ================= Unusual charges and merchant trends =================
   Unusual charges, over the last 30 days: a charge repeated within a day (unless that merchant does that routinely),
   a charge far above that merchant's usual (median/MAD, see predict.ts; its category when the merchant is too new to
   have a usual), and a large charge from a merchant never seen before. To do lists them and the Overview counts them.
   They read six months of spending (one request, fetched when asked, kept in memory for the session only while Firefly
   answers: a failed request gives nothing, never an older copy).
   Trends, for Reports: which merchants rose and fell most in a month, against the same days of the three months before. */
export interface Charge { id: string, date: string, key: string, payee: string, payeeId: string, cat: string, amount: number }
export type FlagKind = 'duplicate' | 'spike' | 'new-large';
export interface Flag { kind: FlagKind, charge: Charge, typical: number, why: string }
export interface Mover { key: string, payee: string, payeeId: string, now: number, base: number, delta: number }

export const WINDOW_DAYS = 30;
const SPIKE_MIN_GAP = 25, SPIKE_RATIO = 2, CAT_RATIO = 3, CAT_MIN_GAP = 50, NEW_LARGE = 100, TREND_GAP = 30, MIN_HISTORY_DAYS = 60;

export function chargesOf(groups: Group[]): Charge[] {
  return groups.filter(g => g.type === 'withdrawal' && g.total > 0).map(g => {
    const p = payeeOf(g), id = g.splits.length === 1 ? g.splits[0].destination_id : '';
    return { id: g.id, date: String(g.date).slice(0, 10), key: id ? 'a' + id : 'n' + String(p.name).trim().toLowerCase(), payee: String(p.name), payeeId: id,
      cat: g.splits.find(s => s.category)?.category || '', amount: g.total };
  });
}

// The same charges with refunds (and one-offs, when they're left out) taken off the payee they came from, for adding up by merchant
export function lessRefundCharges(cs: Charge[], rs: { jid: string, date: string, payee: string, category: string, amount: number, back?: boolean }[]): Charge[] {
  const keys = new Map(cs.map(c => [c.payee.trim().toLowerCase(), c]));
  return [...cs, ...rs.filter(r => !r.back).flatMap(r => { const c = keys.get(r.payee.trim().toLowerCase()); return c ? [{ ...c, id: 'refund-' + r.jid, date: r.date, cat: r.category, amount: -r.amount }] : []; })];
}

const cents = (x: number) => Math.round(x * 100);
const by = <T>(xs: T[], f: (x: T) => string) => { const m = new Map<string, T[]>(); xs.forEach(x => { const k = f(x), a = m.get(k); if (a) a.push(x); else m.set(k, [x]); }); return m; };
const usd = (x: number) => money0(x);

export function findUnusual(charges: Charge[], today: string): Flag[] {
  const since = addDays(today, -WINDOW_DAYS + 1), flags: Flag[] = [], seen = new Set<string>();
  const old = charges.filter(c => c.date < since), recent = charges.filter(c => c.date >= since && c.date <= today);
  const oldByKey = by(old, c => c.key), oldByCat = by(old.filter(c => c.cat), c => c.cat);
  const add = (kind: FlagKind, charge: Charge, typical: number, why: string) => { if (!seen.has(charge.id)) { seen.add(charge.id); flags.push({ kind, charge, typical, why }); } };

  // Repeated: same merchant, same amount, within a day. Skipped when the merchant has done that before (two coffees).
  const twice = (xs: Charge[]) => xs.some((a, i) => xs.some((b, j) => i < j && cents(a.amount) === cents(b.amount) && Math.abs(daysBetween(a.date, b.date)) <= 1));
  by(recent, c => c.key + '|' + cents(c.amount)).forEach(xs => {
    if (xs.length < 2 || twice((oldByKey.get(xs[0].key) || []).filter(o => cents(o.amount) === cents(xs[0].amount)))) return;
    const s = [...xs].sort((a, b) => a.date.localeCompare(b.date));
    for (let i = 1; i < s.length; i++) if (Math.abs(daysBetween(s[i - 1].date, s[i].date)) <= 1) add('duplicate', s[i], s[i].amount, 'Charged twice: ' + usd(s[i].amount) + ' again within a day');
  });

  // Far above the merchant's usual; a merchant with under four past charges is judged against its category instead
  const all = old.map(c => c.amount), p95 = all.length >= 20 ? quantile(all, .95) : Infinity;
  const hasHistory = old.length > 0 && daysBetween(old.reduce((m, c) => c.date < m ? c.date : m, today), since) >= MIN_HISTORY_DAYS;
  recent.forEach(c => {
    const mine = (oldByKey.get(c.key) || []).map(o => o.amount);
    if (mine.length >= 4) {
      const a = anomaly(mine, c.amount);
      if (a.flag === 'high' && c.amount >= a.median * SPIKE_RATIO && c.amount - a.median >= SPIKE_MIN_GAP) add('spike', c, a.median, usd(c.amount) + ' at ' + c.payee + ', usually about ' + usd(a.median));
    } else if (!mine.length) {
      if (hasHistory && c.amount >= NEW_LARGE && c.amount >= p95) add('new-large', c, 0, usd(c.amount) + ' at a payee you haven’t paid before');
    }
    if (mine.length < 4 && c.cat) {
      const cat = (oldByCat.get(c.cat) || []).map(o => o.amount), a = anomaly(cat, c.amount, { min: 8 });
      if (a.flag === 'high' && c.amount >= a.median * CAT_RATIO && c.amount - a.median >= CAT_MIN_GAP) add('spike', c, a.median, usd(c.amount) + ' in ' + c.cat + ', usually about ' + usd(a.median) + ' each');
    }
  });
  return flags.sort((a, b) => (b.charge.amount - b.typical) - (a.charge.amount - a.typical));
}

// The month `today` is in, up to that day, against the same days of the three months before, or against all of them once it is
// over (a month with no charges at all counts as zero)
export function trends(charges: Charge[], today: string) {
  const [y, m] = monthOf(parseIso(today)), cur = monthRange(y, m), n = daysBetween(cur.start, today);
  const past = [1, 2, 3].map(i => { const r = monthRange(y, m - i), e = addDays(r.start, n); return { start: r.start, end: today < cur.end && e < r.end ? e : r.end }; });
  const names = new Map<string, Charge>(), now = new Map<string, number>(), base = new Map<string, number>(), before = new Set<string>();
  charges.forEach(c => {
    names.set(c.key, c);
    if (c.date >= cur.start && c.date <= today) now.set(c.key, (now.get(c.key) || 0) + c.amount);
    else if (c.date < cur.start) before.add(c.key);
    past.forEach(w => { if (c.date >= w.start && c.date <= w.end) base.set(c.key, (base.get(c.key) || 0) + c.amount / 3); });
  });
  const mover = (k: string): Mover => { const c = names.get(k)!, a = now.get(k) || 0, b = base.get(k) || 0; return { key: k, payee: c.payee, payeeId: c.payeeId, now: a, base: b, delta: a - b }; };
  const old = [...before].map(mover);
  const risers = old.filter(x => x.delta >= TREND_GAP && x.now >= x.base * 1.5).sort((a, b) => b.delta - a.delta);
  const fallers = old.filter(x => -x.delta >= TREND_GAP && x.now <= x.base * .5).sort((a, b) => a.delta - b.delta);
  return { risers: risers.slice(0, 5), fallers: fallers.slice(0, 5) };
}

// The ones you haven't said are fine. Those are kept by transaction, with your other settings, so they stay off on every device
const fine = () => (LS.get('oddOk', []) as unknown[]).map(String);
export const stillOdd = (flags: Flag[]) => { const ok = new Set(fine()); return flags.filter(f => !ok.has(f.charge.id)); };
export function setFine(ids: string[], on: boolean) {
  LS.set('oddOk', on ? [...new Set([...fine(), ...ids])].slice(-200) : fine().filter(id => !ids.includes(id)));
  PAGES.forEach(p => { p.stale = true; });      // the Overview counts them too
}

// Six months of spending, up to today. One request shared by the Overview and To do; dropped on any failure.
let memo: { key: string, p: Promise<Flag[]> } | null = null;
export function loadUnusual(): Promise<Flag[]> {
  const today = todayIso(), key = today + ':' + S.dirtyAt + ':' + DATA.rev;
  if (memo && memo.key === key) return memo.p;
  const [y, m] = nowMonth(), start = monthRange(y, m - 5).start;
  const p = getAll('/transactions', { type: 'withdrawal', start, end: today }).then(raw => findUnusual(chargesOf(raw.map(normGroup)), today));
  memo = { key, p };
  p.catch(() => { if (memo && memo.p === p) memo = null; });
  return p;
}
