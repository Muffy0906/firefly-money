import { html } from '../core/html';
import { getAll } from '../core/api';
import { arrive } from '../core/arrive';
import { S, fmtDate, fmtDay, money0, num, nowMonth, todayIso } from '../core/base';
import { emptyState } from '../core/dom';
import { inPrimary } from '../core/fx';
import { lists } from '../core/lists';
import { FOCUS_VIEWS } from '../core/router';
import { goalPace } from '../features/pace';
import { type Piggy, normPiggy } from '../pages/piggy';
import { card, cards, delta, head, line, monthsTo, more, none, type Num, numbers, type Row, rows, waitChart } from './parts';
import type { FFPiggyEvent } from '../core/firefly';

/* Piggy banks: what is saved in all of them over the last year, then each goal with how far along it is. */
FOCUS_VIEWS.piggy = async (r, paint) => {
  await lists();
  const all = (await getAll('/piggy-banks')).map(normPiggy), add = { label: 'New piggy bank', click: html`data-onclick="App.piggyForm()"` };
  S.piggyCache = Object.fromEntries(all.map(p => [p.id, p]));
  if (!all.length)
    return paint(html`${head('Piggy banks')}<section class="panel">${
      emptyState('goals', 'No piggy banks yet', 'Set money aside for a goal, like a trip, tuition or an emergency fund, and track how close you are.',
        html`<button class="btn primary" data-onclick="App.piggyForm()">+ New piggy bank</button>`)
      }</section>`);
  // What was put in and taken out: the total on an earlier day is today's, less what has come since
  const movesP = Promise.all(all.map(p => getAll<FFPiggyEvent>('/piggy-banks/' + p.id + '/events')
      .then(ev => ev.map(e => ({ d: String(e.attributes.created_at || e.attributes.date || '').slice(0, 10),
        v: p.cur ? inPrimary(e.attributes.amount, p.cur) : num(e.attributes.amount) })))))
    .then(x => x.flat()).catch(() => []);
  await arrive(r, paint, { put: movesP }, [], ({ put }) => {
  const moves = put || [];
  const t = todayIso(), saved = all.reduce((s, p) => s + p.current, 0), goal = all.reduce((s, p) => s + p.target, 0), on = (d: string) => Math.max(0, saved - moves.filter(m => m.d > d).reduce((s, m) => s + m.v, 0));
  const ms = monthsTo(...nowMonth(), 13), days = ms.map(m => m.end < t ? m.end : t), pts = days.map((d, i) => ({ label: d === t ? 'Now' : ms[i].short, v: on(d), tip: fmtDate(d) + '\nSaved ' + money0(on(d)) }));
  const pace = (p: Piggy) => goalPace(p, t), open = all.filter(p => pace(p).status !== 'done'), done = all.filter(p => pace(p).status === 'done'), need = open.reduce((s, p) => s + pace(p).perMonth, 0), left = open.reduce((s, p) => s + pace(p).left, 0);
  const nums: Num[] = [
    { key: 'saved', label: 'Saved so far', value: money0(saved), count: saved, sub: moves.length ? delta(saved - pts[0].v, a => a + ' over 1 year', false) : 'of ' + money0(goal), chart: moves.length ? line('saved', pts, { label: 'Saved over time' }) : put ? '' : waitChart },
    { key: 'left', label: 'Still to go', value: money0(left), count: left, sub: 'of ' + money0(goal) },
    ...(need >= 1 ? [{ key: 'need', label: 'Needed a month', value: money0(need), count: need, sub: 'to be on time' }] : []),
  ];
  // The ones with a date first, the nearest on top; then the furthest along
  const part = (p: Piggy) => p.target ? Math.min(100, p.current / p.target * 100) : 0;
  open.sort((a, b) => (a.targetDate || '9999').localeCompare(b.targetDate || '9999') || part(b) - part(a));
  const row = (p: Piggy): Row => {
    const g = pace(p);
    return { name: p.name,
      sub: 'of ' + money0(p.target) + (p.targetDate && g.status !== 'done' ? ' by ' + (g.monthsLeft && g.monthsLeft < 10 ? fmtDay : fmtDate)(p.targetDate) : '')
        + (g.status === 'behind' ? ' · ' + money0(g.gap) + ' behind' : g.status === 'late' ? ' · Past due' : ''),
      value: money0(p.current), pct: part(p), tone: g.status === 'done' ? 'good' : g.status === 'behind' || g.status === 'late' ? 'warn' : undefined,
      click: html`data-onclick="App.piggyForm('${p.id}')"`,
      act: html`<button type="button" class="btn small" data-onclick="App.piggyMoney('${p.id}',1)" aria-label="Add money to ${p.name}">Add</button>` };
  };
  paint(html`${head('Piggy banks')}${numbers('piggy', nums)}${cards(card('Goals', html`${open.length ? '' : none('Every goal is reached.')}${rows(open.map(row), { two: true, add })}${done.length ? more('Reached · ' + done.length, rows(done.map(row), { two: true })) : ''}`))}`);
  });
};
