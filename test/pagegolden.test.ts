/// <reference types="vite/client" />
// Markup of every page, drawn from the demo data, compared with a saved copy (test/golden/<page>.html).
// A page rewritten as components (stage b) must produce the same markup. UPDATE_GOLDEN=1 npx vitest run test/pagegolden writes the copies.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createMockApi } from '../app/src/demo/mockapi';

// A category's colour follows its rank on the page drawn last, which here depends on timing: so each keeps its own steady one
vi.mock('../app/src/core/feed', async orig => ({ ...(await orig<object>()), rankCats: () => {} }));

const ROUTES = ['cleanup', 'review', 'rules', 'piggy', 'loans', 'categories', 'budgets', 'bills', 'scorecard', 'timeline', 'year', 'reports', 'accounts', 'transactions', 'transactions?view=map', 'forecast'];
// Sections filled in after their page is drawn
const PARTS: Record<string, () => Promise<unknown>> = { recurring: async () => (await import('../app/src/features/recurring')).recurringPanel() };
// Pages whose demo data is empty get a second case with made-up rows, so their row markup is compared too
const REC = (i: number, over: object = {}) => ({ id: String(i), type: 'recurrences', attributes: { title: 'Rent <b>' + i, type: 'withdrawal', active: true, first_date: '2026-01-01', repeat_until: i === 2 ? '2027-01-01' : null, nr_of_repetitions: i === 3 ? 12 : null,
  repetitions: [{ type: 'monthly', description: 'monthly on the 1st', occurrences: ['2026-10-21', '2026-11-21', '2026-12-21', '2027-01-21', '2020-01-01'] }],
  transactions: [{ description: 'Rent', amount: '1200.50', currency_code: 'USD', source_name: 'Checking', destination_name: 'Landlord & Co' }], ...over } });
const DATA: Record<string, Record<string, unknown>> = { 'recurring+rows': { '/recurrences': { data: [REC(1), REC(2), REC(3, { active: false })], meta: { pagination: { total_pages: 1 } } } } };
const UPDATE = !!process.env.UPDATE_GOLDEN;
const norm = (s: string) => { const d = document.createElement('div'); d.innerHTML = s; const w = document.createTreeWalker(d, NodeFilter.SHOW_TEXT), drop: Node[] = [];
  while (w.nextNode()) if (!w.currentNode.textContent!.trim()) drop.push(w.currentNode); drop.forEach(n => n.parentNode!.removeChild(n)); return d.innerHTML.replace(/></g, '>\n<'); };

let override: Record<string, unknown> = {};
describe('page markup', () => {
  beforeAll(async () => {
    Element.prototype.scrollTo = () => {};
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 9, 20, 12));
    const handle = createMockApi(new Date(2026, 9, 20));
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const u = new URL(String(input), 'http://x'), at = u.pathname.indexOf('/api/v1/');
      if (at < 0) return new Response(u.pathname.startsWith('/api/fx/') ? '{"base":"USD","rates":{"INR":95.24}}' : '{}', { status: 200 });
      if (override[u.pathname.slice(at + 7)]) return new Response(JSON.stringify(override[u.pathname.slice(at + 7)]), { status: 200, headers: { 'Content-Type': 'application/json' } });
      let body = {}; try { body = typeof init.body === 'string' ? JSON.parse(init.body) : {}; } catch { /* */ }
      try { const out = handle(u.pathname.slice(at + 7), Object.fromEntries(u.searchParams), (init.method || 'GET').toUpperCase(), body); return out === null ? new Response(null, { status: 204 }) : new Response(JSON.stringify(out), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
      catch { return new Response('{"message":"x"}', { status: 404, headers: { 'Content-Type': 'application/json' } }); }
    });
    document.body.innerHTML = readFileSync('app/index.html', 'utf8').replace(/^[\s\S]*<body[^>]*>/, '');
    document.body.querySelectorAll('script').forEach(s => s.remove());
    (await import('../app/src/core/base')).S.warmed = true;     // no loading the other tabs ahead: it starts 1.2 s after the first page, which can be after the teardown
    for (const load of Object.values(import.meta.glob('../app/src/pages/*.{ts,tsx}'))) await load();
  });
  afterAll(async () => { await new Promise(r => setTimeout(r, 500)); vi.useRealTimers();      // the router's own loads (started by the hash change) finish before the page is torn down
    vi.unstubAllGlobals(); });
  for (const route of [...ROUTES, ...Object.keys(PARTS), ...Object.keys(DATA)]) it(`/${route}`, async () => {
    override = DATA[route] || {};
    (await import('../app/src/core/api')).CACHE.clear();
    const { VIEWS, parseHash } = await import('../app/src/core/router');
    const name = route.split('+')[0].split('?')[0].split('/')[0];
    let out = '';
    if (PARTS[name]) out = String(await PARTS[name]());
    else { location.hash = '#/' + route; await VIEWS[name](parseHash() as never, ((h: unknown) => { out = String(h); }) as never); }
    const file = `test/golden/${route.replace(/[+?=]/g, '-')}.html`, got = norm(out);
    if (UPDATE) { writeFileSync(file, got); return; }
    expect(got.length).toBeGreaterThan(0);
    if (existsSync(file)) expect(got).toBe(readFileSync(file, 'utf8'));
  });
});
