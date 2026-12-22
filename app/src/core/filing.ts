/* ================= Filing by habit =================
   When the last three from a payee went to the same category, the next one does too. The one rule, and the one place that
   files by it: the To do page (pages/review.ts) shows what it would do, the server runs it as transactions arrive
   (gateway/filer.ts), and the demo runs it in the browser. It only ever fills in a category (and the budget that goes with
   it) on a transaction that has none; it never changes an amount, a split or anything already filled in.
   No imports and no DOM: Node runs this file as it is. Transactions here are in the shape Firefly sends them. */
export type RawPart = {
  transaction_journal_id: string, type: string, date?: string, description?: string | null, category_name?: string | null, budget_id?: string | null,
  source_id?: string | null, source_name?: string | null, destination_id?: string | null, destination_name?: string | null,
};
export type RawGroup = { id: string, attributes: { created_at?: string, group_title?: string | null, transactions: RawPart[] } };
export type Habit = { cat: string, bud: string };

export const AGREE = 3;      // how many of a payee's latest have to agree

/* ---------- Who a transaction is with ---------- */
// Words banks and card terminals put around a shop's name, and ones too common to tell two shops apart
const NOISE = new Set(['SQ', 'TST', 'DD', 'POS', 'ACH', 'WEB', 'PMT', 'PAYMENT', 'PURCHASE', 'IC', 'THE', 'OF', 'AND', 'APLPAY', 'PP', 'PAYPAL', 'ZSK', 'IT', 'RAZ', 'DEBIT', 'CARD', 'ONLINE', 'INST', 'XFER']);
// The words of a name, without store numbers and codes: "SQ *BEAN THERE #12" and "Bean There 0451" are both BEAN THERE
export function words(text: string | null | undefined): string[] {
  const up = String(text || '').toUpperCase(), out = up.split(/[^\p{L}\p{M}\p{N}]+/u).filter(w => w.length > 1 && !/\p{N}/u.test(w) && !NOISE.has(w));
  if (out.length) return out;
  const letters = up.replace(/[^\p{L}\p{M}]+/gu, '');      // "H-E-B 455": all single letters
  return letters.length > 1 ? [letters] : [];
}
// Names that stand for anyone, so what one of them went to says nothing about the next
const ANYONE = /^\W*(cash|cash account|cash app|apple cash|no name|unknown|venmo|zelle|paypal|check|cheque)\W*$/i;
export const isMoney = (t: RawPart) => t.type === 'withdrawal' || t.type === 'deposit';
// The other side: the shop you paid, or where the money came from. anyone: it stands for no one in particular
export function other(t: RawPart): { id: string, name: string, anyone: boolean } {
  const [id, name] = t.type === 'deposit' ? [t.source_id, t.source_name] : [t.destination_id, t.destination_name];
  return { id: String(id || ''), name: name || '', anyone: !name || ANYONE.test(name) };
}
// Which question a transaction belongs to: names that start with the same two words are asked about together
export function askKey(t: RawPart): string {
  const o = other(t), text = o.anyone ? t.description : o.name, w = words(text);
  return t.type + ':' + (w.length ? w.slice(0, 2).join(' ') : o.anyone ? '"' + String(text || '').trim().toLowerCase() : '#' + o.id);
}

/* ---------- What went where before ---------- */
type Vote = { at: string, id: number, cat: string, bud: string };
type Votes = Map<string, Vote[]>;
const newestFirst = (a: Vote, b: Vote) => b.at.localeCompare(a.at) || b.id - a.id;
const push = (m: Votes, k: string, v: Vote) => { const list = m.get(k); if (list) list.push(v); else m.set(k, [v]); };
const parts = (g: RawGroup) => (g.attributes && g.attributes.transactions) || [];

