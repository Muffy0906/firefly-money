import { type Html, html, htmlList } from '../core/html';
import { PAGES } from '../core/api';
import { busy } from '../core/auth';
import { App, S, fmtD, fmtNum } from '../core/base';
import { toast } from '../core/dom';
import { FX, fxEnsure, fxStatus } from '../core/fx';
import { LS } from '../core/helpers';
import { growFrom } from '../core/motion';
import { route } from '../core/router';

/* ---------- Foreign currencies: the line under a page's title, and what it opens ----------
   Shown only when an account is in another currency (a bill in one shows its own amount and what that comes to on its row).
   It says the totals are in the main currency and at what rate; for a bill's currency too, it turns into a warning when the rates are old (the last fetch failed) or a currency has no rate at all, in which
   case its amounts are left out of totals rather than added as if they were the main currency. */
const when = (t: number) => fmtD(new Date(t), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
// "1 USD = 83.9 INR": as many decimals as the size of the rate needs
export const rateText = (code: string, rate: string) => '1 ' + FX.primary + ' = ' + fmtNum(+rate, +rate >= 100 ? 2 : +rate >= 1 ? 3 : 5) + ' ' + code;
export function fxNote(): Html | string {
  const st = fxStatus();
  if (!st.foreign.length || (st.on && !st.missing.length && !st.stale && st.foreign.every(c => FX.bills.includes(c)))) return '';
  let cls = '', lead = '', text: string;
  if (!st.on) { cls = 'warn'; text = st.foreign.join(', ') + ' left out of totals (converting is off)'; }
  else if (st.missing.length) { cls = 'bad'; text = st.missing.join(', ') + ' not converted: left out of totals'; }
  else if (st.stale) { cls = 'warn'; lead = 'Totals in ' + FX.primary + ' · '; text = 'rates as of ' + when(st.asOf); }
  else { lead = 'Totals in ' + FX.primary + ' · '; text = (st.rows.length === 1 ? rateText(st.rows[0].code, st.rows[0].rate) : st.rows.length + ' exchange rates'); }
  return html`<button type="button" class="fx-note ${cls}" data-onclick="App.fxInfo(this)" aria-haspopup="dialog" title="Exchange rates used">${
    cls ? html`<span aria-hidden="true">⚠</span> ` : ''}${lead ? html`<span class="fx-lead">${lead}</span>` : ''}${
    text}<span class="fx-go" aria-hidden="true"> ›</span></button>`;
}
function popHtml(): Html {
  const st = fxStatus();
  const rows = htmlList(st.rows.map(r => html`<div class="row"><span class="name">${rateText(r.code, r.rate)}<br><span class="sub-s${r.old ? ' up' : ''}">${r.old ? 'Last fetched ' : 'Fetched '}${when(r.at)}${r.src ? ' · ' + r.src : ''}</span></span></div>`));
  const none = htmlList(st.missing.map(c => html`<div class="row"><span class="name">${c}<br><span class="sub-s up">No rate could be fetched. Amounts in ${c} are shown as they are and left out of totals.</span></span></div>`));
  return html`<div class="ff-pop-head"><b>Exchange rates</b></div><p class="sub-s" style="margin-top:0">${
    st.on ? 'Totals add every account in ' + FX.primary + ', converting other currencies at today’s rate. Each account still shows its own currency.'
      : 'Converting is switched off, so amounts in other currencies are left out of totals. Turn it back on in Settings → Currencies.'
    }</p><div class="list">${
    rows}${none}</div>${
    st.stale ? html`<p class="sub-s up">The last fetch failed, so these are the last rates that were fetched.</p>` : ''
    }<p class="sub-s">Rates are fetched once an hour for the currencies your accounts use and kept on this device. Nothing is changed in Firefly III.</p><div class="ff-pop-foot"><a class="btn small" href="#/settings?s=currencies">Settings</a><button type="button" class="btn small primary" id="fxRefresh" data-onclick="App.fxRefresh(this)">Refresh rates</button></div>`;
}
// A floating card under the line, like the Firefly III connection one (features/ffstatus.ts)
let popFor: HTMLElement | null = null;
function placePop() {
  const p = document.getElementById('fxPop');
  if (!p || !popFor) return;
  // a redraw replaces the line: follow the new one
  if (!popFor.isConnected) popFor = document.querySelector<HTMLElement>('.fx-note');
  if (!popFor) { closePop(); return; }
  const r = popFor.getBoundingClientRect(), m = 12;
  p.style.left = Math.max(m, Math.min(r.left, innerWidth - p.offsetWidth - m)) + 'px';
  p.style.top = Math.max(m, Math.min(r.bottom + 8, innerHeight - p.offsetHeight - m)) + 'px';
  growFrom(p, r);
}
function closePop() {
  const p = document.getElementById('fxPop');
  if (p) p.hidden = true;
  popFor?.setAttribute('aria-expanded', 'false');
  popFor = null;
}
function fxInfo(anchor: HTMLElement | null = document.querySelector<HTMLElement>('.fx-note')) {
  let p = document.getElementById('fxPop');
  if (p && !p.hidden) { closePop(); return; }
  if (!p) { p = document.createElement('div'); p.id = 'fxPop'; p.className = 'ff-pop fx-pop'; p.tabIndex = -1; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', 'Exchange rates'); document.body.appendChild(p); }
  popFor = anchor; anchor?.setAttribute('aria-expanded', 'true');
  p.innerHTML = String(popHtml()); p.hidden = false;
  placePop();
  p.focus({ preventScroll: true });
}
document.addEventListener('pointerdown', e => {
  if (popFor && !(e.target as Element).closest('#fxPop, .fx-note')) closePop();
}, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && popFor) { const a = popFor; closePop(); a.focus(); } });
addEventListener('resize', placePop);
document.addEventListener('scroll', placePop, { capture: true, passive: true });
addEventListener('hashchange', closePop);

// Every balance and total was worked out with the old rates: read the lists and draw the page again
function redraw() { FX.missing.clear(); S.listsAt = 0; PAGES.clear(); S.pageHtml = ''; route(); }
async function fxRefresh(btn?: HTMLButtonElement) {
  const go = async () => {
    await fxEnsure(FX.needed, true);
    const st = fxStatus();
    toast(!st.foreign.length ? 'Nothing in another currency' : st.missing.length || st.stale ? 'Couldn’t fetch new rates' : 'Rates updated');
    closePop();
    redraw();
  };
  if (btn) await busy(btn, go); else await go();
}
function fxToggle(on: boolean) { LS.set('fxConvert', !!on); redraw(); }

// The methods markup handlers call (see events.ts), added to App and to its type
const methods = { fxNote, fxInfo, fxRefresh, fxToggle };
Object.assign(App, methods);
type Methods = typeof methods;
declare module '../core/base' { interface AppApi extends Methods {} }
