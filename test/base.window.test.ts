import { afterEach, describe, expect, it, vi } from 'vitest';
import { baseCover, baseWindow, resetBase } from '../app/src/core/data/base';

const NOW = new Date(2026, 11, 18);      // 18 Dec 2026
const g = (id: string, date: string) => ({ id, attributes: { transactions: [{ date: date + 'T12:00:00+00:00' }] } });

describe('base window', () => {
  afterEach(() => resetBase());
  it('is 13 months back to the end of this month', () => { expect(baseWindow(NOW)).toEqual({ start: '2025-11-01', end: '2026-12-31' }); });
  it('widens a month to the base window and cuts the days back', () => {
    const c = baseCover('/transactions', { start: '2026-11-01', end: '2026-11-30', type: 'withdrawal' }, () => false, NOW)!;
    expect(c.params).toEqual({ type: 'withdrawal', start: '2025-11-01', end: '2026-12-31' });
    expect(c.slice([g('a', '2026-10-31'), g('b', '2026-11-01'), g('c', '2026-11-30'), g('d', '2026-12-01')]).map(x => x.id)).toEqual(['b', 'c']);
  });
  it('leaves short windows, other params and out-of-range reads alone unless the base is already loaded', () => {
    const w = { start: '2026-12-10', end: '2026-12-17', type: 'withdrawal' };
    expect(baseCover('/transactions', w, () => false, NOW)).toBeNull();
    expect(baseCover('/transactions', w, () => true, NOW)).not.toBeNull();
    expect(baseCover('/transactions', { ...w, start: '2026-11-01', end: '2026-11-30', page: 2 }, () => false, NOW)).toBeNull();
    expect(baseCover('/transactions', { start: '2024-01-01', end: '2024-12-31', type: 'withdrawal' }, () => true, NOW)).toBeNull();
    expect(baseCover('/accounts', { start: '2026-11-01', end: '2026-11-30', type: 'withdrawal' }, () => true, NOW)).toBeNull();
  });
  it('covers refund tag reads and only reuses all/transfer when loaded', () => {
    expect(baseCover('/tags/Refund/transactions', { start: '2026-09-01', end: '2026-12-18', type: 'deposit' }, () => false, NOW)).not.toBeNull();
    expect(baseCover('/transactions', { start: '2026-09-01', end: '2026-12-18', type: 'all' }, () => false, NOW)).toBeNull();
  });
});

describe('getAll uses the shared base, and a write refreshes it', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });
  async function setup() {
    const fixed = new Date(); const t = (d: Date) => d.toISOString().slice(0, 10);
    const day = (n: number) => t(new Date(fixed.getFullYear(), fixed.getMonth(), fixed.getDate() - n));
    const calls: string[] = []; let extra = false;
    vi.stubGlobal('location', { origin: 'http://x', href: 'http://x/', hash: '' });
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal('dispatchEvent', () => true);
    vi.stubGlobal('fetch', (u: URL) => {
      calls.push(u.pathname + u.search);
      const data = [g('1', day(40)), g('2', day(3)), ...(extra ? [g('3', day(2))] : [])];
      return Promise.resolve(new Response(JSON.stringify({ data, meta: { pagination: { total_pages: 1 } } }), { status: 200 }));
    });
    const api = await import('../app/src/core/api'), { S } = await import('../app/src/core/base');
    return { ...api, S, calls, day, setExtra: () => { extra = true; } };
  }
  it('two windows, one request; the second holds only its own days', async () => {
    const { getAll, calls, day } = await setup();
    const a = await getAll('/transactions', { start: day(60), end: day(0), type: 'withdrawal' });
    const b = await getAll('/transactions', { start: day(45), end: day(30), type: 'withdrawal' });
    expect(calls.length).toBe(1);
    expect(a.length).toBe(2); expect(b.map(x => x.id)).toEqual(['1']);
  });
  it('a write marks the base out of date, so the next read asks Firefly again and sees the change', async () => {
    const { getAll, api, S, calls, day, setExtra } = await setup();
    S.swr = false;
    await getAll('/transactions', { start: day(60), end: day(0), type: 'withdrawal' });
    setExtra(); await api('/transactions', { method: 'POST', body: {} });
    const after = await getAll('/transactions', { start: day(30), end: day(0), type: 'withdrawal' });
    expect(calls.filter(c => c.includes('/transactions?') && c.includes('type=withdrawal')).length).toBe(2);
    expect(after.map(x => x.id)).toEqual(['2', '3']);
  });
  it('pull-to-refresh (freshAfter) also refetches the base', async () => {
    const { getAll, S, calls, day } = await setup();
    await getAll('/transactions', { start: day(60), end: day(0), type: 'withdrawal' });
    S.freshAfter = Date.now() + 1;
    await getAll('/transactions', { start: day(30), end: day(0), type: 'withdrawal' });
    expect(calls.length).toBe(2);
  });
});
