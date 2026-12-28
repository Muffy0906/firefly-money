import { type Html, html, htmlList } from '../core/html';
import { getAll } from '../core/api';
import { absDiff, App, arr, fmtD, fmtDate, fmtDay, fmtNum, isoDate, money, money0, parseIso, sumDiff, todayIso } from '../core/base';
import { head, toast } from '../core/dom';
import { catColor, nameAvatar, normGroup } from '../core/feed';
import { catColors } from '../features/catcolors';
import { buzz } from '../core/haptics';
import { addDays, daysBetween } from '../core/helpers';
import { isAsset, isLiab, lists, normAccount } from '../core/lists';
import { VIEWS, parseHash } from '../core/router';
import { workHours } from '../core/worklens';
import { insight, refundsIn } from '../features/refunds';

/* ================= Year in Money =================
   A year told as a story, one full-screen card at a time, like Instagram's: what came in and went out, how much of a
   workday paid for your spending, your top category and places, your biggest month and purchase, days you spent
   nothing, and how far your net worth moved. Use the arrow buttons (or tap the right side, or swipe left) for the next card, the left side for
   the one before; hold to pause. #/year shows this year so far, #/year?y=2025 another. */
export type YearSplit = { date: string, amount: number, payee: string, description: string };
// Taking cash out of an account is money set aside to spend, not something bought: Firefly pays it to the "(cash)" account
export const isCashOut = (s: { destination_type?: string, destination_name?: string }) => /cash/i.test(s.destination_type || '') || /^\(?cash\)?$/i.test((s.destination_name || '').trim());
// Net worth on a day: assets minus debts (Firefly keeps liabilities as negative balances), of the accounts that count towards it
async function netOn(date: string) {
  const [as, ls] = await Promise.all([getAll('/accounts', { type: 'asset', date }), getAll('/accounts', { type: 'liabilities', date })]);
  const byId = new Map([...as, ...ls].map(a => [String(a.id), normAccount(a)]));
  return [...byId.values()].filter(a => a.active && a.netWorth && (isAsset(a) || isLiab(a))).reduce((s, a) => s + a.balance, 0);
}
const WEEKDAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
// The numbers the story tells that come from the purchases themselves (start and end: the days the year covers). Money that came
// back is taken off the place it was spent at, so these agree with Reports
export function yearStats(splits: YearSplit[], start: string, end: string, back: { payee: string, amount: number }[] = []) {
  const byPayee = new Map<string, { name: string, n: number, v: number }>(), byDay = new Map<string, number>(), byWd = Array(7).fill(0);
  for (const s of splits) {
    const k = s.payee.trim().toLowerCase(), p = byPayee.get(k) || { name: s.payee.trim(), n: 0, v: 0 };
    p.n++; p.v += s.amount; byPayee.set(k, p);
    const d = s.date.slice(0, 10); byDay.set(d, (byDay.get(d) || 0) + s.amount);
    byWd[parseIso(d).getDay()] += s.amount;
  }
  back.forEach(b => { const p = byPayee.get(b.payee.trim().toLowerCase()); if (p) p.v -= b.amount; });
  const places = [...byPayee.values()].filter(p => p.name);
  const often = [...places].sort((a, b) => b.n - a.n || b.v - a.v)[0] || null;
  const top = [...places].filter(p => p.v > 0).sort((a, b) => b.v - a.v).slice(0, 5);
  const biggest = splits.reduce<YearSplit | null>((b, s) => !b || s.amount > b.amount ? s : b, null);
  // Days without a single purchase, and the longest run of them
  let free = 0, run = 0, best = 0, bestEnd = '';
  for (let d = start, i = 0; d <= end && i < 400; d = addDays(d, 1), i++) {
    if (byDay.has(d)) { run = 0; continue; }
    free++; run++; if (run > best) { best = run; bestEnd = d; }
  }
  const wd = byWd.indexOf(Math.max(...byWd));
  return { count: splits.length, often, top, biggest, free, streak: best, streakEnd: bestEnd, weekday: splits.length ? WEEKDAYS[wd] : '', days: daysBetween(start, end) + 1 };
}

