import { html, htmlList } from '../core/html';
import { fmtDay, money0, todayIso } from '../core/base';
import { opt } from '../core/dom';
import { LS } from '../core/helpers';
import { FOCUS_VIEWS } from '../core/router';
import { t } from '../core/spanish';
import { eventCtx, fcHorizon, forecastModel, horizonText, logForecast } from '../pages/forecast';
import { card, cards, head, none, numbers, type Row, rows } from './parts';
import { balanceLine, when } from './data';

/* Forecast: the balance day by day to the end of the range, how low it gets and what is safe to spend because of it, then
   the next things that move it. The usual page's what-ifs and settings stay as they were; the what-ifs aren't counted here. */
const RANGES: [number, string][] = [[30, '30 days'], [60, '60 days'], [90, '90 days'], [180, '6 months'], [365, '1 year']];
FOCUS_VIEWS.forecast = async (r, paint) => {
  const m = await forecastModel(r.q.account || LS.get('fcAccount', ''), +(r.q.days || fcHorizon()));
  // Note today's guess, so the usual page can say how close past ones came
  if (paint.live && m.sel) { const was = LS.get('fcLog', []), log = logForecast(was, m.sel, todayIso(), m.series.length > 30 ? m.series[30].b : undefined, m.start); if (JSON.stringify(log) !== JSON.stringify(was)) LS.set('fcLog', log); }
  const ev = m.ev.filter(e => !e.off), out = ev.filter(e => e.amount < 0 && e.kind !== 'Everyday'), into = ev.filter(e => e.amount > 0), row = (e: typeof ev[0]): Row => ({ name: e.label, sub: when(e.date), value: money0(Math.abs(e.amount)), ctx: eventCtx(e) });
  const daily = m.basis.everyday && m.basis.everydayMonth >= 1 ? m.basis.everydayMonth : 0;
  paint(html`${head('Forecast', html`<select aria-label="Account" data-onchange="App.fcSet('account', this.value)">${htmlList(m.banks.map(a => opt(a.id, a.name, m.sel)))}${opt('all', 'All bank accounts', m.sel)}</select>`)}${numbers('forecast', [
    { key: 'safe', label: m.short ? 'Short by' : 'Safe to spend', value: money0(m.short || m.safe), count: m.short || m.safe, bad: !!m.short, sub: m.short ? 'below zero on ' + fmtDay(m.firstNeg || m.minDate) : 'over the next ' + horizonText(m.horizon), chart: balanceLine('fc', m) },
    { key: 'now', label: 'Balance now', value: money0(m.start), count: m.start, bad: m.start < 0 },
    { key: 'low', label: 'Lowest point', value: money0(m.min), count: m.min, bad: m.min < 0, sub: fmtDay(m.minDate) },
  ], { foot: html`<div class="seg" role="group" aria-label="Time span">${
    htmlList(RANGES.map(([d, l]) => html`<button type="button" class="${d === m.horizon ? 'on' : ''}" aria-pressed="${
      d === m.horizon ? 'true' : 'false'}" data-onclick="App.fcSet('days', '${d}')">${l}</button>`))
    }</div>` })
  }${
  cards(
    card('Going out', out.length || daily ? rows([...out.slice(0, 5).map(row), ...(daily ? [{ name: t('Everyday spending'), sub: 'a month', value: money0(daily) }] : [])]) : none('Nothing scheduled.')),
    card('Coming in', into.length ? rows(into.slice(0, 5).map(row)) : none('Nothing scheduled.')))}`);
};
