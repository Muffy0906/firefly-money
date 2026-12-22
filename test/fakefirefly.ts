// A small stand-in for Firefly III that treats transactions the way the real one does (checked against 6.7.23): a save deletes
// the parts it leaves out, an empty category_name and a budget_id of 0 clear those, a search gives only the parts that match,
// and created_at_after counts whole days. Used by the filing tests here and in gateway/.
export type Part = { transaction_journal_id: string, type: string, date: string, amount: string, description: string, source_id: string, source_name: string, destination_id: string, destination_name: string, category_name: string | null, budget_id: string | null };
export type Group = { id: string, attributes: { created_at: string, group_title: string | null, transactions: Part[] } };

export class FakeFirefly {
  tx: Group[] = []; prefs = new Map<string, string>(); calls: string[] = []; now = Date.parse('2026-12-22T12:00:00Z');
  refuse: (method: string, path: string) => number | undefined = () => undefined;      // the status to answer with instead
  // What a transaction was: payee name (the same name is the same account), category, days ago
  add(payee: string, cat: string | (string | null)[] | null, daysAgo = 1, more: Partial<Part> & { created?: string } = {}): Group {
    const id = String(this.tx.length + 1), { created, ...rest } = more, cats = Array.isArray(cat) ? cat : [cat], at = new Date(this.now - daysAgo * 864e5).toISOString();
    const g: Group = { id, attributes: { created_at: created ?? at, group_title: cats.length > 1 ? 'Split ' + id : null, transactions: cats.map((c, i) => ({
      transaction_journal_id: id + String(i), type: 'withdrawal', date: at, amount: '10.00', description: payee, source_id: '1', source_name: 'Checking', destination_id: String(1000 + this.account(payee)), destination_name: payee, category_name: c, budget_id: null, ...rest })) } };
    this.tx.push(g); return g;
  }
  private names: string[] = [];
  private account(name: string) { let i = this.names.indexOf(name); if (i < 0) i = this.names.push(name) - 1; return i; }
  cat(g: Group) { return this.tx.find(x => x.id === g.id)!.attributes.transactions.map(t => t.category_name); }
  filing() { return JSON.parse(this.prefs.get('money_filing') || 'null'); }
  send = async (method: string, path: string, query: string, body: string): Promise<{ status: number, text: string, date: string }> => {
    this.calls.push(method + ' ' + path); await Promise.resolve();
    const no = this.refuse(method, path), reply = (status: number, data?: unknown, meta?: unknown) => ({ status, text: JSON.stringify({ data, meta }), date: new Date(this.now).toUTCString() });
    if (no) return reply(no);
    const q = new URLSearchParams(query), b = body ? JSON.parse(body) : {}, id = /^\/transactions\/(\d+)$/.exec(path)?.[1], pref = /^\/preferences\/(\w+)$/.exec(path)?.[1];
    const paged = (list: unknown[]) => { const n = +(q.get('limit') || 50), p = +(q.get('page') || 1); return reply(200, list.slice((p - 1) * n, p * n), { pagination: { total_pages: Math.max(1, Math.ceil(list.length / n)) } }); };
    if (pref) {
      if (!this.prefs.has(pref)) return reply(404);
      if (method === 'PUT') this.prefs.set(pref, b.data);
      return reply(200, { attributes: { name: pref, data: this.prefs.get(pref) } });
    }
    if (path === '/preferences' && method === 'POST') { this.prefs.set(b.name, b.data); return reply(200, {}); }
    if (path === '/search/transactions') {
      const after = /created_at_after:(\S+)/.exec(q.get('query') || '')?.[1] || '';
      return paged(this.tx.filter(g => g.attributes.created_at.slice(0, 10) >= after).map(g => ({ ...g, attributes: { ...g.attributes, transactions: g.attributes.transactions.filter(t => !t.category_name) } })).filter(g => g.attributes.transactions.length));
    }
    if (path === '/transactions') return paged(this.tx.filter(g => { const t = g.attributes.transactions[0], d = t.date.slice(0, 10); return t.type === q.get('type') && d >= q.get('start')! && d <= q.get('end')!; }));
    const g = this.tx.find(x => x.id === id); if (!g) return reply(404);
    if (method === 'PUT') g.attributes.transactions = g.attributes.transactions.flatMap(t => {
      const p = b.transactions.find((x: Part) => x.transaction_journal_id === t.transaction_journal_id); if (!p) return [];
      return [{ ...t, ...('category_name' in p ? { category_name: p.category_name || null } : {}), ...('budget_id' in p ? { budget_id: p.budget_id === '0' ? null : p.budget_id } : {}) }];
    });
    return reply(200, g);
  };
}
