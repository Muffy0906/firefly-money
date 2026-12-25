/* The back button above a page's title returns to the page you came from (a payee back to Payees, not to the first
   accounts tab), where you left it. Each history entry remembers that page; moves within one page (a range, a month)
   only add to the steps back to it. A page opened directly keeps its own link, to the list it belongs to. */
type Entry = { n?: number, from?: string, label?: string, steps?: number };
const ACCOUNT_TABS: Record<string, string> = { cards: 'Credit cards', liabilities: 'Loans & debts', expense: 'Payees', revenue: 'Income sources' };
const pageOf = (hash: string) => hash.replace(/^#\/?/, '').split('?')[0];
const entry = (): Entry => history.state || {};
let here: { hash: string, at: Entry } | null = null;

// Called by the router for every page it draws. title: the heading still on screen, that of the page just left
export function noteVisit(fresh: boolean, title: string) {
  if (fresh && here) {
    const [name, query] = here.hash.replace(/^#\/?/, '').split('?');
    const same = pageOf(here.hash) === pageOf(location.hash), { from, label, steps } = here.at;
    const to: Entry = same ? (from === undefined ? {} : { from, label, steps: (steps || 1) + 1 })
      : { from: here.hash, label: (name === 'accounts' && ACCOUNT_TABS[new URLSearchParams(query).get('tab') || '']) || title, steps: 1 };
    history.replaceState({ ...entry(), ...to }, '');
  }
  here = { hash: location.hash || '#/', at: entry() };
}

// Point a freshly drawn page's back button at where it was opened from
export function aimBack(root: Element) {
  const a = root.querySelector<HTMLAnchorElement>('a.back'), { from, label, steps } = entry();
  if (!a || !from || pageOf(a.getAttribute('href') || '') === pageOf(location.hash)) return;
  if (a.getAttribute('href') !== from) {
    a.setAttribute('href', from);
    if (label) a.querySelector('span')!.textContent = label;
  }
  a.dataset.steps = String(steps || 1);
}

document.addEventListener('click', e => {
  const a = (e.target as Element).closest?.<HTMLAnchorElement>('a.back[data-steps]');
  if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.getAttribute('href') !== entry().from) return;
  e.preventDefault(); history.go(-Number(a.dataset.steps));
});
