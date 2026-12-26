import { type Html, html, htmlList } from '../core/html';
import { fmtDay, money, money0 } from '../core/base';
import { ICON_X } from '../core/dom';
import { emptyNote } from '../core/ui';
import { payeeKey, type Recurring } from './subs';
import { type SubAudit, type SubItem } from './subaudit';

/* The repeating charges on screen: the full list for the Bills page and a compact tile for Overview. The numbers come from subaudit.ts. */
const plural = (n: number, w: string) => n + ' ' + w + (n === 1 ? '' : 's');
// The related charges: a search on the payee, across all dates
export const subChargesHref = (payee: string) => '#/transactions?search=' + encodeURIComponent('destination_account_is:"' + payee.replace(/"/g, '') + '"');
const every = (i: Recurring) => (i.min === i.max ? money(i.amount) : 'About ' + money(i.amount)) + ' every ' + i.every;

// A bill charged above its highest amount: what came in, what the bill says, and the button that raises it
export type Rise = { id: string; name: string; last: number; date: string; max: number };
const riseText = (r: Rise) => html`Last charge ${money(r.last)} on ${fmtDay(r.date)}, above the bill’s ${money(r.max)}`;
const riseBtn = (r: Rise) => html`<button type="button" class="btn small" data-onclick="App.billRaise('${r.id}')">Update to ${money(r.last)}</button>`;

function chips(i: SubItem) {
  return html`${
    i.hike ? html` <span class="chip warn" data-ui>Up ${i.hike.pct}% · ${money(i.hike.from)} → ${money(i.hike.to)}</span>`
      : i.creep ? html` <span class="chip warn" data-ui>Up ${i.creep.pct}% since ${fmtDay(i.creep.since)}</span>` : ''
    }${
    i.status === 'quiet' ? html` <span class="chip" data-ui>No charge in ${plural(i.daysSince, 'day')}</span>`
      : i.status === 'late' ? html` <span class="chip warn" data-ui>${plural(i.daysLate, 'day')} late</span>`
      : i.dueSoon ? html` <span class="chip" data-ui>Due soon</span>` : ''
    }`;
}
// One that is a bill has the bill's right-click menu, any other its payee's
const about = (i: Recurring) => i.billId ? html` data-ctx="#/transactions?bill=${i.billId}"` : '';
function row(i: SubItem, rise?: Rise) {
  const when = i.status === 'quiet' ? 'last charged ' + fmtDay(i.last) : (i.status === 'late' ? 'expected ' : 'next ') + fmtDay(i.next);
  return html`<div class="row"${about(i)}><span class="name"><a class="desc"${about(i)} href="${subChargesHref(i.payee)}">${i.payee}</a>${chips(i)}<span class="sub-s" data-ui>${
    every(i)} · ${money0(i.perYear)} a year · ${when}</span>${rise ? html`<span class="sub-s" data-ui>${riseText(rise)}</span>` : ''}</span>${
    rise ? riseBtn(rise) : ''}<button type="button" class="round" data-sub="${payeeKey(i)}" data-onclick="App.subDismiss(this)" aria-label="Dismiss ${
    i.payee}" title="Dismiss ${i.payee}">${ICON_X}</button></div>`;
}
// A bill whose charges follow no pattern (so it isn't in the list) can still have gone up
const riseRow = (r: Rise) => html`<div class="row"><span class="name"><a class="desc" href="#/transactions?bill=${r.id}">${r.name}</a><span class="sub-s" data-ui>${riseText(r)}</span></span><span class="subs-act">${riseBtn(r)}</span></div>`;
const ideaRow = (r: Recurring, i: number) => html`<div class="row"><span class="name"><a class="desc" href="${subChargesHref(r.payee)}">${r.payee}</a>${
  r.rose ? html` <span class="chip warn" data-ui>Up from ${money(r.rose.from)}</span>` : ''}<span class="sub-s" data-ui>${
  every(r)} · ${r.count} charges · last ${fmtDay(r.last)}, next around ${
  fmtDay(r.next)}</span></span><span class="subs-act"><button type="button" class="btn small" data-onclick="App.subIgnore(${
  i})">Not a bill</button><button type="button" class="btn small primary" data-onclick="App.subAdd(${i})">Add as bill</button></span></div>`;
const offRow = (i: SubItem) => html`<div class="row"><span class="name"><a class="desc" href="${subChargesHref(i.payee)}">${
  i.payee}</a><span class="sub-s" data-ui>${every(i)}</span></span><button type="button" class="btn small" data-sub="${
  payeeKey(i)}" data-onclick="App.subBack(this)" aria-label="Bring back ${i.payee}">Bring back</button></div>`;

/* Each payee once, with what there is to do about it. Folded under the list: the ones that could become bills (open
   while there are no bills yet, as that is how to start) and the ones dismissed */
export function subAuditPanel(a: SubAudit, rises: Rise[] = [], ideas: Recurring[] = [], start = false) {
  const known = new Set([...a.items, ...a.off].map(i => i.billId)), apart = rises.filter(r => !known.has(r.id));
  if (!a.items.length && !a.off.length && !apart.length) return '';
  const stat = (label: string, value: string | Html) => html`<div><dt>${label}</dt><dd class="num">${value}</dd></div>`;
  const fold = (id: string, label: string, rows: unknown[], open = false, lead = '') => rows.length ? html`<details class="tx-more" id="${id}"${
    open ? ' open' : ''}><summary>${label} <span class="chip">${rows.length}</span></summary>${
    lead ? html`<p class="lead">${lead}</p>` : ''}<div class="list">${htmlList(rows)}</div></details>` : '';
  return html`<section class="panel subs"><header class="mh-head"><div><h2>Repeating charges</h2><p class="lead">Found in your past year of spending, added as bills or not</p></div>${
    a.items.length ? html`<strong class="num mh-total">${money0(a.monthly)}<span class="sub-s">a month</span></strong>` : ''}</header>
${a.items.length ? html`<dl class="bi-stats">${stat('A year', money0(a.yearly))}${stat('Active', String(a.items.length - a.quiet))}${
  a.hikes ? stat('Went up', String(a.hikes)) : ''}${a.late ? stat('Late', String(a.late)) : ''}${
  a.quiet ? stat('Maybe cancelled', html`${money0(a.quietYearly)} <span class="sub-s">a year</span>`) : ''}</dl>` : ''
}
${a.items.length || apart.length ? html`<div class="list">${htmlList([...apart.map(riseRow), ...a.items.map(i => row(i, rises.find(r => r.id === i.billId)))])}</div>` : emptyNote('You dismissed all of them.')}
${fold('subsIdeas', 'Not bills yet', ideas.map(ideaRow), start, 'As bills they show up in Coming up and in the safe-to-spend forecast.')}${fold('subsOff', 'Dismissed', a.off.map(offRow))}</section>`;
}
// Overview: small enough for a slim card (one number and a line of flags)
export function subAuditTile(a: SubAudit | null) {
  if (!a) return html`<section class="panel stat"><div class="eyebrow">Repeating charges</div><div class="stat-v num">—</div><div class="sub-s">Couldn’t load your charges.</div></section>`;
  if (!a.items.length) return html`<section class="panel stat"><div class="eyebrow">Repeating charges</div><div class="stat-v num">${money0(0)}</div><div class="sub-s">No repeating charges found yet.</div></section>`;
  const live = a.items.length - a.quiet;
  return html`<section class="panel stat subs-tile" style="display:flex;flex-direction:column;justify-content:center"><div class="eyebrow">Repeating charges</div><a class="stat-v num" href="#/bills" title="Open the full list" style="display:block;width:fit-content;text-decoration:none">${
    money0(a.monthly)}</a><div class="sub-s">a month · ${money0(a.yearly)} a year · ${plural(live, 'charge')}</div><div class="sub-s" style="margin-top:8px">${
    a.hikes ? html`<span class="chip warn">${plural(a.hikes, 'price rise')}</span> ` : ''}${a.quiet ? html`<span class="chip">${a.quiet} quiet</span> ` : ''}${
    a.dueSoon ? html`<span class="chip">${a.dueSoon} due soon</span>` : ''}${
    !a.hikes && !a.quiet && !a.dueSoon ? 'Nothing needs a look.' : ''}</div></section>`;
}
