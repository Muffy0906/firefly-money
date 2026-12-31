/* =====================================================================
   The page scrolls inside #view > .pg (the page's content, below the title row), not in the window: the title row
   stays put and the content fades out under its edge (money.css). The code that reads or drives the page scroll
   (pull to refresh, the title bar, the tab bar fold, back to top…) was written against the window, so these make
   scrollY, scrollTo, scrollBy and the window's scroll event follow .pg instead. Without a .pg (sign-in, an error
   screen) they fall through to the window as before.
   ===================================================================== */
const pg = () => document.querySelector<HTMLElement>('#view > .pg');
const win = { scrollTo: window.scrollTo.bind(window), scrollBy: window.scrollBy.bind(window) };
const top = () => { const p = pg(); return p ? p.scrollTop : document.scrollingElement ? document.scrollingElement.scrollTop : 0; };
for (const k of ['scrollY', 'pageYOffset']) Object.defineProperty(window, k, { configurable: true, get: top });
window.scrollTo = ((a?: number | ScrollToOptions, b?: number) => {
  const p = pg();
  if (!p) return typeof a === 'object' ? win.scrollTo(a) : win.scrollTo(a ?? 0, b ?? 0);
  if (typeof a === 'object') p.scrollTo(a); else p.scrollTo(a ?? 0, b ?? 0);
}) as typeof window.scrollTo;
window.scrollBy = ((a?: number | ScrollToOptions, b?: number) => {
  const p = pg();
  if (!p) return typeof a === 'object' ? win.scrollBy(a) : win.scrollBy(a ?? 0, b ?? 0);
  if (typeof a === 'object') p.scrollBy(a); else p.scrollBy(a ?? 0, b ?? 0);
}) as typeof window.scrollBy;
// scroll doesn't bubble: catch it on the way down and tell the window's listeners
document.addEventListener('scroll', e => {
  const t = e.target as Element | null;
  if (!t || t.nodeType !== 1 || !t.matches('#view > .pg')) return;
  const y = t.getBoundingClientRect().top;     // a feed running past the top edge has its day heading stuck there
  t.classList.toggle('pinned', [...t.querySelectorAll('.tbl.feed')].some(f => { if (f.closest('.daycards')) return false; const r = f.getBoundingClientRect(); return r.top < y && r.bottom > y; }));
  window.dispatchEvent(new Event('scroll'));
}, { capture: true, passive: true });

/* A drag that starts in a list of its own (an open drop down, the suggestions, a scrolling box) is that list's to
   scroll, not the page's: pulling down there must not refresh. */
export function ownScroll(t: Element): boolean {
  if (t.closest('select, [popover], dialog')) return true;
  for (let n: Element | null = t; n && !n.matches('#view > .pg, body, html'); n = n.parentElement) {
    if (n.scrollHeight > n.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(n).overflowY)) return true;
  }
  return false;
}

/* A page's markup goes into #view as [title row, .pg]: everything after the title row scrolls. */
export function paged(f: DocumentFragment): DocumentFragment {
  const head = f.firstElementChild && f.firstElementChild.classList.contains('head') ? f.firstElementChild : null;
  const body = document.createElement('div'); body.className = 'pg';
  [...f.childNodes].forEach(n => { if (n !== head) body.appendChild(n); });
  f.appendChild(body);
  return f;
}
export function pagedHtml(markup: unknown): DocumentFragment {
  const t = document.createElement('template'); t.innerHTML = String(markup);
  return paged(t.content);
}

/* Year in Money fills the screen, so the tab bar, + button and search step aside while it's open. This is a class rather than
   html:has(#story): a :has() on the root restyles the whole document every time any element is added or removed. */
const view = document.getElementById('view');
if (view) new MutationObserver(() => {
  const on = !!document.getElementById('story'), c = document.documentElement.classList;
  if (c.contains('has-story') !== on) c.toggle('has-story', on);
}).observe(view, { childList: true, subtree: true });
