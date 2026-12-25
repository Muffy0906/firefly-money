import { html } from '../core/html';
import { money0, moneyIn } from '../core/base';
import { emptyState } from '../core/dom';
import { type Account, isLiab, lists } from '../core/lists';
import { FOCUS_VIEWS } from '../core/router';
import { loanPlan, monthLabel } from '../pages/loans';
import { card, cards, head, line, more, type Num, numbers, type Row, rows } from './parts';

/* Loan planner: what is owed and how it falls to nothing, then each loan with when it ends. The plan is the one set on the
   usual page (whose turn is next, extra money); only the extra is changed here. */
FOCUS_VIEWS.loans = async (r, paint) => {
  const L = await lists(), { hist, plan, model, base, sim } = await loanPlan(L), clear = L.own.filter(a => isLiab(a) && a.debt <= 0);
  if (!model.length)
    return paint(html`${head('Loan planner')}<section class="panel">${
      emptyState('goals', 'No loans', 'Nothing is owed. A loan or debt you add shows here with the month it will be paid off.',
        html`<button class="btn primary" data-onclick="App.accountForm(null,'liability')">+ New account</button>`)
      }</section>${
      clear.length ? cards(card('Paid off', rows(clear.map(done)))) : ''}`);
  const owed = model.reduce((s, l) => s + l.debt, 0), extra = plan.strategy === 'now' ? 0 : +plan.extra || 0, pay = model.reduce((s, l) => s + l.pay, 0) + extra;
  // Month by month until all of it is gone (ten years at most)
  const n = Math.min(sim.totals.length, 121), pts = sim.totals.slice(0, n).map((v, i) => ({ label: i ? monthLabel(i) : 'Now', v, tip: monthLabel(i) + '\nOwed ' + money0(v) }));
  const sooner = base.months && sim.months && base.months > sim.months ? base.months - sim.months : 0;
  const nums: Num[] = [
    { key: 'owed', label: 'Owed', value: money0(owed), count: owed, sub: pay ? money0(pay) + ' a month going in' : '', chart: line('owed', pts, { label: 'What is left to pay', zero: true, ahead: true }) },
    { key: 'free', label: 'Debt-free', value: sim.months === null ? 'Not yet' : monthLabel(sim.months),
      sub: sim.months === null ? 'Some loans have no payment' : sooner ? sooner + (sooner === 1 ? ' month' : ' months') + ' sooner than now'
        : 'in ' + sim.months + (sim.months === 1 ? ' month' : ' months') },
    { key: 'interest', label: 'Interest to pay', value: money0(sim.interest), count: sim.interest },
  ];
  const row = (l: typeof sim.loans[0]): Row => {
    const a = L.byId[l.id], h = hist[l.id] || {};
    return { name: l.name,
      sub: (l.paidOff === null ? 'Not being paid' : 'Paid off in ' + monthLabel(l.paidOff)) + (l.pay ? ' · ' + money0(l.pay) + ' a month' : '')
        + (a && a.nat ? ' · ' + moneyIn(a.nat.debt, a.currency) : ''),
      value: money0(l.debt), pct: h.pct == null ? undefined : h.pct, tone: 'good', href: '#/account/' + l.id };
  };
  const foot = plan.strategy === 'now' ? '' : html`<label class="fm-in">Extra each month on top<input class="inline num" type="number" inputmode="decimal" min="0" step="25" value="${+plan.extra || 0}" data-onchange="App.loanSet('extra', this.value)"></label>`;
  paint(html`${head('Loan planner')}${numbers('loans', nums, { foot })}${cards(card('Your loans', html`${rows([...sim.loans].sort((a, b) => (a.paidOff ?? 9999) - (b.paidOff ?? 9999)).map(row), { two: true })}${clear.length ? more('Paid off · ' + clear.length, rows(clear.map(done))) : ''}`))}`);
};
const done = (a: Account): Row => ({ name: a.name, value: money0(0), href: '#/account/' + a.id, off: true });
