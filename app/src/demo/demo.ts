/* The online demo (npm run build:demo, published to GitHub Pages). It runs before the app and answers the
   app's /api/v1 calls in the browser with made-up data from mockapi.ts, so the demo needs no server at all.
   It's signed in from the start (nothing checks the session) and adds a small "Demo" badge that links to the repo.
   When built with GOATCOUNTER set, it also counts visits to each page for GoatCounter (no cookies, no personal data). */
import { EUR_RATE, Invalid, NotFound, createMockApi } from './mockapi';

// The demo is the Soft theme with a fuller Overview than a fresh install's (DEMO_DASH), to show what there is. It starts over on every page load, for every
// visitor and device: whatever was saved before (theme, layout, Customize picks, What's new, edits' leftovers) is wiped first
// (this runs before boot.js reads the theme), and the data is made up in memory, so a reload always shows the same starting point.
window.MONEY_DEMO = true;
// The demo's Overview, in rows on a wide screen: the dot grid, alerts, five small figures, budgets, then three cards to a row
const DEMO_ORDER = ['activity', 'insights', 'scorecard', 'networth', 'earned', 'spent', 'safe', 'budgets', 'cash', 'cards', 'bills',
  'spending', 'payees', 'income', 'trends', 'loans', 'goals', 'pace', 'flow', 'cashflow', 'recent', 'heatmap', 'habits', 'savings'];
const DEMO_DASH = { v: 3, order: DEMO_ORDER, shown: DEMO_ORDER, size: { scorecard: 's', networth: 's', safe: 's', budgets: 'l', bills: 'm', flow: 'm', cashflow: 'm', heatmap: 'm' },
  opts: { activity: { range: 'all' }, bills: { days: 14 } } };
// The phone preview is this same page in a phone-sized frame. It shares the visitor's storage, so it leaves it as it is and opens with their theme and language
const framed = window.self !== window.top && window.name === 'money-phone';
let lang: string | null = null, skh: string | null = null;
if (!framed) {
  try { skh = localStorage.getItem('money.skh'); } catch (e) { /* storage blocked */ }      // card heights (no data) survive too, so placeholders are true to size on a revisit
  try { lang = localStorage.getItem('money.lang'); } catch (e) { /* storage blocked */ }   // the language pick survives the wipe, or the switcher's reload would undo it
  try { localStorage.clear(); sessionStorage.clear(); } catch (e) { /* storage blocked */ }
  try { indexedDB.databases?.().then(dbs => dbs.forEach(d => d.name && indexedDB.deleteDatabase(d.name))).catch(() => {}); } catch (e) { /* no IndexedDB */ }
  try { caches.keys().then(ks => ks.forEach(k => caches.delete(k))).catch(() => {}); } catch (e) { /* no Cache Storage */ }
  try { navigator.serviceWorker?.getRegistrations().then(rs => rs.forEach(r => r.unregister())).catch(() => {}); } catch (e) { /* no service workers */ }
  try {
    if (lang) localStorage.setItem('money.lang', lang);
    if (skh) localStorage.setItem('money.skh', skh);
    localStorage.setItem('moneyTheme', 'soft');   // the demo opens in Soft; an install still follows your system
    localStorage.setItem('money.dash', JSON.stringify(DEMO_DASH));
  } catch (e) { /* storage blocked */ }
}

const handle = createMockApi();
// What the bank brought in over the past few days, still without a category, so there is something to do in To do: at payees it knows and at new ones
const today = new Date(), day = (back: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() - back).toLocaleDateString('sv');
([['Green Grocer', 71.18, 0], ['Fuel Stop', 44.02, 1], ['Taco Stand', 23.5, 1], ['Corner Market', 37.25, 2], ['Lakeside Bakery', 8.75, 0], ['Harbor Books', 27.9, 1], ['Harbor Books', 14.5, 4], ['Oak Street Vet', 92, 3]] as [string, number, number][])
  .forEach(([name, amount, back]) => handle('/transactions', {}, 'POST', { transactions: [{ type: 'withdrawal', date: day(back) + 'T12:00:00', amount: amount.toFixed(2), description: name, source_id: '3', destination_name: name }] }));
