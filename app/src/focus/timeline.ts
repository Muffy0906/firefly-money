import { html } from '../core/html';
import { App, fmtD, money0 } from '../core/base';
import { FOCUS_VIEWS, route } from '../core/router';
import { timelineMonths } from '../pages/timeline';
import { arrow, card, cards, delta, head, line, none, type Num, numbers, type Row, rows } from './parts';

/* Timeline: net worth month by month, how far one usually moves it, then each month in a line with what stood out in it. */
const STEP = 12;
let shown = STEP;       // how many months are listed (kept, so coming back draws as many again)
type Mo = Awaited<ReturnType<typeof timelineMonths>>['ms'][0];
const move = (mo: Mo) => mo.nw.net - mo.before.net, year = (mo: Mo) => fmtD(new Date(mo.y, mo.m, 15), { month: 'short', year: 'numeric' });
FOCUS_VIEWS.timeline = async (r, paint) => {
  const { ms, all } = await timelineMonths(shown);
  if (!ms.length) return paint(html`${head('Timeline')}<section class="panel">${none('Nothing here yet.')}</section>`);
  const now = ms[0], old = ms[ms.length - 1],
    pts = [...ms].reverse().map((mo, i) => ({ label: i === ms.length - 1 ? 'Now' : ms.length > 13 ? year(mo)
        : fmtD(new Date(mo.y, mo.m, 15), { month: 'short' }),
      v: mo.nw.net, tip: mo.label + '\nNet worth ' + money0(mo.nw.net), go: 'month:' + mo.y + ':' + mo.m }));
  // How far a month usually moves it, and the one that moved it the most (this one isn't over yet)
  const over = ms.filter(mo => !mo.soFar), usual = over.reduce((s, mo) => s + move(mo), 0) / (over.length || 1), best = over.reduce<Mo | null>((b, mo) => !b || move(mo) > move(b) ? mo : b, null);
  const plus = (v: number) => (v > 0 ? '+' : '') + money0(v);
  const nums: Num[] = [
    { key: 'net', label: 'Net worth', value: money0(now.nw.net), count: now.nw.net, bad: now.nw.net < 0, sub: delta(now.nw.net - old.before.net, a => a + ' over ' + ms.length + (ms.length === 1 ? ' month' : ' months'), false), chart: line('time', pts, { label: 'Net worth over time' }) },
    ...(over.length > 1 ? [{ key: 'usual', label: 'Usual month', value: plus(usual), bad: usual < 0 }] : []),
    ...(best && move(best) >= 1 ? [{ key: 'best', label: 'Best month', value: plus(move(best)), sub: year(best) }] : []),
  ];
  const row = (mo: Mo): Row => {
    const d = move(mo), up = d > 0;
    return { name: mo.label, sub: mo.moments.map(x => x.text).join(' · '), note: Math.abs(d) >= 1 ? html`${arrow(up, !up, true)}${money0(Math.abs(d))}` : '', value: money0(mo.nw.net), click: html`data-onclick="App.nwOpen(${mo.y},${mo.m})"` };
  };
  paint(html`${head('Timeline')}${numbers('timeline', nums)}${cards(card('Month by month', rows(ms.map(row), { two: true, ...(all ? {} : { add: { label: 'Older months', plus: false, click: html`data-onclick="App.focusOlder()"` } }) })))}`);
};
function focusOlder() { shown += STEP; route(); }

// The methods markup handlers call (see events.ts), added to App and to its type
const methods = { focusOlder };
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
