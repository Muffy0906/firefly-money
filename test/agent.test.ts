// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync as read } from 'node:fs';
import core from '../app/agent-core.js';
import agent from '../app/agent.js';

const readFileSync = (path: string) => read(path, 'utf8');
type Call = { method: string, path: string, query: string, body: any };
// A pretend Firefly: records each call and answers with what the test says
function fake(answer: (c: Call) => { status: number, data: any } = () => ({ status: 200, data: { data: [] } })) {
  const calls: Call[] = [], wrote: any[] = [];
  return { calls, wrote, ctx: (scope: 'read' | 'write') => ({ scope, ff: async (method: string, path: string, query: string, body?: unknown) => { const c = { method, path, query, body }; calls.push(c); return answer(c); }, wrote: (e: any) => { wrote.push(e); } }) };
}
const text = (r: any) => r.content[0].text as string;

describe('agent tools', () => {
  it('shows a read-only token only the tools that read', () => {
    const names = (s: string) => core.listTools(s).map(t => t.name);
    expect(names('read')).toEqual(['money_overview', 'money_list', 'money_get', 'money_search', 'money_insights']);
    expect(names('write')).toContain('money_delete');
    expect(core.listTools('write').find(t => t.name === 'money_delete')!.annotations.destructiveHint).toBe(true);
  });
  it('refuses a change from a read-only token before reaching Firefly', async () => {
    const f = fake();
    const r = await core.callTool('money_add_transaction', { amount: '5', description: 'x', account: '1' }, f.ctx('read'));
    expect(r.isError).toBe(true);
    expect(text(r)).toMatch(/read-only/);
    expect(f.calls).toEqual([]);
  });
  it('lists with filters, and cuts an answer down to the plain fields', async () => {
    const f = fake(() => ({ status: 200, data: { data: [{ id: '3', type: 'accounts', attributes: { name: 'Checking', created_at: 'x', current_balance: '10.00' } }], meta: { pagination: { current_page: 1, total_pages: 2, total: 80 } }, links: {} } }));
    const r = await core.callTool('money_list', { resource: 'transactions', query: { start: '2026-01-01', end: '2026-01-31', type: 'withdrawal' } }, f.ctx('read'));
    expect(f.calls[0]).toEqual({ method: 'GET', path: '/transactions', query: 'start=2026-01-01&end=2026-01-31&type=withdrawal&limit=50', body: undefined });
    expect(JSON.parse(text(r))).toEqual({ data: [{ id: '3', name: 'Checking', current_balance: '10.00' }], page: { number: 1, of: 2, total: 80 } });
  });
  it('only reaches the allowed resources, with plain ids and filters', async () => {
    const f = fake();
    for (const a of [{ resource: 'users' }, { resource: 'accounts', id: '../x' }, { resource: 'accounts', id: '1', sub: 'secrets' }, { resource: 'accounts', query: { 'a/b': 1 } }, { resource: 'accounts', query: { x: { y: 1 } } }]) {
      const r = await core.callTool('money_list', a, f.ctx('write'));
      expect(r.isError).toBe(true);
    }
    expect(f.calls).toEqual([]);
    expect((await core.callTool('money_create', { resource: 'currencies', body: {} }, f.ctx('write'))).isError).toBe(true);
    expect((await core.callTool('money_create', { resource: 'accounts', id: '1', sub: 'transactions', body: {} }, f.ctx('write'))).isError).toBe(true);
  });
  it('builds a quick-add expense the way Firefly wants it, and reports the change', async () => {
    const f = fake(() => ({ status: 200, data: { data: { id: '9', type: 'transactions', attributes: { transactions: [] } } } }));
    const r = await core.callTool('money_add_transaction', { amount: '12,50', description: ' Lunch ', account: 'Checking', other: 'Burrito Bar', category: 'Dining', tags: ['work'], date: '2026-03-02' }, f.ctx('write'));
    expect(r.isError).toBeUndefined();
    expect(f.calls[0].method).toBe('POST');
    expect(f.calls[0].body).toMatchObject({ apply_rules: true, transactions: [{ type: 'withdrawal', amount: '12.50', description: 'Lunch', source_name: 'Checking', destination_name: 'Burrito Bar', category_name: 'Dining', tags: ['work'], date: '2026-03-02' }] });
    expect(f.wrote).toEqual([{ tool: 'money_add_transaction', what: 'add withdrawal', status: 200, ok: true }]);
    await core.callTool('money_add_transaction', { type: 'transfer', amount: '5', description: 'Move', account: '1', other: '2' }, f.ctx('write'));
    expect(f.calls[1].body.transactions[0]).toMatchObject({ type: 'transfer', source_id: '1', destination_id: '2' });
    expect(text(await core.callTool('money_add_transaction', { amount: '-5', description: 'x', account: '1' }, f.ctx('write')))).toMatch(/positive number/);
  });
  it('does not delete without confirm, and says what Firefly refused', async () => {
    const f = fake(() => ({ status: 422, data: { message: 'The given data was invalid.', errors: { amount: ['Too small.'] } } }));
    expect(text(await core.callTool('money_delete', { resource: 'bills', id: '2' }, f.ctx('write')))).toMatch(/confirm/);
    expect(f.calls).toEqual([]);
    const r = await core.callTool('money_delete', { resource: 'bills', id: '2', confirm: true }, f.ctx('write'));
    expect(f.calls[0].method).toBe('DELETE');
    expect(r.isError).toBe(true);
    expect(text(r)).toContain('amount: Too small.');
    expect(f.wrote[0].ok).toBe(false);
  });
  it('totals insights and builds the overview', async () => {
    const f = fake(c => c.path === '/summary/basic' ? { status: 200, data: { 'spent-in-USD': { value: '-5' } } } : { status: 200, data: { data: [{ id: '1', attributes: { name: 'Checking', type: 'asset', current_balance: '90', currency_code: 'USD', active: true } }] } });
    const o = JSON.parse(text(await core.callTool('money_overview', { start: '2026-02-01', end: '2026-02-10' }, f.ctx('read'))));
    expect(o.period).toEqual({ start: '2026-02-01', end: '2026-02-10' });
    expect(o.accounts[0]).toMatchObject({ name: 'Checking', balance: '90' });
    await core.callTool('money_insights', { kind: 'expense', by: 'category', start: '2026-02-01', end: '2026-02-28' }, f.ctx('read'));
    expect(f.calls.pop()).toMatchObject({ path: '/insight/expense/category', query: 'start=2026-02-01&end=2026-02-28' });
    expect((await core.callTool('money_insights', { kind: 'x', by: 'category', start: '2026-02-01', end: '2026-02-28' }, f.ctx('read'))).isError).toBe(true);
  });
  it('speaks MCP', async () => {
    const f = fake(), c = f.ctx('read');
    const init = await core.rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }, c);
    expect(init!.result.protocolVersion).toBe('2025-03-26');
    expect(init!.result.capabilities).toEqual({ tools: { listChanged: false } });
    expect(await core.rpc({ jsonrpc: '2.0', method: 'notifications/initialized' }, c)).toBeNull();
    expect((await core.rpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, c))!.result.tools.length).toBe(5);
    expect((await core.rpc({ jsonrpc: '2.0', id: 3, method: 'nope' }, c))!.error.code).toBe(-32601);
    expect((await core.rpc({ id: 4 }, c))!.error.code).toBe(-32600);
    const call = await core.rpc({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'money_get', arguments: { resource: 'accounts', id: '1' } } }, c);
    expect(call!.result.content[0].type).toBe('text');
  });
  it('checks the plain HTTP twin: reads for anyone with a token, changes only for read-write, only on allowed paths', () => {
    expect(core.restPath('GET', 'accounts/1/transactions', 'read')).toEqual({ path: '/accounts/1/transactions' });
    expect(core.restPath('GET', 'users', 'write').error).toBeTruthy();
    expect(core.restPath('GET', 'accounts/../users', 'write').error).toBeTruthy();
    expect(core.restPath('POST', 'budgets', 'read').status).toBe(403);
    expect(core.restPath('POST', 'budgets/2/limits', 'write')).toEqual({ path: '/budgets/2/limits', write: true });
    expect(core.restPath('DELETE', 'currencies/USD', 'write').status).toBe(403);
    expect(core.restPath('PUT', 'accounts/1/transactions', 'write').status).toBe(403);
    expect(core.restPath('PATCH', 'accounts', 'write').status).toBe(405);
  });
});

