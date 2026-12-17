import { type Html, html } from '../core/html';
import { fmtDay, money, money0 } from '../core/base';
import { head } from '../core/dom';
import { t } from '../core/spanish';
import { VIEWS } from '../core/router';
import { type Flag, type Mover, loadUnusual } from '../features/unusual';
import { panelHead, doneState } from '../core/ui';
import { Raw, render } from '../core/view';
import type { ComponentChildren } from 'preact';

/* ================= Unusual: odd charges and merchant trends (features/unusual.ts) =================
   The first page written as Preact components (core/view.ts): render() hands the existing renderer the same HTML as before. */
const KIND: Record<Flag['kind'], string> = { duplicate: 'Repeated', spike: 'Much higher', 'new-large': 'New merchant' };
const FlagRow = ({ f }: { f: Flag }) => (
  <a class="row unusual-row" href="#/transactions" data-onclick={`event.preventDefault();App.editTx('${f.charge.id}')`}>
    <span class="name">{f.charge.payee}<span class="sub-s" style="display:block">{fmtDay(f.charge.date)} · {t(f.why)}</span></span>
    <span class="un-r"><span class="chip warn">{KIND[f.kind]}</span><span class="num">{money(f.charge.amount)}</span></span>
  </a>
);
export const flagRow = (f: Flag): Html => render(<FlagRow f={f} />);
const MoverRow = ({ m, mode }: { m: Mover, mode: 'up' | 'down' | 'new' }) => (
  <a class="row" href={m.payeeId ? '#/account/' + m.payeeId : '#/transactions'}>
    <span class="name">{m.payee}<span class="sub-s" style="display:block">{mode === 'new' ? t('First charge this month') : t('Usually {amount} by now', { amount: money0(m.base) })}</span></span>
    <span class={'num ' + (mode === 'up' ? 'up' : mode === 'down' ? 'down' : '')}>
      {mode === 'new' ? money0(m.now) : (mode === 'up' ? '▲ ' : '▼ ') + money0(Math.abs(m.delta))}
      <span class="sub-s" style="display:block;text-align:right">{mode === 'new' ? '' : t('{amount} so far', { amount: money0(m.now) })}</span>
    </span>
  </a>
);
const Section = ({ title, lead, children, n }: { title: string, lead: string, children: ComponentChildren, n: number }) =>
  n ? <section class="panel"><Raw html={panelHead(title, lead)} /><div class="list">{children}</div></section> : null;
const Page = ({ u }: { u: Awaited<ReturnType<typeof loadUnusual>> }) => {
  const none = !u.flags.length && !u.risers.length && !u.fallers.length && !u.fresh.length;
  const pace = 'This month so far against the same days of the last 3 months';
  return <>
    <Raw html={head('Unusual charges', 'Charges worth a second look, and who moved most', '')} />
    {none ? <section class="panel"><Raw html={doneState('Nothing unusual', 'No repeated, oversized or brand-new large charges in the last 30 days.', 50)} /></section> : <div class="cards">
      <Section n={u.flags.length} title="Unusual charges" lead="Last 30 days. Tap one to look at it.">{u.flags.map(f => <FlagRow f={f} />)}</Section>
      <Section n={u.risers.length} title="Rising merchants" lead={pace}>{u.risers.map(m => <MoverRow m={m} mode="up" />)}</Section>
      <Section n={u.fallers.length} title="Falling merchants" lead={pace}>{u.fallers.map(m => <MoverRow m={m} mode="down" />)}</Section>
      <Section n={u.fresh.length} title="New this month" lead="Merchants you hadn’t paid before">{u.fresh.map(m => <MoverRow m={m} mode="new" />)}</Section>
    </div>}
  </>;
};
VIEWS.unusual = async (r, paint) => {
  let u;
  try { u = await loadUnusual(); } catch (e) {
    paint(html`${head('Unusual charges', 'Charges worth a second look', '')}<section class="panel quiet"><p class="lead">Firefly isn’t answering, so nothing is shown.</p></section>`);
    return;
  }
  paint(render(<Page u={u} />));
};
