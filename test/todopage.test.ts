// The To do page end to end on the demo's fake Firefly: what a press changes there, what Undo gives back, and what happens when a save fails.
// There is no Money server here, so filing runs in the page (features/filing.ts), as in the online demo.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, S } from '../app/src/core/base';
import { CACHE } from '../app/src/core/api';
import { PREF } from '../app/src/core/filing';
import { VIEWS, parseHash, route, type Paint } from '../app/src/core/router';
import { createMockApi } from '../app/src/demo/mockapi';
import '../app/src/features/picker';
import '../app/src/features/txform';
import '../app/src/pages/review';

const NOW = new Date(2026, 9, 20, 12), json = { 'Content-Type': 'application/json' };
let handle: ReturnType<typeof createMockApi>, refuse: (method: string, path: string) => boolean = () => false, sent: string[] = [];
const view = () => document.getElementById('view')!, text = () => view().textContent!.replace(/\s+/g, ' ');
const row = (kind: string, name: string) => [...view().querySelectorAll<HTMLElement>(`.td-row[data-kind=${kind}]`)].find(r => r.querySelector('.txt > .desc')!.textContent === name);
const key = (kind: string, name: string) => row(kind, name)!.dataset.q!;
const buy = (name: string, daysAgo = 1) => (handle('/transactions', {}, 'POST', { transactions: [{ type: 'withdrawal', date: new Date(2026, 9, 20 - daysAgo).toLocaleDateString('sv'), amount: '10.00', description: name, source_id: '3', destination_name: name }] }) as any).data.id as string;
const cat = (id: string) => (handle('/transactions/' + id, {}) as any).data.attributes.transactions[0].category_name;
const kept = () => JSON.parse((handle('/preferences/' + PREF, {}) as any).data.attributes.data);
const until = (ok: () => unknown) => vi.waitFor(() => { if (!ok()) throw new Error('not yet: ' + text().slice(0, 400)); }, { timeout: 4000, interval: 15 });
async function open() {
  CACHE.clear(); location.hash = '#/review';
  const paint = ((h: unknown) => { view().innerHTML = String(h); }) as unknown as Paint; paint.live = true;
  await VIEWS.review(parseHash() as never, paint);
}
beforeAll(() => {
  Element.prototype.scrollTo = () => {}; Element.prototype.scrollIntoView = () => {}; window.scrollTo = () => {};
  document.body.innerHTML = readFileSync('app/index.html', 'utf8').replace(/^[\s\S]*<body[^>]*>/, '');
  document.body.querySelectorAll('script').forEach(s => s.remove());
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW);
  S.warmed = true;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const u = new URL(String(input), 'http://x'), at = u.pathname.indexOf('/api/v1/'), method = (init.method || 'GET').toUpperCase(), path = u.pathname.slice(at + 7);
    if (at < 0) return new Response('', { status: 404 });
    if (method !== 'GET') sent.push(method + ' ' + path);
    if (refuse(method, path)) return new Response('{"message":"No."}', { status: 422, headers: json });
    try { const out = handle(path, Object.fromEntries(u.searchParams), method, typeof init.body === 'string' ? JSON.parse(init.body) : {}); return out === null ? new Response(null, { status: 204 }) : new Response(JSON.stringify(out), { status: 200, headers: json }); }
    catch { return new Response('{"message":"Not found"}', { status: 404, headers: json }); }
  });
});
afterAll(async () => { await new Promise(r => setTimeout(r, 300)); vi.useRealTimers(); vi.unstubAllGlobals(); });
// The page keeps answers it just saved for a minute, and each test starts with the same ids: so each starts a few minutes later
let clock = +NOW;
const later = (seconds: number) => vi.setSystemTime(clock += seconds * 1000);
beforeEach(() => { later(300); localStorage.clear(); handle = createMockApi(new Date(2026, 9, 20)); refuse = () => false; sent = []; });

