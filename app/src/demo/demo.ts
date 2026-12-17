/* The online demo (npm run build:demo, published to GitHub Pages). It runs before the app and answers the
   app's /api/v1 calls in the browser with made-up data from mockapi.ts, so the demo needs no server at all.
   It's signed in from the start (nothing checks the session) and adds a small "Demo" badge that links to the repo.
   When built with GOATCOUNTER set, it also counts visits to each page for GoatCounter (no cookies, no personal data). */
import { DEMO_DASH } from './layout';
import { NotFound, createMockApi } from './mockapi';
import agentCore from '../../agent-core.js';

// The demo opens in the Interstellar theme over New York City, with the Overview arranged by layout.ts (this runs before boot.js
// reads the theme). The demo starts fresh on every page load, for every visitor
// and device: whatever was saved before (theme, layout, Customize picks, What's new, edits' leftovers) is wiped first,
// and the data is made up in memory, so a reload or a new visit always shows the same starting point.
window.MONEY_DEMO = true;
let lang: string | null = null, skh: string | null = null;
try { skh = localStorage.getItem('money.skh'); } catch (e) { /* storage blocked */ }      // card heights (no data) survive too, so placeholders are true to size on a revisit
try { lang = localStorage.getItem('money.lang'); } catch (e) { /* storage blocked */ }   // the language pick survives the wipe, or the switcher's reload would undo it
try { localStorage.clear(); sessionStorage.clear(); } catch (e) { /* storage blocked */ }
try { indexedDB.databases?.().then(dbs => dbs.forEach(d => d.name && indexedDB.deleteDatabase(d.name))).catch(() => {}); } catch (e) { /* no IndexedDB */ }
try { caches.keys().then(ks => ks.forEach(k => caches.delete(k))).catch(() => {}); } catch (e) { /* no Cache Storage */ }
try { navigator.serviceWorker?.getRegistrations().then(rs => rs.forEach(r => r.unregister())).catch(() => {}); } catch (e) { /* no service workers */ }
try {
  {
    if (lang) localStorage.setItem('money.lang', lang);
    if (skh) localStorage.setItem('money.skh', skh);
    localStorage.setItem('moneyTheme', 'interstellar');
    localStorage.setItem('money.skyLoc', JSON.stringify({ lat: 40.7, lon: -74, name: 'New York, New York, United States' }));   // set here, so the browser never asks for a location
    localStorage.setItem('money.skyWx', 'clear');                                                                           // the demo has no weather relay, so the sky shows the clear preview
    localStorage.setItem('money.nwMonths', '60');
    localStorage.setItem('money.dash', JSON.stringify(DEMO_DASH));
  }
} catch (e) { /* storage blocked */ }

const handle = createMockApi();
const realFetch = window.fetch.bind(window);
const json = { 'Content-Type': 'application/json' };

// AI agents (Settings → AI agents): the switch, tokens and log are kept in memory, and "Try it" runs the real tool code
// (app/agent-core.js) against the made-up data. Nothing is exposed: there is no server in the demo.
const agents = { enabled: false, tokens: [] as { id: string, name: string, scope: string, created: number, used: number }[], log: [] as { t: number, who: string, tool: string, what: string, ok: boolean, status: number }[], writesPerMinute: 30 };
const agentCtx = {
  scope: 'write' as const,
  ff: async (method: string, path: string, query: string, body?: unknown) => {
    try { return { status: 200, data: handle(path, Object.fromEntries(new URLSearchParams(query)), method, body && typeof body === 'object' ? body : {}) }; }
    catch (e) { return { status: e instanceof NotFound ? 404 : 422, data: { message: e instanceof NotFound ? 'Resource not found' : 'The demo doesn’t support that.' } }; }
  },
  wrote: (e: { tool: string, what: string, status: number, ok: boolean }) => { agents.log.unshift({ t: Math.floor(Date.now() / 1000), who: 'Demo agent', ...e }); },
};
window.MONEY_AGENT_TRY = async (tool, args) => {
  const r = await agentCore.callTool(tool, args, agentCtx);
  return r.content.map(c => c.text).join('\n');
};
function agentApi(method: string, body: Record<string, any>) {
  if (method === 'POST') {
    if (typeof body.enabled === 'boolean') agents.enabled = body.enabled;
    if (typeof body.revoke === 'string') agents.tokens = agents.tokens.filter(k => k.id !== body.revoke);
    if (body.clearLog) agents.log = [];
    if (body.create) {
      const rnd = crypto.getRandomValues(new Uint8Array(12)), hex = Array.from(rnd, b => b.toString(16).padStart(2, '0')).join(''), id = hex.slice(0, 8), secret = 'mfa_demo' + hex;
      agents.tokens.push({ id, name: String(body.create.name || 'Agent').slice(0, 40), scope: body.create.scope === 'write' ? 'write' : 'read', created: Math.floor(Date.now() / 1000), used: 0 });
      return { ...agents, secret };
    }
  }
  return agents;
}

window.fetch = async (input: RequestInfo | URL, init: RequestInit = {}) => {
  const u = new URL(input instanceof Request ? input.url : String(input), location.href);
  if (u.pathname.endsWith('/api/money-session')) return new Response(null, { status: 204 });   // sign in or out
  if (u.pathname.endsWith('/api/money-alive')) return new Response(null, { status: 204, headers: { 'X-Money-Server': '1' } });   // the connection ping's "is Money there?"
  if (u.pathname.endsWith('/api/money-agent')) {
    let b = {}; try { b = typeof init.body === 'string' ? JSON.parse(init.body) : {}; } catch (e) { /* not JSON */ }
    return new Response(JSON.stringify(agentApi((init.method || 'GET').toUpperCase(), b)), { status: 200, headers: json });
  }
  if (u.pathname.endsWith('/api/money-ingest')) return new Response(JSON.stringify({ key: 'demo-key' }), { status: 200, headers: json });   // Settings → Apple Pay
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