// A number that counts up when its card comes on screen (see play below)
const count = (v: number, fmt: 'money' | 'int' | 'pct' = 'money') => html`<span class="st-count num" data-v="${v}" data-f="${fmt}">${fmt === 'money' ? money0(v) : fmt === 'pct' ? Math.round(v) + '%' : fmtNum(v)}</span>`;
const card = (name: string, body: Html) => html`<section class="st-card st-${name}">${body}</section>`;
const line = (i: number, body: unknown, cls = '') => html`<div class="st-in ${cls}" style="--d:${i}">${body}</div>`;

// the story's own buttons: close, pause, back and on
const STORY_X = html`<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13"/></svg>`;
const STORY_PAUSE = html`<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="4" y="3" width="3" height="10" rx="1"/><rect x="9" y="3" width="3" height="10" rx="1"/></svg>`;
const storyArrow = (d: string) => html`<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
VIEWS.year = async (r, paint) => {
  await lists();
  const t = todayIso(), thisY = +t.slice(0, 4), y = Math.min(thisY, Math.max(1990, +r.q.y || thisY));
  const start = y + '-01-01', yearEnd = y + '-12-31', end = yearEnd < t ? yearEnd : t, done = end === yearEnd;
  const months = [...Array(12)].map((_, i) => ({ i, start: y + '-' + String(i + 1).padStart(2, '0') + '-01', end: isoDate(new Date(y, i + 1, 0, 12)) }))
    .map(m => ({ ...m, end: m.end > end ? end : m.end })).filter(m => m.start <= end);
  const rs = refundsIn(start, end), p = { start, end };
  const [inc, exp, cats, noCat, spends, perMonth, nwStart, nwEnd] = await Promise.all([
    insight('/insight/income/total', p, rs), insight('/insight/expense/total', p, rs),
    insight('/insight/expense/category', p, rs), insight('/insight/expense/no-category', p, rs),
    getAll('/transactions', { start, end, type: 'withdrawal' }),
    Promise.all(months.map(m => insight('/insight/expense/total', m, rs).then(sumDiff))),
    netOn(addDays(start, -1)).catch(() => null), netOn(end).catch(() => null), catColors(),      // (without these there is no net worth card)
  ]);
  const earned = sumDiff(inc), spent = sumDiff(exp), kept = earned - spent;
  // Purchases only: cash taken out still counts in what you spent, but isn't a purchase, a place or a day you bought something
  const out = spends.map(normGroup).flatMap(g => g.splits.filter(s => s.type === 'withdrawal'));
  const cashOut = out.filter(isCashOut).reduce((a, s) => a + s.amount, 0);
  const splits: YearSplit[] = out.filter(s => !isCashOut(s)).map(s => ({ date: s.date, amount: s.amount, payee: s.destination_name || s.description, description: s.description }));
  const st = yearStats(splits, start, end, await rs);
  const catRows = arr(cats).map(x => ({ name: x.name as string, v: absDiff(x) })).concat(sumDiff(noCat) ? [{ name: 'Uncategorized', v: sumDiff(noCat) }] : [])
    .filter(x => x.v > 0).sort((a, b) => b.v - a.v);
  const span = done ? 'the whole year' : fmtDay(start) + ' – ' + fmtDay(end);

  const cards: Html[] = [];
  const nav = html`<div class="st-years">${y > 1990 ? html`<a class="st-yr" href="#/year?y=${y - 1}">‹ ${y - 1}</a>` : ''}${y < thisY ? html`<a class="st-yr" href="#/year?y=${y + 1}">${y + 1} ›</a>` : ''}</div>`;
  cards.push(card('intro', html`${line(0, html`<div class="st-kick">Year in Money</div>`)}${line(1, html`<h1 class="st-big">${y}</h1>`)}${
    line(2, html`<p class="st-p">${done ? 'Your year, told in a few cards.' : 'Your year so far, ' + span + '.'}</p>`)}${
    line(3, html`<p class="st-hint">Tap to begin</p>`)}${line(4, nav)}`));
  if (!splits.length && !earned) {
    cards.push(card('none', html`${line(0, html`<h2 class="st-h">Nothing here yet</h2>`)}${line(1, html`<p class="st-p">There are no transactions in ${y}. Try another year.</p>`)}${line(2, nav)}`));
  } else {
    if (earned || spent)
      cards.push(card('inout', html`${line(0, html`<div class="st-kick">In and out</div>`)}${
        earned ? line(1, html`<p class="st-p">You earned</p><div class="st-num">${count(earned)}</div>`) : ''}${
        line(2, html`<p class="st-p">and spent</p><div class="st-num">${count(spent)}</div>`)}${
        earned ? line(3, html`<p class="st-p">${
          kept >= 0 ? html`You kept <strong>${count(kept / earned * 100, 'pct')}</strong> of it: ${money0(kept)}.`
            : html`That’s ${money0(-kept)} more than came in.`
          }</p>`) : ''
        }${
        cashOut > 0 ? line(4, html`<p class="st-p" style="font-size:.8em;opacity:.7">Includes ${money0(cashOut)} taken out as cash.</p>`) : ''}`));
    if (earned > 0 && spent > 0) {
      const day = workHours() / 5, share = Math.min(1, spent / earned), hrs = share * day;
      const worked = workHours() * st.days / 7, paid = share * worked;
      cards.push(card('work', html`${line(0, html`<div class="st-kick">Your workday</div>`)}${
        line(1, html`<p class="st-p">Of every ${Math.round(day * 10) / 10}-hour workday,</p><div class="st-num">${
          count(Math.round(hrs * 10) / 10, 'int')}<small> hours</small></div><p class="st-p">${
          share >= 1 ? 'and more went to what you bought.' : 'went to what you bought.'}</p>`)
        }${
        line(2, html`<div class="st-day" style="--p:${(share * 100).toFixed(1)}%"><i></i></div>`)}${
        line(3, html`<p class="st-p">That’s about <strong>${fmtNum(paid)} ${fmtNum(paid) === '1' ? 'hour' : 'hours'}</strong> of work, at ${workHours()} a week.</p>`)}`));
    }
    if (catRows.length) {
      const c0 = catRows[0], max = c0.v;
      cards.push(card('cat', html`${line(0, html`<div class="st-kick">Top category</div>`)}${
        line(1, html`<h2 class="st-h" data-ctx="category:${c0.name}">${c0.name}</h2><div class="st-num">${count(c0.v)}</div><p class="st-p">${
          Math.round(c0.v / spent * 100)}% of everything you spent</p>`)
        }${
        line(2, html`<div class="st-bars">${
          htmlList(catRows.slice(0, 5).map((c, i) => html`<div class="st-bar" data-ctx="category:${c.name}" style="--w:${(c.v / max * 100).toFixed(1)}%;--j:${i};--cat:${catColor(c.name)}"><span>${
            c.name}</span><b class="num">${money0(c.v)}</b></div>`))
          }</div>`)
        }`));
    }
    if (st.often)
      cards.push(card('places', html`${line(0, html`<div class="st-kick">Your places</div>`)}${
        line(1, html`<p class="st-p">You went to</p><h2 class="st-h" data-ctx="payee:${st.often.name}">${st.often.name}</h2><div class="st-num">${
          count(st.often.n, 'int')}<small> times</small></div><p class="st-p">${money0(st.often.v)} in all</p>`)
        }${
        line(2, html`<div class="st-list">${
          htmlList(st.top.map(p => html`<div class="st-row" data-ctx="payee:${p.name}">${nameAvatar(p.name, 'sm')}<span>${p.name}</span><b class="num">${money0(p.v)}</b></div>`))}</div>`)
        }`));
    const full = perMonth.map((v, i) => ({ v, i })).filter(m => m.v > 0);
    if (full.length >= 2) {
      const hi = full.reduce((a, b) => b.v > a.v ? b : a), done12 = full.filter(m => months[m.i].end < end || done), lo = done12.length >= 2 ? done12.reduce((a, b) => b.v < a.v ? b : a) : null;
      const name = (i: number) => fmtD(new Date(y, i, 1), { month: 'long' }), max = hi.v;
      cards.push(card('month', html`${line(0, html`<div class="st-kick">Month by month</div>`)}${
        line(1, html`<h2 class="st-h" data-ctx="month:${y}:${hi.i}">${name(hi.i)}</h2><p class="st-p">was your biggest month: ${money0(hi.v)}</p>`)}${
        line(2, html`<div class="st-months">${
          htmlList([...Array(12)].map((_, i) => {
            const v = perMonth[i] || 0;
            return html`<div class="${i === hi.i ? 'hi' : ''}${i >= perMonth.length ? ' fut' : ''}" data-ctx="month:${y}:${i}" style="--v:${(v / max * 100).toFixed(1)}%;--j:${
              i}"><i></i><span>${name(i)[0]}</span></div>`;
          }))
          }</div>`)
        }${
        lo && lo.i !== hi.i ? line(3, html`<p class="st-p">The calmest was ${name(lo.i)}, at ${money0(lo.v)}.</p>`) : ''}`));
    }
    if (st.biggest)
      cards.push(card('biggest',
        html`${line(0, html`<div class="st-kick">Biggest purchase</div>`)}${
          line(1, html`<div class="st-num">${count(st.biggest.amount)}</div><h2 class="st-h" data-ctx="payee:${st.biggest.payee}">${st.biggest.description}</h2><p class="st-p">${
            st.biggest.payee !== st.biggest.description ? st.biggest.payee + ', ' : ''}${fmtDate(st.biggest.date)}</p>`)
          }${
          st.count > 1 ? line(2, html`<p class="st-p">One of ${fmtNum(st.count)} purchases, ${money((spent - cashOut) / Math.max(1, st.count))} on average.</p>`) : ''}`));
    if (st.count)
      cards.push(card('off', html`${line(0, html`<div class="st-kick">Days off</div>`)}${
        line(1, html`<div class="st-num">${count(st.free, 'int')}</div><p class="st-p">days you didn’t buy a thing</p>`)}${
        st.streak >= 2 ? line(2, html`<p class="st-p">Your longest run was <strong>${st.streak} days</strong>, up to ${fmtDay(st.streakEnd)}.</p>`) : ''}${
        st.weekday ? line(3, html`<p class="st-p">You spend the most on <strong>${st.weekday}</strong>.</p>`) : ''}`));
    if (nwStart != null && nwEnd != null && (nwStart || nwEnd)) {
      const d = nwEnd - nwStart;
      cards.push(card('net', html`${line(0, html`<div class="st-kick">Net worth</div>`)}${
        line(1, html`<p class="st-p">${d >= 0 ? 'Up' : 'Down'}</p><div class="st-num">${d >= 0 ? '+' : '−'}${count(Math.abs(d))}</div>`)}${
        line(2, html`<p class="st-p">from ${money0(nwStart)} on Jan 1 to ${money0(nwEnd)}${done ? ' at the end of the year' : ' today'}.</p>`)}`));
    }
  }
  cards.push(card('end', html`${line(0, html`<div class="st-kick">${done ? 'That was' : 'So far'}</div>`)}${line(1, html`<h1 class="st-big">${y}</h1>`)}${
    line(2, html`<div class="st-btns"><button type="button" class="btn" data-onclick="App.yearShare()">Share</button><button type="button" class="btn" data-onclick="App.yearPlay(0)">Watch again</button><button type="button" class="btn primary" data-onclick="App.yearClose()">Done</button></div>`)
    }${
    line(3, nav)}`));
  SHARE = [y + ' in Money' + (done ? '' : ' (so far)'), earned ? 'Earned ' + money0(earned) + ', spent ' + money0(spent) + (earned > 0 ? ', kept ' + Math.round(kept / earned * 100) + '%' : '') : 'Spent ' + money0(spent),
    catRows[0] ? 'Top category: ' + catRows[0].name : '', st.often ? 'Most visited: ' + st.often.name + ' (' + st.often.n + ' times)' : '', st.count ? st.free + (st.free === 1 ? ' no-spend day' : ' no-spend days') : ''].filter(Boolean).join('\n');
  // On desktop it is a page like its neighbours: title row and the Reports tab strip (the phone story covers both)
  paint(html`${
    head('Year in Money', done ? 'Your whole year.' : 'Your year so far, ' + span + '.',
      html`<button type="button" class="btn" data-onclick="App.yearShare()">Share</button>`)
    }<div class="story" id="story" aria-label="${
    y} in Money"><div class="st-prog">${
    htmlList(cards.map(() => html`<i><b></b></i>`))
    }</div><button type="button" class="st-x" aria-label="Close" data-onclick="App.yearClose()">${
    STORY_X}</button><button type="button" class="st-x st-pp" aria-label="Pause" aria-pressed="false" data-onclick="App.yearPause(this)">${
    STORY_PAUSE}</button><div class="st-nav"><button type="button" class="st-x st-prev" aria-label="Previous card" data-onclick="App.yearStep(-1)">${
    storyArrow('M10 3L5 8l5 5')}</button><button type="button" class="st-x st-next" aria-label="Next card" data-onclick="App.yearStep(1)">${
    storyArrow('M6 3l5 5-5 5')}</button></div><div class="st-deck" tabindex="-1">${
    htmlList(cards)}</div></div>`);
  play(0);
  const sy = story(); if (sy && !board()) { sy.tabIndex = -1; sy.focus({ preventScroll: true }); }     // a screen reader lands in the story
};