/* ---- the nginx side: the switch, tokens, limits and the audit log ---- */
function dictionary() {
  const m = new Map<string, number>();
  return { get: (k: string) => m.get(k), set: (k: string, v: number) => { m.set(k, v); }, delete: (k: string) => m.delete(k),
    incr: (k: string, by: number, init: number) => { const n = (m.has(k) ? m.get(k)! : init) + by; m.set(k, n); return n; } };
}
const g = globalThis as any;
let n = 0;
function req(method: string, o: { body?: unknown, auth?: string, uri?: string, args?: string, firefly?: (path: string, method: string) => { status: number, data: unknown } } = {}) {
  const calls: { uri: string, method: string, args: string, body: any }[] = [];
  const r: any = { method, uri: o.uri || '/agent/mcp', variables: { args: o.args || '' }, requestText: typeof o.body === 'string' ? o.body : JSON.stringify(o.body ?? ''), headersIn: { Authorization: o.auth || '' }, headersOut: {}, status: 0, text: '', calls };
  r.return = (s: number, t = '') => { r.status = s; r.text = t; };
  r.subrequest = async (uri: string, x: { method: string, args: string, body?: string }) => {
    calls.push({ uri, method: x.method, args: x.args, body: x.body ? JSON.parse(x.body) : null });
    const a = (o.firefly || (() => ({ status: 200, data: { data: [] } })))(uri.replace('/__firefly/api/v1', ''), x.method);
    return { status: a.status, responseText: JSON.stringify(a.data) };
  };
  return r;
}
const admin = (body?: unknown) => { const r = req(body === undefined ? 'GET' : 'POST', { body }); agent.admin(r); return { r, json: r.text ? JSON.parse(r.text) : null }; };
const rpcCall = (name: string, args: unknown, id = 1) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });

