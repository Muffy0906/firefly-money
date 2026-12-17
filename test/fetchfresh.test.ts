import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Fewer requests must never mean old data: the shared copies (one wide withdrawals fetch cut into ranges, one refunds ask, one
// load of the lists) are dropped by every write, by a refresh or coming back to the app, and after a short time.
const group = (id: string, date: string) => ({ id, attributes: { transactions: [{ transaction_journal_id: id, type: 'withdrawal', date: date + 'T12:00:00+00:00', amount: '1' }] } });
let urls: string[] = [], rows: ReturnType<typeof group>[] = [];
beforeEach(() => {
  urls = []; rows = [group('1', '2026-03-10'), group('2', '2026-05-02'), group('3', '2026-06-15')];
  vi.resetModules();
  vi.stubGlobal('location', { origin: 'http://x', href: 'http://x/', hash: '' });
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('dispatchEvent', () => true);
  vi.stubGlobal('fetch', (u: URL, init: RequestInit) => {
    urls.push((init.method || 'GET') + ' ' + u.pathname + u.search);
    const q = u.searchParams, inRange = (d: string) => (!q.get('start') || d >= q.get('start')!) && (!q.get('end') || d <= q.get('end')!);
    const data = u.pathname === '/api/v1/transactions' ? rows.filter(g => inRange(g.attributes.transactions[0].date.slice(0, 10))) : [];
    if (init.method === 'DELETE') return Promise.resolve(new Response(null, { status: 204 }));
    return Promise.resolve(new Response(JSON.stringify({ data, meta: { pagination: { total_pages: 1 } } }), { status: 200 }));
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const txCalls = () => urls.filter(u => u.startsWith('GET /api/v1/transactions')).length;
const ids = (gs: { id: string }[]) => gs.map(g => g.id).join(',');
const W = (start: string, end: string) => ({ start, end, type: 'withdrawal' });

describe('one withdrawals fetch for overlapping ranges', () => {
  it('cuts narrower ranges out of the wide one without asking again', async () => {
    const { coverWithdrawals, getAll } = await import('../app/src/core/api');
    coverWithdrawals('2026-01-01', '2026-06-30');
    const before = await getAll('/transactions', W('2026-01-01', '2026-06-30'));
    const n = txCalls();
    expect(ids(before)).toBe('1,2,3');
    expect(ids(await getAll('/transactions', W('2026-05-01', '2026-06-30')))).toBe('2,3');
    expect(ids(await getAll('/transactions', W('2026-03-01', '2026-03-31')))).toBe('1');
    expect(txCalls()).toBe(n);
  });
  it('a write makes the next ask go to Firefly, and it sees the change', async () => {
    const { api, coverWithdrawals, getAll } = await import('../app/src/core/api');
    coverWithdrawals('2026-01-01', '2026-06-30');
    await getAll('/transactions', W('2026-05-01', '2026-06-30'));
    const n = txCalls();
    rows = rows.filter(g => g.id !== '3');
    await api('/transactions/3', { method: 'DELETE' });
    expect(ids(await getAll('/transactions', W('2026-05-01', '2026-06-30')))).toBe('2');
    expect(txCalls()).toBeGreaterThan(n);
  });
  it('a refresh (or coming back to the app) drops it', async () => {
    const { coverWithdrawals, getAll } = await import('../app/src/core/api');
    const { S } = await import('../app/src/core/base');
    coverWithdrawals('2026-01-01', '2026-06-30');
    await getAll('/transactions', W('2026-05-01', '2026-06-30'));
    const n = txCalls();
    rows.push(group('4', '2026-06-20')); S.freshAfter = Date.now() + 1;
    expect(ids(await getAll('/transactions', W('2026-05-01', '2026-06-30')))).toBe('2,3,4');
    expect(txCalls()).toBeGreaterThan(n);
  });
  it('is dropped after its short life', async () => {
    const { COVER_TTL, coverWithdrawals, getAll } = await import('../app/src/core/api');
    vi.useFakeTimers({ toFake: ['Date'] });
    coverWithdrawals('2026-01-01', '2026-06-30');
    await getAll('/transactions', W('2026-05-01', '2026-06-30'));
    const n = txCalls();
    vi.setSystemTime(Date.now() + COVER_TTL + 1000);
    await getAll('/transactions', W('2026-05-02', '2026-06-30'));
    expect(txCalls()).toBeGreaterThan(n);
  });
  it('a ranged ask outside it, or with other filters, is not cut from it', async () => {
    const { coverWithdrawals, getAll } = await import('../app/src/core/api');
    coverWithdrawals('2026-05-01', '2026-06-30');
    await getAll('/transactions', W('2026-05-01', '2026-06-30'));
    const n = txCalls();
    await getAll('/transactions', W('2026-01-01', '2026-06-30'));
    await getAll('/transactions', { start: '2026-05-01', end: '2026-06-30', type: 'deposit' });
    expect(txCalls()).toBe(n + 2);
  });
});

describe('refunds asked once for the widest range', () => {
  it('later asks inside it are cut from it, until a write', async () => {
    const { api } = await import('../app/src/core/api');
    const { refundsIn } = await import('../app/src/features/refunds');
    await refundsIn('2026-01-01', '2026-06-30');
    const tags = () => urls.filter(u => u.includes('/tags/Refund/transactions')).length, n = tags();
    expect(n).toBeGreaterThan(0);
    await refundsIn('2026-06-01', '2026-06-30'); await refundsIn('2026-03-01', '2026-05-31');
    expect(tags()).toBe(n);
    await api('/transactions', { method: 'POST', body: {} });
    await refundsIn('2026-06-01', '2026-06-30');
    expect(tags()).toBeGreaterThan(n);
  });
});

describe('lists', () => {
  it('concurrent loads share one set of requests, but a write starts a new load', async () => {
    const { api } = await import('../app/src/core/api');
    const { lists } = await import('../app/src/core/lists');
    await Promise.all([lists(), lists(), lists(), lists()]);
    const cur = () => urls.filter(u => u.includes('/currencies')).length, bills = () => urls.filter(u => u.includes('/bills')).length;
    expect(cur()).toBe(1); expect(bills()).toBe(1);
    await api('/accounts', { method: 'POST', body: {} });
    await lists();
    expect(cur()).toBe(2);
  });
  it('a load that a write overtook is not kept as current', async () => {
    const { api } = await import('../app/src/core/api');
    const { lists } = await import('../app/src/core/lists');
    const { S } = await import('../app/src/core/base');
    const p = lists();
    await api('/accounts', { method: 'POST', body: {} });
    await p;
    expect(S.listsAt).toBe(0);
  });
});