/* ---------- Playing the story ---------- */
let at = 0, SHARE = '', timer: ReturnType<typeof setTimeout> | undefined, raf = 0;
const STEP = 6500, still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const story = () => document.getElementById('story');
const autoplay = (s: HTMLElement) => !still() && !s.classList.contains('manual');
// A desktop-sized window shows every card at once on one page; phones tell them one at a time
const BOARD = '(min-width: 901px)', board = () => matchMedia(BOARD).matches;
// The Pause button: stops the cards advancing by themselves (and starts them again), for anyone who reads slowly or can't hold the deck
function yearPause(b: HTMLElement) {
  const s = story(); if (!s) return;
  const on = !s.classList.toggle('manual') ? false : true;
  pause(on); b.setAttribute('aria-pressed', String(on)); b.setAttribute('aria-label', on ? 'Play' : 'Pause');
  b.innerHTML = on ? '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M5 3l8 5-8 5z"/></svg>' : '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="4" y="3" width="3" height="10" rx="1"/><rect x="9" y="3" width="3" height="10" rx="1"/></svg>';
}
function play(i: number) {
  const s = story(); if (!s) return;
  const cs = s.querySelectorAll<HTMLElement>('.st-card'), bars = s.querySelectorAll<HTMLElement>('.st-prog i');
  // only the phone story is a dialog over the app
  s.setAttribute('role', board() ? 'region' : 'dialog');
  if (board()) s.removeAttribute('aria-modal'); else s.setAttribute('aria-modal', 'true');
  if (board()) {
    clearTimeout(timer); s.classList.remove('paused');
    cs.forEach(c => { c.classList.add('on'); c.classList.remove('past'); });
    countUp(cs);
    return;
  }
  at = Math.max(0, Math.min(cs.length - 1, i));
  cs.forEach((c, k) => { c.classList.toggle('on', k === at); c.classList.toggle('past', k < at); });
  bars.forEach((b, k) => { b.className = k < at ? 'done' : k === at ? 'run' : ''; });
  s.classList.remove('paused');
  countUp([cs[at]]);
  clearTimeout(timer);
  if (at < cs.length - 1) { if (autoplay(s)) timer = setTimeout(() => play(at + 1), STEP); }     // with reduced motion, or after Pause, the cards wait for you
  else bars[at].className = 'done';
}
function countUp(cards: Iterable<HTMLElement>) {
  cancelAnimationFrame(raf);
  const ns = [...cards].flatMap(c => [...c.querySelectorAll<HTMLElement>('.st-count')]); if (!ns.length || still()) return;
  const t0 = performance.now() + 250, fmt = (n: HTMLElement, v: number) => n.dataset.f === 'money' ? money0(v) : n.dataset.f === 'pct' ? Math.round(v) + '%' : (n.dataset.f === 'int' && +n.dataset.v! % 1 ? v.toFixed(1) : fmtNum(v));
  const tick = (now: number) => {
    const k = Math.min(1, Math.max(0, (now - t0) / 900)), e = 1 - Math.pow(1 - k, 3);
    ns.forEach(n => { n.textContent = fmt(n, +n.dataset.v! * e); });
    if (k < 1) raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
}
function pause(on: boolean) {
  const s = story(); if (!s) return;
  s.classList.toggle('paused', on);
  if (on) clearTimeout(timer);
  else { const n = s.querySelectorAll('.st-card').length; if (at < n - 1 && autoplay(s)) timer = setTimeout(() => play(at + 1), STEP / 2); }
}
// Tap, swipe and hold, on the deck (not its buttons and links)
let down: { x: number, y: number, t: number } | null = null;
document.addEventListener('pointerdown', e => {
  const t = e.target as HTMLElement; if (board() || !t.closest || !t.closest('#story .st-deck') || t.closest('a, button')) return;
  down = { x: e.clientX, y: e.clientY, t: Date.now() }; pause(true);
});
document.addEventListener('pointerup', e => {
  if (!down || !story()) { down = null; return; }
  const dx = e.clientX - down.x, dy = e.clientY - down.y, held = Date.now() - down.t; down = null;
  if (dy > 90 && Math.abs(dy) > Math.abs(dx)) return yearClose();                  // pull down to close
  if (Math.abs(dx) > 50) { buzz(5); return play(at + (dx < 0 ? 1 : -1)); }
  if (held > 350) return pause(false);                                                // a hold only paused
  buzz(5); play(at + (e.clientX < innerWidth * 0.3 ? -1 : 1));
});
document.addEventListener('pointercancel', () => { if (down) { down = null; pause(false); } });
document.addEventListener('keydown', e => {
  if (!story() || board()) return;                              // the desktop page has nothing to step through or close
  if (e.key === 'Escape') yearClose();
  if (e.key === 'ArrowRight' || (e.key === ' ' && !(e.target as Element).closest('button, a, input'))) { e.preventDefault(); play(at + 1); }   // Space still presses Close and Share
  if (e.key === 'ArrowLeft') { e.preventDefault(); play(at - 1); }
});
matchMedia?.(BOARD).addEventListener?.('change', () => { if (story()) play(0); });
document.addEventListener('visibilitychange', () => { if (story()) pause(document.hidden); });
addEventListener('hashchange', () => { if (parseHash().name !== 'year') { clearTimeout(timer); cancelAnimationFrame(raf); } });
// Back to the page you came from, or the Overview when the story was opened straight from a link
function yearClose() { clearTimeout(timer); if ((history.state && history.state.n || 0) > 1) history.back(); else location.hash = '#/'; }
function yearPlay(i: number) { play(i); }
function yearStep(d: number) { buzz(5); play(at + d); }
async function yearShare() {
  try {
    if (navigator.share) { await navigator.share({ title: SHARE.split('\n')[0], text: SHARE }); return; }
    await navigator.clipboard.writeText(SHARE); toast('Copied your year');
  } catch (e) { /* closed the share sheet */ }
}

// The methods markup handlers call (see events.ts), added to App and to its type
const methods = { yearClose, yearPause, yearPlay, yearShare, yearStep };
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
