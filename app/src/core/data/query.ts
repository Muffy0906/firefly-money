/* Query layer (next branch, stage a). Keyed cache with: de-duplicated in-flight reads, stale-while-revalidate,
   tag-based write invalidation, and subscriptions. Framework-free and DOM-free so it is unit-testable.
   Data is kept in memory only (Money keeps no copy of Firefly's data on the device). */
export type Tag = string;
export type QueryOpts = {
  tags?: Tag[],
  staleTime?: number,        // ms a result counts as fresh (default client.staleTime)
  fresh?: boolean,           // skip the cache and fetch now
};
export type QueryState<T> = { data: T | undefined, error: unknown, updatedAt: number, stale: boolean, loading: boolean };
type Entry = {
  data: unknown, has: boolean, error: unknown, t: number, tags: Set<Tag>, invalid: boolean,
  gen: number,                                   // bumped by invalidate(); a fetch started before it can't mark the entry fresh
  inflight?: Promise<unknown>, subs: Set<() => void>,
};
export type ClientOpts = { staleTime?: number, now?: () => number };

export class QueryClient {
  staleTime: number;
  private now: () => number;
  private map = new Map<string, Entry>();
  constructor(o: ClientOpts = {}) { this.staleTime = o.staleTime ?? 30000; this.now = o.now ?? Date.now; }

  private entry(key: string): Entry {
    let e = this.map.get(key);
    if (!e) { e = { data: undefined, has: false, error: undefined, t: 0, tags: new Set(), invalid: false, gen: 0, subs: new Set() }; this.map.set(key, e); }
    return e;
  }
  private notify(e: Entry) { e.subs.forEach(f => f()); }
  private isFresh(e: Entry, staleTime: number) { return e.has && !e.invalid && this.now() - e.t < staleTime; }

  /* Read: fresh → cached value. Stale or invalidated with a value → that value now, refetched in the background
     (subscribers are told when it lands). Nothing cached → wait for the fetch. Concurrent callers share one fetch. */
  async query<T>(key: string, fn: () => Promise<T>, o: QueryOpts = {}): Promise<T> {
    const e = this.entry(key);
    o.tags?.forEach(t => e.tags.add(t));
    if (!o.fresh && this.isFresh(e, o.staleTime ?? this.staleTime)) return e.data as T;
    if (!o.fresh && e.has) { void this.fetch(e, fn).catch(() => {}); return e.data as T; }
    return this.fetch(e, fn) as Promise<T>;
  }
  private fetch<T>(e: Entry, fn: () => Promise<T>): Promise<T> {
    if (e.inflight) return e.inflight as Promise<T>;
    const gen = e.gen;
    const p = fn().then(v => {
      e.data = v; e.has = true; e.error = undefined; e.t = this.now();
      if (e.gen === gen) e.invalid = false;      // invalidated mid-flight: this answer may predate the write, keep it out of date
      return v;
    }, err => { e.error = err; throw err; }).finally(() => { e.inflight = undefined; this.notify(e); });
    e.inflight = p;
    return p;
  }

  /* Current state without fetching (for rendering what's there right now). */
  peek<T>(key: string): QueryState<T> {
    const e = this.map.get(key);
    if (!e) return { data: undefined, error: undefined, updatedAt: 0, stale: true, loading: false };
    return { data: e.has ? e.data as T : undefined, error: e.error, updatedAt: e.t, stale: !this.isFresh(e, this.staleTime), loading: !!e.inflight };
  }
  subscribe(key: string, cb: () => void): () => void {
    const e = this.entry(key); e.subs.add(cb); return () => { e.subs.delete(cb); };
  }

  /* Write invalidation: entries carrying any of these tags (or matching a predicate) are marked out of date, not
     dropped, so pages show them at once and update quietly. Subscribers are told so they can refetch. */
  invalidate(match: Tag | Tag[] | ((key: string) => boolean)): number {
    const tags = typeof match === 'string' ? [match] : Array.isArray(match) ? match : null;
    let n = 0;
    this.map.forEach((e, key) => {
      if (tags ? tags.some(t => e.tags.has(t)) : (match as (k: string) => boolean)(key)) { e.invalid = true; e.gen++; n++; this.notify(e); }
    });
    return n;
  }
  invalidateAll() { return this.invalidate(() => true); }

  /* Run a write; on success invalidate what it touches. A failed write invalidates nothing. */
  async mutate<T>(fn: () => Promise<T>, o: { invalidates?: Tag[] } = {}): Promise<T> {
    const out = await fn();
    if (o.invalidates?.length) this.invalidate(o.invalidates);
    return out;
  }
  clear() { this.map.clear(); }
}

/* ---------- Firefly III path → tags ----------
   A read of /accounts/5/transactions is tagged 'accounts', 'accounts:5' and 'transactions' (it lists transactions),
   so a change to any of those marks it out of date. */
const COLLECTIONS = ['accounts', 'transactions', 'budgets', 'categories', 'tags', 'bills', 'piggy-banks', 'rules', 'rule-groups', 'recurrences', 'currencies', 'object-groups'];
export function readTags(path: string): Tag[] {
  const p = path.split('?')[0].split('/').filter(Boolean), out = new Set<Tag>();
  if (!p.length) return [];
  const [root, id, sub] = p;
  if (root === 'insight' || root === 'summary' || root === 'chart' || root === 'autocomplete' || root === 'search') {
    // aggregates depend on money moving: transactions, and the things they're grouped by
    ['transactions', 'accounts', 'budgets', 'categories', 'tags', 'bills'].forEach(t => out.add(t));
    out.add(root); return [...out];
  }
  out.add(root);
  if (id) out.add(root + ':' + id);
  if (sub && COLLECTIONS.includes(sub)) out.add(sub);
  if (root !== 'transactions' && sub === 'transactions') out.add('transactions');
  return [...out];
}
/* What a write touches. Money moving changes balances, budget spend, bill matches and every aggregate. */
export function writeTags(method: string, path: string): Tag[] {
  const p = path.split('?')[0].split('/').filter(Boolean);
  if (!p.length || method === 'GET') return [];
  const root = p[0], out = new Set<Tag>(readTags(path));
  if (root === 'transactions' || root === 'bills' || root === 'recurrences' || root === 'rules' || root === 'piggy-banks') {
    ['transactions', 'accounts', 'budgets', 'categories', 'tags', 'bills', 'piggy-banks', 'insight', 'summary', 'chart', 'search'].forEach(t => out.add(t));
  } else if (root === 'accounts' || root === 'budgets' || root === 'categories' || root === 'tags' || root === 'currencies') {
    ['insight', 'summary', 'chart', 'search', 'autocomplete'].forEach(t => out.add(t));
    if (method === 'DELETE' || root === 'accounts') out.add('transactions');
  } else out.add('summary');
  return [...out];
}