const realFetch = window.fetch.bind(window);
const json = { 'Content-Type': 'application/json' }, signedOut: string[] = [];
let visitsCleared = false;

window.fetch = async (input: RequestInfo | URL, init: RequestInit = {}) => {
  const u = new URL(input instanceof Request ? input.url : String(input), location.href);
  if (u.pathname.endsWith('/api/money-session')) return new Response(null, { status: 204 });   // sign in or out
  if (u.pathname.endsWith('/api/money-alive')) return new Response(null, { status: 204, headers: { 'X-Money-Server': '1' } });   // the connection ping's "is Money there?"
  if (u.pathname.endsWith('/api/money-about')) return new Response(null, { status: 404 });      // no Firefly to open
  if (u.pathname.endsWith('/api/money-filing')) return new Response(null, { status: 404 });      // no server to do the filing: the To do page does it itself (features/filing.ts)
  if (u.pathname.endsWith('/api/money-ingest')) return new Response(JSON.stringify({ key: 'demo-key' }), { status: 200, headers: json });   // Settings → Apple Pay
  const now = Math.floor(Date.now() / 1000);
  if (u.pathname.endsWith('/api/money-devices')) {      // Settings → Privacy & devices
    if (init.method === 'DELETE') { const b = JSON.parse(String(init.body)); signedOut.push(...(b.others ? ['b', 'c'] : [b.id])); return new Response('{"saved":true}', { status: 200, headers: json }); }
    const all = [{ id: 'a', name: 'This browser', first: now - 9 * 86400, seen: now, current: true },
      { id: 'b', name: 'Home Screen app on iPhone', first: now - 21 * 86400, seen: now - 2400, current: false },
      { id: 'c', name: 'Safari on iPad', first: now - 40 * 86400, seen: now - 6 * 86400, current: false }];
    return new Response(JSON.stringify({ devices: all.filter(d => !signedOut.includes(d.id)) }), { status: 200, headers: json });
  }
  if (u.pathname.endsWith('/api/money-pages')) {      // Settings → Sync & data: most-used history
    if (init.method === 'DELETE') { visitsCleared = true; return new Response(null, { status: 204 }); }
    const list = visitsCleared ? [] : [{ p: 'overview', n: 42 }, { p: 'transactions', n: 31 }, { p: 'budgets', n: 18 }, { p: 'bills', n: 11 }, { p: 'reports', n: 6 }];
    return new Response(JSON.stringify({ top: list.slice(0, 3), list }), { status: 200, headers: json });
  }
  if (u.pathname.endsWith('/api/money-problems')) return new Response(JSON.stringify({ since: (now - 3 * 86400) * 1000,      // Settings → About
    problems: [{ t: (now - 5400) * 1000, method: 'GET', path: '/api/v1/accounts', status: 502, ms: 12, why: 'Firefly: ECONNREFUSED', n: 3 }],
    slow: [{ t: (now - 900) * 1000, method: 'GET', path: '/api/v1/transactions', ms: 1840 }, { t: (now - 960) * 1000, method: 'GET', path: '/api/v1/insight/expense/category', ms: 720 }] }), { status: 200, headers: json });
  // Today's exchange rates, for the euro account and the bill in rupees: asked of Frankfurter (there's no server to ask it for the demo), with made-up ones when it can't be reached
  const fx = u.pathname.match(/\/fx\/[ab]\/([A-Z]{3})(?:\/([A-Z,]+))?$/);
  if (fx) {
    const [, base, symbols] = fx;
    try {
      const r = await realFetch(`https://api.frankfurter.dev/v1/latest?base=${base}` + (symbols ? `&symbols=${symbols}` : ''), { signal: AbortSignal.timeout(4000), credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (r.ok) return r;
    } catch (e) { /* offline or blocked */ }
    return new Response(JSON.stringify({ base: 'USD', date: day(0), rates: { INR: 95.24, EUR: EUR_RATE } }), { status: 200, headers: json });
  }
  const at = u.pathname.indexOf('/api/v1/');
  if (at < 0) return realFetch(input, init);
  await new Promise(r => setTimeout(r, 60 + Math.random() * 120));   // feels like a real server
  const method = (init.method || 'GET').toUpperCase().replace('HEAD', 'GET');      // HEAD: the connection ping
  const q = Object.fromEntries(u.searchParams);
  try {
    let body = {};
    try { body = typeof init.body === 'string' ? JSON.parse(init.body) : {}; } catch (e) { /* not JSON */ }
    const out = handle(u.pathname.slice(at + '/api/v1'.length), q, method, body && typeof body === 'object' ? body : {});
    if (out === null) return new Response(null, { status: 204 });
    return new Response(JSON.stringify(out), { status: 200, headers: json });
  } catch (e) {
    if (e instanceof NotFound) return new Response(JSON.stringify({ message: 'Resource not found' }), { status: 404, headers: json });
    if (e instanceof Invalid) return new Response(JSON.stringify({ message: e.message, errors: e.errors }), { status: 422, headers: json });
    return new Response(JSON.stringify({ message: 'The demo doesn’t support that.' }), { status: 500, headers: json });
  }
};

// No offline service worker: the app registers /sw.js at the site root, which on GitHub Pages isn't the demo's
try { if (navigator.serviceWorker) navigator.serviceWorker.register = () => Promise.reject(new Error('Not in the demo')); } catch (e) { /* ignore */ }

// GoatCounter counts the address without the #, so every page would look like the front page. Count the page
// part of the hash instead (#/reports, not #/transactions?category=…), and count again on every page change.
type GoatCounter = { path?: (p: string) => string, count?: () => void };
const gc: GoatCounter = ((window as unknown as { goatcounter?: GoatCounter }).goatcounter = { path: () => location.pathname + (location.hash.split('?')[0] || '#/') });
addEventListener('hashchange', () => gc.count?.());

addEventListener('DOMContentLoaded', () => {
  if (framed) return void document.documentElement.classList.add('phone-framed');
  phonePreview();
  const a = document.createElement('a');
  a.className = 'demo-badge';
  a.href = 'https://github.com/Muffy0906/firefly-money';
  a.target = '_blank';
  a.rel = 'noopener';
  a.textContent = 'Demo · made-up data · Get Money ↗';
  document.body.append(a);
  // On a wide screen, centre it on the page, not on the window (the sidebar takes the left edge)
  const place = () => {
    const m = document.querySelector('main');
    a.style.left = innerWidth > 900 && m && m.offsetParent ? Math.round(m.getBoundingClientRect().left + m.getBoundingClientRect().width / 2) + 'px' : '';
  };
  place(); addEventListener('resize', place); addEventListener('hashchange', () => setTimeout(place, 50));
  new MutationObserver(place).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  setInterval(place, 1000);
});

// Wider screens get a switch that shows the phone layout on the spot: the page you're on, in a phone-sized frame
function phonePreview() {
  const open = document.createElement('button'), box = document.createElement('dialog');
  open.type = 'button';
  open.className = 'phone-try';
  open.textContent = 'Try phone view';
  box.className = 'phone-demo';
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = 'Back to desktop view';
  box.append(close);
  document.body.append(open, box);
  open.addEventListener('click', () => {
    const phone = document.createElement('iframe');
    phone.name = 'money-phone';
    phone.title = 'Phone view';
    phone.src = location.pathname + location.hash;
    box.append(phone);
    box.showModal();
  });
  close.addEventListener('click', () => box.close());
  box.addEventListener('close', () => box.querySelector('iframe')?.remove());
  box.addEventListener('keydown', e => e.stopPropagation());      // the page behind has its own shortcuts
  matchMedia('(max-width: 900px)').addEventListener('change', e => { if (e.matches) box.close(); });
}