describe('To do', () => {
  it('asks once per payee, and files what is clear when you say so', async () => {
    const [a, b] = [buy('Harbor Books'), buy('Harbor Books', 3)], g = buy('Green Grocer');
    await open();
    expect(row('ask', 'Harbor Books')!.textContent).toContain('2 purchases');
    expect(row('ready', 'Green Grocer')!.textContent).toContain('Groceries');
    expect(sent).toEqual([]);      // looking changes nothing
    await App.todoFile();
    expect([cat(g), cat(a), cat(b)]).toEqual(['Groceries', null, null]);
    expect(text()).toContain('1 filed for you');
    expect(kept().log.map((e: { g: string, c: string }) => [e.g, e.c])).toEqual([[g, 'Groceries']]);
    expect(sent.indexOf('PUT /preferences/' + PREF)).toBeLessThan(sent.indexOf('PUT /transactions/' + g));      // on the list before it is changed
  });
  it('puts back what it filed, and asks about it from then on', async () => {
    const g = buy('Green Grocer'); await open(); await App.todoFile();
    await App.todoUndo(key('filed', 'Green Grocer'));
    expect(cat(g)).toBeNull(); expect(row('ask', 'Green Grocer')).toBeTruthy(); expect(row('ready', 'Green Grocer')).toBeFalsy();
    await open(); expect(row('ask', 'Green Grocer')).toBeTruthy(); expect(row('ready', 'Green Grocer')).toBeFalsy();
  });
  it('files into the category you picked instead', async () => {
    const g = buy('Green Grocer'); await open();
    App.todoSwap(row('ready', 'Green Grocer')!.querySelector('.td-act .btn') as HTMLElement, key('ready', 'Green Grocer'));
    const q = document.getElementById('pkq') as HTMLInputElement; q.value = 'Gifts'; App.pickFilter('Gifts'); App.pickKey(new KeyboardEvent('keydown', { key: 'Enter' }));
    await until(() => row('ready', 'Green Grocer')!.textContent!.includes('Gifts'));
    await App.todoFile(); expect(cat(g)).toBe('Gifts');
  });
  it('one answer covers the row, leaves out what you unticked, and Undo takes it back', async () => {
    const ids = [buy('Harbor Books', 1), buy('Harbor Books', 2), buy('Harbor Books', 3)]; await open();
    const boxes = [...row('ask', 'Harbor Books')!.querySelectorAll<HTMLInputElement>('.td-tx input')]; expect(boxes).toHaveLength(3);
    App.todoTick(boxes[1].dataset.q!, false); expect(row('ask', 'Harbor Books')!.textContent).toContain('2 of 3 purchases');
    App.todoPick(key('ask', 'Harbor Books'), 'Gifts');
    await until(() => cat(ids[0]) === 'Gifts' && cat(ids[2]) === 'Gifts');
    expect(cat(ids[1])).toBeNull();
    await until(() => row('ask', 'Harbor Books')?.querySelectorAll('.td-tx').length === 1);
    (document.querySelector('#undo button') as HTMLButtonElement).click();
    await until(() => cat(ids[0]) === null && cat(ids[2]) === null && row('ask', 'Harbor Books')!.querySelectorAll('.td-tx').length === 3);
  });
  it('brings a question back when it can’t be saved, and says so', async () => {
    const g = buy('Harbor Books'); await open(); refuse = (method, path) => method === 'PUT' && path === '/transactions/' + g;
    App.todoPick(key('ask', 'Harbor Books'), 'Gifts');
    await until(() => document.getElementById('toast')!.textContent!.includes('Couldn’t save one of them'));
    expect(row('ask', 'Harbor Books')).toBeTruthy(); expect(cat(g)).toBeNull();
  });
  it('makes a rule from an answer, for branches by how their names start', async () => {
    buy('WAL-MART #1021'); buy('WAL-MART #2460'); await open(); const rules: { triggers: { type: string, value: string }[], actions: { value: string }[] }[] = [], was = handle;
    handle = ((path: string, q: Record<string, string>, method?: string, body?: any) => {
      if (path === '/rules' && method === 'POST') { rules.push(body); return { data: { id: '9' } }; }
      if (path === '/rule-groups' && method === 'POST') return { data: { id: '8' } }; return was(path, q, method, body);
    }) as typeof handle;
    App.todoRule(key('ask', 'WAL-MART'), true); App.todoPick(key('ask', 'WAL-MART'), 'Shopping');
    await until(() => rules.length === 1);
    expect(rules[0].triggers.map(x => [x.type, x.value])).toEqual([['destination_account_starts', 'WAL-MART'], ['transaction_type', 'withdrawal']]);
    expect(rules[0].actions[0].value).toBe('Shopping');
  });
  it('files by itself only once that is switched on, and only what came in after', async () => {
    const early = buy('Green Grocer'), box = () => view().querySelector<HTMLInputElement>('.td-auto input')!; await open();
    later(60); box().checked = true; await App.todoAuto(box());
    expect(kept().on).toBe(true); expect(cat(early)).toBeNull();
    later(60); const late = buy('Fuel Stop'); await open();
    await until(() => cat(late) === 'Gas' && row('filed', 'Fuel Stop'));
    expect(cat(early)).toBeNull(); expect(row('ready', 'Green Grocer')).toBeTruthy();
    await App.todoSeen(); expect(row('filed', 'Fuel Stop')).toBeFalsy(); expect(cat(late)).toBe('Gas');
  });
  it('offers a category you just made for the next question', async () => {
    buy('Harbor Books'); buy('Oak Street Vet'); await open();
    const other = (name: string, q: string) => { App.todoOther(row('ask', name)!.querySelector('.td-act .ghost') as HTMLElement, key('ask', name)); App.pickFilter(q); };
    other('Harbor Books', 'Reading'); expect(document.getElementById('pkList')!.textContent).toContain('Create “Reading”');
    App.pickKey(new KeyboardEvent('keydown', { key: 'Enter' })); await until(() => !row('ask', 'Harbor Books'));
    other('Oak Street Vet', 'Reading'); expect(document.getElementById('pkList')!.textContent).toBe('Reading');
    App.pickKey(new KeyboardEvent('keydown', { key: 'Escape' }));
  });
  it('puts a question off to the end', async () => {
    buy('Harbor Books'); buy('Harbor Books'); buy('Oak Street Vet'); await open(); const names = () => [...view().querySelectorAll('#tdAsks .td-row .txt > .desc')].map(n => n.textContent), first = names()[0]!;
    App.todoLater(key('ask', first)); expect(names().at(-1)).toBe(first);
  });
  it('is where the old Categorize and Places addresses lead', async () => {
    for (const old of ['inbox', 'places']) { location.hash = '#/' + old; await route(); expect(location.hash).toBe('#/review'); }
  });
});

it('the Overview reads the same preference the filing writes', () => {
  expect(readFileSync('app/src/pages/overview.ts', 'utf8')).toContain('/preferences/' + PREF);      // by name, so the filing code stays out of the first load
});