beforeEach(() => {
  g.ngx = { shared: { money_agent: dictionary(), money_agent_rate: dictionary() } };
  g.process.env.MONEY_DATA = '/tmp/money-agent-test-' + Date.now() + '-' + Math.random().toString(36).slice(2) + '-' + (n++);
  g.process.env.DASH_PASSWORD = 'correct horse'; g.process.env.FIREFLY_TOKEN = 'firefly-secret-token';
});

describe('agent.js', () => {
  it('is closed until switched on: 404 for everyone, even with a valid token', async () => {
    const made = admin({ create: { name: 'A', scope: 'write' } }).json.secret as string;
    let r = req('POST', { auth: 'Bearer ' + made, body: { jsonrpc: '2.0', id: 1, method: 'ping' } });
    await agent.mcp(r);
    expect(r.status).toBe(404);
    r = req('GET', { auth: 'Bearer ' + made, uri: '/agent/api/v1/accounts' });
    await agent.rest(r);
    expect(r.status).toBe(404);
    expect(r.calls).toEqual([]);
  });
  it('lets only a good token in once it is on, and keeps only its hash', async () => {
    admin({ enabled: true });
    const s = admin({ create: { name: '  Claude <b> ', scope: 'read' } });
    expect(s.json.secret).toMatch(/^mfa_[A-Za-z0-9_-]{40}$/);
    expect(s.json.tokens[0]).toMatchObject({ name: 'Claude b', scope: 'read' });
    const saved = readFileSync(g.process.env.MONEY_DATA + '/agent.json');
    expect(saved).not.toContain(s.json.secret);
    expect(saved).not.toContain('firefly-secret-token');
    const ping = { jsonrpc: '2.0', id: 1, method: 'ping' };
    let r = req('POST', { body: ping }); await agent.mcp(r); expect(r.status).toBe(401);
    r = req('POST', { auth: 'Bearer mfa_' + 'x'.repeat(40), body: ping }); await agent.mcp(r); expect(r.status).toBe(401);
    r = req('POST', { auth: 'Bearer firefly-secret-token', body: ping }); await agent.mcp(r); expect(r.status).toBe(401);
    r = req('POST', { auth: 'Bearer ' + s.json.secret, body: ping }); await agent.mcp(r); expect(r.status).toBe(200);
    expect(admin().json.tokens[0].used).toBeGreaterThan(0);
    // a new Firefly token makes every agent token stop working
    g.process.env.FIREFLY_TOKEN = 'another-token';
    r = req('POST', { auth: 'Bearer ' + s.json.secret, body: ping }); await agent.mcp(r); expect(r.status).toBe(401);
  });
  it('removes a token the moment it is revoked, and the switch turns everything off again', async () => {
    admin({ enabled: true });
    const t = admin({ create: { name: 'A', scope: 'read' } });
    const ping = { jsonrpc: '2.0', id: 1, method: 'ping' };
    admin({ revoke: t.json.tokens[0].id });
    let r = req('POST', { auth: 'Bearer ' + t.json.secret, body: ping }); await agent.mcp(r); expect(r.status).toBe(401);
    const u = admin({ create: { name: 'B', scope: 'read' } });
    admin({ enabled: false });
    r = req('POST', { auth: 'Bearer ' + u.json.secret, body: ping }); await agent.mcp(r); expect(r.status).toBe(404);
  });
  it('cannot be switched on without a dashboard password', () => {
    g.process.env.DASH_PASSWORD = '';
    expect(admin({ enabled: true }).r.status).toBe(409);
  });
  it('keeps a read-only token from changing anything, over MCP and HTTP', async () => {
    admin({ enabled: true });
    const k = admin({ create: { name: 'R', scope: 'read' } }).json.secret;
    let r = req('POST', { auth: 'Bearer ' + k }); r.requestText = JSON.stringify(rpcCall('money_delete', { resource: 'bills', id: '1', confirm: true })); await agent.mcp(r);
    expect(JSON.parse(r.text).result.isError).toBe(true);
    r = req('DELETE', { auth: 'Bearer ' + k, uri: '/agent/api/v1/bills/1' }); await agent.rest(r);
    expect(r.status).toBe(403);
    expect(r.calls).toEqual([]);
  });
  it('writes through Firefly, counts the change for the app, logs it without amounts, and limits how fast', async () => {
    admin({ enabled: true });
    const k = admin({ create: { name: 'W', scope: 'write' } }).json.secret;
    expect(agent.changes()).toBe('');
    const add = { amount: '99.99', description: 'Secret purchase', account: '1' };
    const r = req('POST', { auth: 'Bearer ' + k }); r.requestText = JSON.stringify(rpcCall('money_add_transaction', add));
    await agent.mcp(r);
    expect(r.calls[0]).toMatchObject({ uri: '/__firefly/api/v1/transactions', method: 'POST' });
    expect(agent.changes()).toMatch(/\.1$/);
    const log = admin().json.log;
    expect(log[0]).toMatchObject({ who: 'W', tool: 'money_add_transaction', what: 'add withdrawal', ok: true });
    expect(JSON.stringify(log)).not.toContain('99.99');
    expect(JSON.stringify(log)).not.toContain('Secret');
    // reads don't count as changes
    const g1 = req('POST', { auth: 'Bearer ' + k }); g1.requestText = JSON.stringify(rpcCall('money_list', { resource: 'accounts' })); await agent.mcp(g1);
    expect(agent.changes()).toMatch(/\.1$/);
    // too many changes in a minute
    let refused = 0;
    for (let i = 0; i < 40; i++) {
      const w = req('POST', { auth: 'Bearer ' + k }); w.requestText = JSON.stringify(rpcCall('money_add_transaction', add, i + 2)); await agent.mcp(w);
      if (/Too many changes/.test(w.text)) refused++;
    }
    expect(refused).toBeGreaterThan(5);
  });
  it('passes REST calls to Firefly and answers as Firefly does', async () => {
    admin({ enabled: true });
    const k = admin({ create: { name: 'W', scope: 'write' } }).json.secret;
    let r = req('GET', { auth: 'Bearer ' + k, uri: '/agent/api/v1/accounts/1/transactions', args: 'limit=5', firefly: () => ({ status: 200, data: { data: [] } }) });
    await agent.rest(r);
    expect(r.calls[0]).toEqual({ uri: '/__firefly/api/v1/accounts/1/transactions', method: 'GET', args: 'limit=5', body: null });
    expect(r.status).toBe(200);
    r = req('PUT', { auth: 'Bearer ' + k, uri: '/agent/api/v1/categories/4', body: { name: 'Fun' }, firefly: () => ({ status: 422, data: { message: 'no' } }) });
    await agent.rest(r);
    expect(r.status).toBe(422);
    expect(admin().json.log[0]).toMatchObject({ tool: 'rest', what: 'PUT categories', ok: false, status: 422 });
    r = req('GET', { auth: 'Bearer ' + k, uri: '/agent/api/v1/users' }); await agent.rest(r);
    expect(r.status).toBe(404);
  });
});