export class Past {
  private payee: Votes = new Map(); private same: Votes = new Map(); private like: Votes = new Map(); private word: Votes = new Map(); private text: Votes = new Map();
  private all: Votes = new Map(); private mixed: Votes = new Map(); private split = new Set<string>(); private sorted = true;
  constructor(groups: RawGroup[] = []) { groups.forEach(g => this.add(g)); }
  add(g: RawGroup) {
    const ps = parts(g).filter(isMoney), cats = [...new Set(ps.map(t => t.category_name || '').filter(Boolean))];
    if (cats.length > 1) {      // one purchase over several categories: this shop has no single answer
      for (const t of ps) {
        const o = other(t); if (!o.anyone) { this.split.add(t.type + '#' + o.id); this.split.add(askKey(t)); }
        if (t.category_name) push(this.mixed, askKey(t), { at: '', id: 0, cat: t.category_name, bud: '' });      // what it was split into is still worth offering
      }
      return;
    }
    if (!cats.length || ps.some(t => !t.category_name)) return;
    // One vote for the whole transaction, however many parts it has
    const t = ps[0], o = other(t), buds = new Set(ps.map(x => String(x.budget_id || '')));
    const v: Vote = { at: String(t.date || '').slice(0, 10), id: +g.id || 0, cat: cats[0], bud: buds.size === 1 ? [...buds][0] : '' };
    const w = words(o.anyone ? t.description : o.name), d = words(t.description);
    this.sorted = false;
    push(this.all, t.type, v);
    if (!o.anyone) { push(this.payee, t.type + '#' + o.id, v); push(this.same, t.type + ':' + w.join(' '), v); }
    push(this.like, askKey(t), v);
    if (w.length) push(this.word, t.type + ':' + w[0], v);
    if (d.length) push(this.text, t.type + ':' + d.slice(0, 2).join(' '), v);
  }
  private get(m: Votes, k: string): Vote[] {
    if (!this.sorted) { for (const x of [this.payee, this.same, this.like, this.word, this.text, this.all]) for (const list of x.values()) list.sort(newestFirst); this.sorted = true; }
    return m.get(k) || [];
  }
  // A shop (or one that looks like it) whose purchases you have split between categories
  splits(t: RawPart): boolean { return this.split.has(t.type + '#' + other(t).id) || this.split.has(askKey(t)); }
  /* Where this one goes, or null to ask. The payee's own last three decide; a payee seen less often goes by the ones with the
     same name apart from numbers ("WAL-MART #2460" and "#1021" are two payees to Firefly), then by the ones that start
     alike, which must all agree. */
  habit(g: RawGroup): Habit | null {
    const ps = parts(g), t = ps[0];
    if (ps.length !== 1 || !isMoney(t) || t.category_name) return null;
    const o = other(t); if (o.anyone || this.splits(t)) return null;
    const own = this.get(this.payee, t.type + '#' + o.id), same = this.get(this.same, t.type + ':' + words(o.name).join(' ')), like = words(o.name).length ? this.get(this.like, askKey(t)) : [];
    const by = own.length >= AGREE ? own.slice(0, AGREE) : same.length >= AGREE ? same.slice(0, AGREE) : like.length >= AGREE ? like : [];
    if (!by.length || by.some(v => v.cat !== by[0].cat)) return null;
    const last = by.slice(0, AGREE), bud = last[0].bud;
    return { cat: by[0].cat, bud: t.type === 'withdrawal' && !t.budget_id && last.every(v => v.bud === bud) ? bud : '' };
  }
  /* Categories to offer for one it asks about, best guess first: what this payee, then similar names, went to (seen). Topped
     up with the ones you use most, which say nothing about this one. */
  suggest(t: RawPart, n = 3): { cat: string, seen: boolean }[] {
    const score = new Map<string, number>(), o = other(t), w = words(o.anyone ? t.description : o.name), d = words(t.description);
    const count = (votes: Vote[], weight: number) => { for (const v of votes) score.set(v.cat, (score.get(v.cat) || 0) + weight / votes.length); };
    if (!o.anyone) count(this.get(this.payee, t.type + '#' + o.id), 3);
    count(this.get(this.like, askKey(t)), 2); count(this.get(this.mixed, askKey(t)), 2);
    if (d.length && d.slice(0, 2).join(' ') !== w.slice(0, 2).join(' ')) count(this.get(this.text, t.type + ':' + d.slice(0, 2).join(' ')), 2);
    if (w.length) count(this.get(this.word, t.type + ':' + w[0]), .7);
    const seen = new Set(score.keys()); count(this.get(this.all, t.type), .01);
    return [...score].map(([cat, v]) => ({ cat, v, seen: seen.has(cat) })).sort((a, b) => +b.seen - +a.seen || b.v - a.v || a.cat.localeCompare(b.cat)).slice(0, n).map(({ cat, seen }) => ({ cat, seen }));
  }
  // The budget that usually goes with a category: with this payee if it has been there, else anywhere
  budgetFor(t: RawPart, cat: string): string {
    if (t.type !== 'withdrawal') return '';
    const here = this.get(this.payee, t.type + '#' + other(t).id).filter(v => v.cat === cat), from = here.length ? here : this.get(this.all, t.type).filter(v => v.cat === cat);
    const n = new Map<string, number>(); for (const v of from) n.set(v.bud, (n.get(v.bud) || 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  }
}

/* ================= Doing it =================
   What was filed is kept in one Firefly preference, so every device sees the same list and nothing is stored outside Firefly.
   A transaction goes on that list before it is changed: if anything stops halfway, nothing was filed that you can't see. */
export type Filed = { g: string, j: string, c: string, b: string, t: number };      // transaction, its part, category, budget ('' when left alone), when (seconds)
// since: transactions added before this have been looked at. no: parts you undid, which are never filed again
export type Filing = { on: boolean, since: string, log: Filed[], no: string[] };
export type Reply = { status: number, text: string, date?: string | null };
export type Send = (method: string, path: string, query: string, body: string) => Promise<Reply>;
export const PREF = 'money_filing', LOG_MAX = 200, NO_MAX = 300, RUN_MAX = 100;
// How far back it looks, for the server and the To do page alike
export const HISTORY_DAYS = 390;
const PARALLEL = 3, CHUNK = 12, ROWS = 500, MAX_PAGES = 12;
const ID = /^\d{1,20}$/, isId = (v: unknown): v is string => typeof v === 'string' && ID.test(v);
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function readFiling(data: unknown): Filing {
  let d: Partial<Filing> = {};
  try { d = (typeof data === 'string' ? JSON.parse(data) : data) || {}; } catch { /* not ours: start over */ }
  return {
    on: d.on === true, since: typeof d.since === 'string' && Number.isFinite(Date.parse(d.since)) ? d.since : '',
    log: (Array.isArray(d.log) ? d.log : []).filter(e => e && isId(e.g) && isId(e.j) && typeof e.c === 'string' && e.c && typeof e.b === 'string' && Number.isFinite(e.t)).slice(-LOG_MAX),
    no: (Array.isArray(d.no) ? d.no : []).filter(isId).slice(-NO_MAX),
  };
}

export class Filer {
  private send: Send; private now: () => number; private queue: Promise<unknown> = Promise.resolve(); private looked = 0;
  constructor(send: Send, now: () => number = Date.now) { this.send = send; this.now = now; }
  // One thing at a time, so two of them never save over each other's list
  private one<T>(job: () => Promise<T>): Promise<T> { const p = this.queue.then(job, job); this.queue = p.catch(() => {}); return p; }
  // at: when it was answered, on Firefly's own clock (its created_at times are on that one). missing: not finding it is fine
  private async ask(method: string, path: string, query = '', body?: unknown, missing = false): Promise<{ data: any, meta?: any, at: number, none?: boolean }> {
    const r = await this.send(method, path, query, body === undefined ? '' : JSON.stringify(body)), at = Date.parse(r.date || '') || this.now();
    if (missing && r.status === 404) return { data: null, at, none: true };
    if (r.status < 200 || r.status > 299) throw Object.assign(new Error('Firefly answered ' + (r.status || 'nothing')), { status: r.status });
    let j: { data?: unknown, meta?: unknown } = {}; try { j = JSON.parse(r.text || '{}') || {}; } catch { throw new Error('Firefly’s answer wasn’t readable'); }
    return { data: j.data, meta: j.meta, at };
  }
  private async load(): Promise<{ s: Filing, at: number }> {
    const r = await this.ask('GET', '/preferences/' + PREF, '', undefined, true);
    return { s: readFiling(r.data?.attributes?.data), at: r.at };
  }
  private async save(s: Filing) {
    s.log = s.log.slice(-LOG_MAX); s.no = [...new Set(s.no)].slice(-NO_MAX);
    const data = JSON.stringify(s);
    if ((await this.ask('PUT', '/preferences/' + PREF, '', { data }, true)).none) await this.ask('POST', '/preferences', '', { name: PREF, data });
  }
  private async list(path: string, params: Record<string, string>): Promise<RawGroup[]> {
    const out: RawGroup[] = [];
    for (let page = 1, last = 1; page <= Math.min(last, MAX_PAGES); page++) {
      const r = await this.ask('GET', path, new URLSearchParams({ ...params, limit: String(ROWS), page: String(page) }).toString());
      last = +r.meta?.pagination?.total_pages || 1; out.push(...(Array.isArray(r.data) ? r.data : []));
    }
    return out;
  }

  // Doesn't wait for a run to finish: what it files goes on the list first, so the list is right at any moment
  state(): Promise<Filing> { return this.load().then(r => r.s); }
  setOn(on: boolean): Promise<Filing> {
    return this.one(async () => { const { s, at } = await this.load(); if (s.on !== on) { s.on = on; if (on) s.since = new Date(at).toISOString(); await this.save(s); } return s; });
  }
  /* Looks at what was added since last time, once each. wait: leave ones younger than this for the next run, so a rule or
     another tool that fills in categories itself gets there first. */
  run(wait = 0): Promise<Filing & { filed: number }> {
    return this.one(async () => {
      const { s, at } = await this.load(); if (!s.on) return { ...s, filed: 0 };
      const saved = Date.parse(s.since) || 0, from = Math.max(saved, this.looked) || at, upto = at - wait, no = new Set(s.no);
      const when = (g: RawGroup) => Math.floor((Date.parse(g.attributes?.created_at || '') || 0) / 1000) * 1000;
      // Firefly finds by whole days in its own time zone, so ask from the day before and pick by the exact time
      const found = await this.list('/search/transactions', { query: 'has_no_category:true created_at_after:' + day(from - 864e5) });
      const fresh = found.filter(g => when(g) >= Math.floor(from / 1000) * 1000 && when(g) <= upto && parts(g).length === 1 && isMoney(parts(g)[0]) && !no.has(String(parts(g)[0].transaction_journal_id)));
      let filed = 0;
      if (fresh.length) {
        const past = await this.history(at), todo: Filed[] = [];
        fresh.sort((a, b) => when(a) - when(b)).forEach(g => { const h = past.habit(g); if (h && todo.length < RUN_MAX) todo.push({ g: String(g.id), j: String(parts(g)[0].transaction_journal_id), c: h.cat, b: h.bud, t: 0 }); });
        filed = await this.apply(s, todo);
      }
      // How far it got is kept in Firefly after finding something, otherwise once a day is enough
      this.looked = Math.max(from, upto);
      if (fresh.length || this.looked - saved > 864e5) { s.since = new Date(this.looked).toISOString(); await this.save(s); }
      return { ...s, filed };
    });
  }
  // Money out and in over the past thirteen months or so
  private async history(at: number): Promise<Past> {
    const params = { start: day(at - HISTORY_DAYS * 864e5), end: day(at + 864e5) };
    return new Past((await Promise.all(['withdrawal', 'deposit'].map(type => this.list('/transactions', { ...params, type })))).flat());
  }
  // Files these ones now (To do's "File" button), with the category you saw there
  file(list: { g: string, j: string, c: string, b: string }[]): Promise<Filing & { filed: number }> {
    return this.one(async () => { const { s } = await this.load(); return { filed: await this.apply(s, list.map(x => ({ g: x.g, j: x.j, c: x.c, b: x.b, t: 0 }))), ...s }; });
  }
  private async apply(s: Filing, todo: Filed[]): Promise<number> {
    let n = 0;
    for (let i = 0; i < todo.length; i += CHUNK) {
      const ready: Filed[] = [];
      // Read each one again: someone may have filled it in since, and a search leaves out the other parts of a split
      await limited(todo.slice(i, i + CHUNK), PARALLEL, async e => {
        const g = (await this.ask('GET', '/transactions/' + e.g, '', undefined, true)).data as RawGroup | null, t = g && parts(g)[0];
        if (!t || parts(g).length !== 1 || !isMoney(t) || t.category_name || String(t.transaction_journal_id) !== e.j || s.log.some(x => x.j === e.j)) return;
        ready.push({ ...e, b: t.type === 'withdrawal' && !t.budget_id ? e.b : '', t: Math.floor(this.now() / 1000) });
      });
      if (!ready.length) continue;
      s.log.push(...ready); await this.save(s);
      const failed = new Set<string>(); let down: unknown = null;
      await limited(ready, PARALLEL, async e => {
        try { await this.ask('PUT', '/transactions/' + e.g, '', { apply_rules: false, transactions: [{ transaction_journal_id: e.j, category_name: e.c, ...(e.b ? { budget_id: e.b } : {}) }] }); n++; }
        catch (err) { failed.add(e.j); if ((err as { status?: number }).status !== 422) down = err; }      // 422: Firefly won't take this one, the others may be fine
      });
      if (failed.size) { s.log = s.log.filter(e => !failed.has(e.j)); await this.save(s); }
      if (down) throw down;
    }
    return n;
  }
  // Empties what was filled in, unless you have changed it since, and never files those again
  undo(ids: string[]): Promise<Filing & { undone: number }> {
    return this.one(async () => {
      const { s } = await this.load(), want = new Set(ids), gone = new Set<string>(); let undone = 0, down: unknown = null;
      await limited(s.log.filter(e => want.has(e.j)), PARALLEL, async e => {
        try { if (await this.empty(e)) undone++; gone.add(e.j); } catch (err) { down = err; }
      });
      s.log = s.log.filter(e => !gone.has(e.j)); s.no.push(...gone); if (gone.size) await this.save(s);
      if (down) throw down;
      return { ...s, undone };
    });
  }
  private async empty(e: Filed): Promise<boolean> {
    const g = (await this.ask('GET', '/transactions/' + e.g, '', undefined, true)).data as RawGroup | null, t = g && parts(g).find(x => String(x.transaction_journal_id) === e.j);
    if (!t || t.category_name !== e.c) return false;
    // Every part goes along: Firefly deletes the ones a save leaves out
    await this.ask('PUT', '/transactions/' + e.g, '', { apply_rules: false, ...(parts(g).length > 1 ? { group_title: g.attributes.group_title || t.description } : {}),
      transactions: parts(g).map(x => ({ transaction_journal_id: String(x.transaction_journal_id), ...(x === t ? { category_name: '', ...(e.b && String(t.budget_id || '') === e.b ? { budget_id: '0' } : {}) } : {}) })) });
    return true;
  }
  // "Looks right": takes everything filed up to then off the list
  seen(upto: number): Promise<Filing> {
    return this.one(async () => { const { s } = await this.load(), n = s.log.length; s.log = s.log.filter(e => e.t > upto); if (s.log.length !== n) await this.save(s); return s; });
  }
  /* One request from the app, as JSON: {on}, {run}, {file}, {undo} or {seen}; nothing for the list as it is. null: not one of those */
  handle(b: Record<string, unknown> | null): Promise<Filing & { filed?: number, undone?: number }> | null {
    if (!b) return this.state();
    if (typeof b.on === 'boolean') return this.setOn(b.on);
    if (b.run === true) return this.run();
    if (typeof b.seen === 'number' && Number.isFinite(b.seen)) return this.seen(b.seen);
    if (Array.isArray(b.undo) && b.undo.length && b.undo.length <= LOG_MAX && b.undo.every(isId)) return this.undo(b.undo);
    if (Array.isArray(b.file) && b.file.length && b.file.length <= RUN_MAX && b.file.every(x => x && isId(x.g) && isId(x.j) && typeof x.c === 'string' && x.c.trim() && x.c.length <= 255 && (x.b === '' || isId(x.b)))) return this.file(b.file);
    return null;
  }
}
// A few at a time. After a failure no more are started, and it is only reported once those under way have finished.
async function limited<T>(items: T[], n: number, fn: (x: T) => Promise<unknown>) {
  let i = 0; const failed: unknown[] = [];
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length && !failed.length) try { await fn(items[i++]); } catch (e) { failed.push(e); } }));
  if (failed.length) throw failed[0];
}
