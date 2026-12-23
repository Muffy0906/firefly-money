import { describe, expect, it, vi } from 'vitest';
import { QueryClient, readTags, writeTags } from '../app/src/core/data/query';

const defer = <T>() => { let res!: (v: T) => void, rej!: (e: unknown) => void; const p = new Promise<T>((a, b) => { res = a; rej = b; }); return { p, res, rej }; };
const mk = () => { let t = 0; const c = new QueryClient({ staleTime: 1000, now: () => t }); return { c, tick: (ms: number) => { t += ms; } }; };

describe('QueryClient', () => {
  it('shares one fetch between concurrent callers', async () => {
    const { c } = mk(), d = defer<number>(), fn = vi.fn(() => d.p);
    const a = c.query('k', fn), b = c.query('k', fn);
    d.res(1);
    expect(await a).toBe(1); expect(await b).toBe(1); expect(fn).toHaveBeenCalledTimes(1);
  });
  it('serves fresh data without fetching', async () => {
    const { c, tick } = mk(), fn = vi.fn(async () => 1);
    await c.query('k', fn); tick(500); await c.query('k', fn);
    expect(fn).toHaveBeenCalledTimes(1);
  });
  it('stale-while-revalidate: returns old value now, updates and notifies after', async () => {
    const { c, tick } = mk(); let n = 0; const fn = async () => ++n;
    await c.query('k', fn); tick(2000);
    const seen = vi.fn(); c.subscribe('k', seen);
    expect(await c.query('k', fn)).toBe(1);
    await vi.waitFor(() => expect(c.peek('k').data).toBe(2));
    expect(seen).toHaveBeenCalled(); expect(c.peek('k').stale).toBe(false);
  });
  it('failed revalidation keeps the old value and records the error', async () => {
    const { c, tick } = mk(); await c.query('k', async () => 1); tick(2000);
    expect(await c.query('k', async () => { throw new Error('502'); })).toBe(1);
    await vi.waitFor(() => expect(c.peek('k').error).toBeInstanceOf(Error));
    expect(c.peek('k').data).toBe(1);
  });
  it('a failed first fetch rejects and caches nothing', async () => {
    const { c } = mk();
    await expect(c.query('k', async () => { throw new Error('x'); })).rejects.toThrow('x');
    expect(await c.query('k', async () => 5)).toBe(5);
  });
  it('invalidate by tag marks out of date, keeps the value, and only touches matching entries', async () => {
    const { c } = mk(); await c.query('a', async () => 1, { tags: ['accounts'] }); await c.query('b', async () => 2, { tags: ['bills'] });
    expect(c.invalidate('accounts')).toBe(1);
    expect(c.peek('a')).toMatchObject({ data: 1, stale: true }); expect(c.peek('b').stale).toBe(false);
    let n = 10; expect(await c.query('a', async () => ++n)).toBe(1);   // shown at once…
    await vi.waitFor(() => expect(c.peek('a').data).toBe(11));         // …then updated
  });
  it('a fetch that started before an invalidation does not mark the entry fresh', async () => {
    const { c } = mk(), d = defer<number>();
    const p = c.query('k', () => d.p, { tags: ['t'] });
    c.invalidate('t'); d.res(1); await p;
    expect(c.peek('k').stale).toBe(true);
  });
  it('mutate invalidates on success only', async () => {
    const { c } = mk(); await c.query('k', async () => 1, { tags: ['transactions'] });
    await expect(c.mutate(async () => { throw new Error('422'); }, { invalidates: ['transactions'] })).rejects.toThrow();
    expect(c.peek('k').stale).toBe(false);
    await c.mutate(async () => 0, { invalidates: ['transactions'] });
    expect(c.peek('k').stale).toBe(true);
  });
  it('fresh:true bypasses the cache', async () => {
    const { c } = mk(); let n = 0; const fn = async () => ++n;
    await c.query('k', fn); expect(await c.query('k', fn, { fresh: true })).toBe(2);
  });
  it('unsubscribe stops notifications', async () => {
    const { c } = mk(), f = vi.fn(), off = c.subscribe('k', f); off(); await c.query('k', async () => 1);
    expect(f).not.toHaveBeenCalled();
  });
});

describe('Firefly tags', () => {
  it('tags reads by collection, id and nested list', () => {
    expect(readTags('/accounts/5/transactions?x=1').sort()).toEqual(['accounts', 'accounts:5', 'transactions']);
    expect(readTags('/insight/expense/category')).toContain('transactions');
  });
  it('a transaction write reaches balances, budgets and aggregates', () => {
    const t = writeTags('POST', '/transactions');
    ['accounts', 'budgets', 'bills', 'insight', 'summary', 'chart'].forEach(x => expect(t).toContain(x));
  });
  it('an account delete also reaches transactions; GET touches nothing', () => {
    expect(writeTags('DELETE', '/accounts/3')).toContain('transactions');
    expect(writeTags('GET', '/accounts')).toEqual([]);
  });
});

describe('api() targeted invalidation', () => {
  it('a write marks only the reads it can change as out of date', async () => {
    const { invalidateFor, CACHE, DATA } = await import('../app/src/core/api');
    CACHE.clear();
    CACHE.set('a', { t: 1, v: null, tags: ['bills'] }); CACHE.set('b', { t: 1, v: null, tags: ['about'] });
    const rev = DATA.rev; invalidateFor('POST', '/transactions');
    expect(CACHE.get('a')!.dirty).toBe(true); expect(CACHE.get('b')!.dirty).toBeUndefined(); expect(DATA.rev).toBe(rev + 1);
  });
});
