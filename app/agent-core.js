// What an AI agent can do, as an MCP server's tools. Plain JavaScript with no nginx in it, so the same code runs
// in nginx (njs, via app/agent.js), in the online demo (against made-up data) and in the tests.
//
// An agent talks to Money in MCP (JSON-RPC 2.0) or through the REST twin. Both end in ff(method, path, query,
// body), which the caller supplies: in nginx it's the internal Firefly proxy, so the Firefly token never reaches
// an agent. Only the resources below can be reached, and a read-only token can't call a tool that changes data.
//
// njs supports less JavaScript than a browser: no for…of, and no await inside a call's arguments.

const VERSION = '1';
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];

// What each Firefly III resource is called here → its path. `ro` ones can only be read.
const RESOURCES = {
  accounts: '/accounts', transactions: '/transactions', budgets: '/budgets', categories: '/categories', bills: '/bills',
  'piggy-banks': '/piggy-banks', recurrences: '/recurrences', rules: '/rules', 'rule-groups': '/rule-groups', tags: '/tags',
  currencies: '/currencies',
};
const READ_ONLY = ['currencies'];
// The lists inside one item that can be read (accounts/5/transactions), and the one that can be changed (budget limits)
const SUBS = {
  accounts: ['transactions', 'piggy-banks'], budgets: ['limits', 'transactions'], categories: ['transactions'], bills: ['transactions'],
  tags: ['transactions'], 'piggy-banks': ['events'], recurrences: ['transactions'], 'rule-groups': ['rules'],
};
const SUB_WRITE = { budgets: ['limits'] };
// The reports Firefly can total up (kind/by), and what the REST twin lets through besides the resources
const KINDS = ['expense', 'income', 'transfer'];
const BYS = ['total', 'category', 'budget', 'tag', 'bill', 'asset', 'expense', 'revenue'];

const ID = /^[A-Za-z0-9][A-Za-z0-9 _.@-]{0,99}$/;
const QKEY = /^[a-z_]{1,40}(\[\])?$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_REPLY = 60000;

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const pad = n => (n < 10 ? '0' : '') + n;
const day = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const enc = s => encodeURIComponent(String(s));

const bad = m => { const e = new Error(m); e.bad = true; throw e; };

// "accounts" → "/accounts", "budgets" + id 3 + sub "limits" → "/budgets/3/limits"
function pathFor(a, write) {
  const res = a.resource;
  if (typeof res !== 'string' || !RESOURCES[res]) bad('resource must be one of: ' + Object.keys(RESOURCES).join(', '));
  if (write && READ_ONLY.indexOf(res) >= 0) bad(res + ' can only be read');
  let p = RESOURCES[res];
  if (a.id !== undefined && a.id !== null && a.id !== '') {
    if (!ID.test(String(a.id))) bad('id is not valid');
    p += '/' + enc(a.id);
  }
  if (a.sub) {
    if (!a.id) bad('sub needs an id');
    if ((SUBS[res] || []).indexOf(a.sub) < 0) bad(res + ' has no "' + a.sub + '" list');
    if (write && (SUB_WRITE[res] || []).indexOf(a.sub) < 0) bad('"' + a.sub + '" can only be read');
    p += '/' + a.sub;
    if (a.sub_id !== undefined && a.sub_id !== null && a.sub_id !== '') {
      if (!ID.test(String(a.sub_id))) bad('sub_id is not valid');
      p += '/' + enc(a.sub_id);
    }
  }
  return p;
}
// Only plain filters (page, limit, start, end, type, date, ...) go through to Firefly
function query(q, limit) {
  const out = [];
  if (q === undefined || q === null) q = {};
  if (!isObj(q)) bad('query must be an object like {"start":"2026-01-01","end":"2026-01-31"}');
  Object.keys(q).forEach(k => {
    if (!QKEY.test(k)) bad('"' + k + '" is not a valid filter name');
    const v = q[k];
    (Array.isArray(v) ? v : [v]).forEach(x => {
      if (x === undefined || x === null || x === '') return;
      if (typeof x === 'object') bad('filter "' + k + '" must be a plain value');
      out.push(enc(k) + '=' + enc(x));
    });
  });
  if (limit && !Object.prototype.hasOwnProperty.call(q, 'limit')) out.push('limit=' + limit);
  return out.join('&');
}

// Firefly's JSON:API answer without the wrapping: {id, ...attributes}; a page's totals stay in "page"
function slim(x) {
  if (Array.isArray(x)) return x.map(slim);
  if (!isObj(x)) return x;
  if (isObj(x.attributes) && x.id !== undefined) {
    const o = { id: x.id };
    Object.keys(x.attributes).forEach(k => { if (k !== 'created_at' && k !== 'updated_at') o[k] = x.attributes[k]; });
    return o;
  }
  const o = {};
  Object.keys(x).forEach(k => {
    if (k === 'links') return;
    if (k === 'meta' && isObj(x.meta) && x.meta.pagination) { o.page = { number: x.meta.pagination.current_page, of: x.meta.pagination.total_pages, total: x.meta.pagination.total }; return; }
    o[k] = k === 'data' ? slim(x.data) : x[k];
  });
  return o;
}
function text(v) {
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > MAX_REPLY ? s.slice(0, MAX_REPLY) + '\n… cut off at ' + MAX_REPLY + ' characters. Ask for fewer rows (limit, page) or a shorter date range.' : s;
}
const ok = v => ({ content: [{ type: 'text', text: text(v) }] });
const fail = m => ({ content: [{ type: 'text', text: m }], isError: true });

// What Firefly says when it refuses: its message and the fields it complains about
function why(res) {
  const d = res.data || {};
  const fields = isObj(d.errors) ? Object.keys(d.errors).map(k => k + ': ' + [].concat(d.errors[k]).join(' ')).join('; ') : '';
  return 'Firefly answered ' + res.status + (d.message ? ': ' + d.message : '') + (fields ? ' (' + fields + ')' : '');
}
// Runs one Firefly call; a refusal becomes the tool's error text. Writes are reported to ctx.wrote so the app can refresh.
async function run(ctx, tool, method, path, q, body, what) {
  const res = await ctx.ff(method, path, q || '', body);
  const good = res.status >= 200 && res.status < 300;
  if (method !== 'GET' && ctx.wrote) await ctx.wrote({ tool, what: what || method + ' ' + path, status: res.status, ok: good });
  return good ? ok(slim(res.data === undefined ? null : res.data)) : fail(why(res));
}

const RES_ENUM = { type: 'string', enum: Object.keys(RESOURCES) };
const SCHEMA = {
  list: { type: 'object', required: ['resource'], properties: {
    resource: RES_ENUM,
    id: { type: 'string', description: 'With sub: the item whose list to read (e.g. an account id for its transactions).' },
    sub: { type: 'string', description: 'A list inside the item: transactions, limits (budgets), events (piggy-banks), rules (rule-groups), piggy-banks (accounts).' },
    query: { type: 'object', description: 'Filters: page, limit (default 50), start and end (YYYY-MM-DD), type (e.g. withdrawal, deposit, transfer, asset, expense, liabilities) and the like.' } } },
  get: { type: 'object', required: ['resource', 'id'], properties: { resource: RES_ENUM, id: { type: 'string' }, query: { type: 'object' } } },
  search: { type: 'object', required: ['query'], properties: {
    query: { type: 'string', description: 'Firefly search syntax, e.g. "category_is:Groceries amount_more:50 date_after:2026-01-01" or just a word in the description.' },
    page: { type: 'integer' }, limit: { type: 'integer' } } },
  insights: { type: 'object', required: ['kind', 'by', 'start', 'end'], properties: {
    kind: { type: 'string', enum: KINDS }, by: { type: 'string', enum: BYS, description: 'What to group by. "total" is one number per currency. expense can group by expense (payees) and income by revenue (sources).' },
    start: { type: 'string', description: 'YYYY-MM-DD' }, end: { type: 'string', description: 'YYYY-MM-DD' }, query: { type: 'object', description: 'Optional extra filters, e.g. {"accounts[]":["1"]}.' } } },
  overview: { type: 'object', properties: { start: { type: 'string', description: 'YYYY-MM-DD, default the 1st of this month' }, end: { type: 'string', description: 'YYYY-MM-DD, default today' } } },
  add: { type: 'object', required: ['amount', 'description', 'account'], properties: {
    type: { type: 'string', enum: ['withdrawal', 'deposit', 'transfer'], description: 'Default withdrawal (an expense).' },
    amount: { type: 'string', description: 'A positive number, e.g. "12.50".' }, description: { type: 'string' },
    account: { type: 'string', description: 'Your account the money moves in or out of: its name or id.' },
    other: { type: 'string', description: 'The payee (withdrawal), the source (deposit) or the other account (transfer): a name or an id.' },
    date: { type: 'string', description: 'YYYY-MM-DD or a full date and time. Default now.' },
    category: { type: 'string' }, budget: { type: 'string' }, tags: { type: 'array', items: { type: 'string' } }, notes: { type: 'string' },
    currency: { type: 'string', description: 'Three-letter code, if not the account’s own.' } } },
  create: { type: 'object', required: ['resource', 'body'], properties: {
    resource: RES_ENUM, id: { type: 'string', description: 'With sub "limits": the budget to add a limit to.' }, sub: { type: 'string', enum: ['limits'] },
    body: { type: 'object', description: 'The fields Firefly III’s API takes for this resource. A transaction is {"transactions":[{type, date, amount, description, source_name/source_id, destination_name/destination_id, ...}]}.' } } },
  update: { type: 'object', required: ['resource', 'id', 'body'], properties: {
    resource: RES_ENUM, id: { type: 'string' }, sub: { type: 'string', enum: ['limits'] }, sub_id: { type: 'string' },
    body: { type: 'object', description: 'Only the fields to change.' } } },
  del: { type: 'object', required: ['resource', 'id', 'confirm'], properties: {
    resource: RES_ENUM, id: { type: 'string' }, sub: { type: 'string', enum: ['limits'] }, sub_id: { type: 'string' },
    confirm: { type: 'boolean', description: 'Must be true. Deleting can’t be undone.' } } },
};

// An account by id, or by name (the first asset or liability account with that name)
const named = v => /^\d+$/.test(String(v)) ? { id: String(v) } : { name: String(v) };

const TOOLS = [
  { name: 'money_overview', write: false, desc: 'Where things stand: Firefly’s summary for the period (spent, earned, bills, net worth) and every asset and liability account with its balance. Start here.', schema: SCHEMA.overview,
    async call(a, ctx) {
      const t = new Date(), start = a.start || day(new Date(t.getFullYear(), t.getMonth(), 1)), end = a.end || day(t);
      if (!DAY.test(start) || !DAY.test(end)) bad('start and end must be YYYY-MM-DD');
      const sum = await ctx.ff('GET', '/summary/basic', 'start=' + start + '&end=' + end);
      const accounts = [], types = ['asset', 'liabilities'];
      for (let i = 0; i < types.length; i++) {
        const r = await ctx.ff('GET', '/accounts', 'type=' + types[i] + '&limit=500');
        if (r.status !== 200) return fail(why(r));
        ((r.data && r.data.data) || []).forEach(x => {
          const o = x.attributes || {};
          if (o.active !== false) accounts.push({ id: x.id, name: o.name, type: o.type, role: o.account_role, balance: o.current_balance, currency: o.currency_code, as_of: o.current_balance_date });
        });
      }
      if (sum.status !== 200) return fail(why(sum));
      return ok({ period: { start, end }, summary: sum.data, accounts });
    } },
  { name: 'money_list', write: false, desc: 'List items of one kind: accounts, transactions, budgets, categories, bills, piggy-banks, recurrences, rules, rule-groups, tags or currencies. Use id and sub for a list inside one item (an account’s transactions, a budget’s limits). Transactions need start and end dates to be useful.', schema: SCHEMA.list,
    call: (a, ctx) => run(ctx, 'money_list', 'GET', pathFor(a, false), query(a.query, 50)) },
  { name: 'money_get', write: false, desc: 'One item in full, by resource and id.', schema: SCHEMA.get,
    call: (a, ctx) => run(ctx, 'money_get', 'GET', pathFor(a, false), query(a.query)) },
  { name: 'money_search', write: false, desc: 'Search transactions with Firefly’s search syntax (description words, category_is:, budget_is:, amount_more:, date_after:, has_no_category:true, ...).', schema: SCHEMA.search,
    call(a, ctx) {
      if (typeof a.query !== 'string' || !a.query.trim() || a.query.length > 500) bad('query must be a search string of up to 500 characters');
      return run(ctx, 'money_search', 'GET', '/search/transactions', 'query=' + enc(a.query) + '&page=' + (+a.page || 1) + '&limit=' + Math.min(100, +a.limit || 50));
    } },
  { name: 'money_insights', write: false, desc: 'Totals for a period, grouped: how much was spent (expense), earned (income) or moved (transfer) by category, budget, tag, bill, account or in total.', schema: SCHEMA.insights,
    call(a, ctx) {
      if (KINDS.indexOf(a.kind) < 0 || BYS.indexOf(a.by) < 0) bad('kind is one of ' + KINDS.join(', ') + '; by is one of ' + BYS.join(', '));
      if (!DAY.test(String(a.start)) || !DAY.test(String(a.end))) bad('start and end must be YYYY-MM-DD');
      const extra = query(a.query);
      return run(ctx, 'money_insights', 'GET', '/insight/' + a.kind + '/' + a.by, 'start=' + a.start + '&end=' + a.end + (extra ? '&' + extra : ''));
    } },
  { name: 'money_add_transaction', write: true, desc: 'Add a transaction the easy way: an expense (default), income or transfer, with amount, description and your account. Rules run on it like any other transaction.', schema: SCHEMA.add,
    call(a, ctx) {
      const type = a.type || 'withdrawal';
      if (['withdrawal', 'deposit', 'transfer'].indexOf(type) < 0) bad('type must be withdrawal, deposit or transfer');
      const amt = String(a.amount === undefined ? '' : a.amount).trim();
      if (!/^\d+([.,]\d{1,8})?$/.test(amt) || !(parseFloat(amt.replace(',', '.')) > 0)) bad('amount must be a positive number like 12.50');
      if (typeof a.description !== 'string' || !a.description.trim() || a.description.length > 255) bad('description is needed (up to 255 characters)');
      if (a.account === undefined || a.account === '') bad('account is needed');
      if (a.date !== undefined && !/^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2})?.*)?$/.test(String(a.date))) bad('date must be YYYY-MM-DD or a date and time');
      const own = named(a.account), other = a.other ? named(a.other) : null, split = { type, amount: amt.replace(',', '.'), description: a.description.trim(),
        date: a.date ? String(a.date) : new Date().toISOString().replace(/\.\d+Z$/, 'Z') };
      const set = (side, v) => { if (v.id) split[side + '_id'] = v.id; else split[side + '_name'] = v.name; };
      if (type === 'withdrawal') { set('source', own); if (other) set('destination', other); }
      else if (type === 'deposit') { set('destination', own); if (other) set('source', other); }
      else { if (!other) bad('a transfer needs "other": the account it goes to'); set('source', own); set('destination', other); }
      if (a.category) split.category_name = String(a.category);
      if (a.budget) { if (/^\d+$/.test(String(a.budget))) split.budget_id = String(a.budget); else split.budget_name = String(a.budget); }
      if (Array.isArray(a.tags)) split.tags = a.tags.map(String);
      if (a.notes) split.notes = String(a.notes);
      if (a.currency) { if (!/^[A-Za-z]{3}$/.test(String(a.currency))) bad('currency is a three-letter code'); split.currency_code = String(a.currency).toUpperCase(); }
      return run(ctx, 'money_add_transaction', 'POST', '/transactions', '', { error_if_duplicate_hash: false, apply_rules: true, fire_webhooks: true, transactions: [split] }, 'add ' + type);
    } },
  { name: 'money_create', write: true, desc: 'Create an item in any resource (account, budget, category, bill, piggy bank, recurring transaction, rule, tag, a transaction in Firefly’s own format, or a budget limit with sub "limits"). The body is Firefly III’s API body.', schema: SCHEMA.create,
    call(a, ctx) {
      if (!isObj(a.body)) bad('body must be an object');
      const p = pathFor(a, true);
      if (a.resource === 'transactions') {
        if (!Array.isArray(a.body.transactions) || !a.body.transactions.length) bad('a transaction body is {"transactions":[{...}]}');
        if (a.body.apply_rules === undefined) a.body.apply_rules = true;
        if (a.body.fire_webhooks === undefined) a.body.fire_webhooks = true;
      }
      return run(ctx, 'money_create', 'POST', p, '', a.body, 'create ' + a.resource + (a.sub ? '/' + a.sub : ''));
    } },
  { name: 'money_update', write: true, desc: 'Change an item: send only the fields to change, in Firefly III’s API format.', schema: SCHEMA.update,
    call(a, ctx) {
      if (!isObj(a.body)) bad('body must be an object');
      if (!a.id) bad('id is needed');
      return run(ctx, 'money_update', 'PUT', pathFor(a, true), '', a.body, 'update ' + a.resource + '/' + a.id + (a.sub ? '/' + a.sub : ''));
    } },
  { name: 'money_delete', write: true, destructive: true, desc: 'Delete an item. This can’t be undone, so confirm must be true: check with the person first.', schema: SCHEMA.del,
    call(a, ctx) {
      if (a.confirm !== true) bad('Not deleted: set confirm to true once the person has agreed to delete this.');
      if (!a.id) bad('id is needed');
      return run(ctx, 'money_delete', 'DELETE', pathFor(a, true), '', undefined, 'delete ' + a.resource + '/' + a.id + (a.sub ? '/' + a.sub : ''));
    } },
];

const INSTRUCTIONS = 'Money is a front end for Firefly III. These tools read and change the same data the person sees in the app. '
  + 'Start with money_overview. Amounts are decimal strings in each account’s currency. Dates are YYYY-MM-DD. '
  + 'A read-only token can’t change anything. Before deleting or making many changes, check with the person.';

function listTools(scope) {
  return TOOLS.filter(t => !t.write || scope === 'write').map(t => ({
    name: t.name, description: t.desc, inputSchema: t.schema,
    annotations: { readOnlyHint: !t.write, destructiveHint: !!t.destructive, idempotentHint: !t.write, openWorldHint: false },
  }));
}

// ctx: { scope: 'read' | 'write', ff(method, path, query, body) → {status, data}, wrote?({tool, what, status, ok}) }
async function callTool(name, args, ctx) {
  const t = TOOLS.filter(x => x.name === name)[0];
  if (!t) return fail('No tool called ' + name + '.');
  if (t.write && ctx.scope !== 'write') return fail('This agent token is read-only, so it can’t change anything. Ask the person for a read-write token.');
  try { return await t.call(isObj(args) ? args : {}, ctx); }
  catch (e) { return fail(e && e.bad ? e.message : 'Couldn’t reach Firefly: ' + (e && e.message || e)); }
}

const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id: id === undefined ? null : id, error: { code, message } });
// One JSON-RPC message → its answer, or null for a notification (nothing to answer)
async function rpc(msg, ctx) {
  if (!isObj(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return rpcError(isObj(msg) ? msg.id : null, -32600, 'Not a JSON-RPC 2.0 request');
  const id = msg.id, p = isObj(msg.params) ? msg.params : {};
  if (id === undefined || id === null) return null;
  if (msg.method === 'initialize') {
    const want = String(p.protocolVersion || '');
    return { jsonrpc: '2.0', id, result: { protocolVersion: PROTOCOLS.indexOf(want) >= 0 ? want : PROTOCOLS[0], capabilities: { tools: { listChanged: false } },
      serverInfo: { name: 'money', title: 'Money (Firefly III)', version: VERSION }, instructions: INSTRUCTIONS } };
  }
  if (msg.method === 'ping') return { jsonrpc: '2.0', id, result: {} };
  if (msg.method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: listTools(ctx.scope) } };
  if (msg.method === 'tools/call') {
    if (typeof p.name !== 'string') return rpcError(id, -32602, 'name is needed');
    return { jsonrpc: '2.0', id, result: await callTool(p.name, p.arguments, ctx) };
  }
  return rpcError(id, -32601, 'Method not found: ' + msg.method);
}

// The REST twin: GET /agent/api/v1/<path> reads, other methods need a read-write token. The path must be one of the
// resources (or search, insight, summary) with plain segments. Returns the Firefly path, or a reason it's refused.
function restPath(method, path, scope) {
  const parts = String(path).split('/').filter(x => x !== '');
  if (!parts.length) return { error: 'Name a resource, e.g. /agent/api/v1/accounts' };
  const head = parts[0], res = RESOURCES[head] ? head : '';
  if (!res && ['search', 'insight', 'summary'].indexOf(head) < 0) return { error: 'Not available: ' + head };
  for (let i = 0; i < parts.length; i++) {
    let seg = parts[i];
    try { seg = decodeURIComponent(seg); } catch (e) { return { error: 'Bad path' }; }
    if (!(i === 0 || ID.test(seg) || /^[a-z-]{1,30}$/.test(seg))) return { error: 'Bad path' };
  }
  if (method === 'GET') return { path: '/' + parts.join('/') };
  if (method !== 'POST' && method !== 'PUT' && method !== 'DELETE') return { error: 'Method not allowed', status: 405 };
  if (scope !== 'write') return { error: 'This agent token is read-only.', status: 403 };
  if (!res || READ_ONLY.indexOf(res) >= 0) return { error: res ? res + ' can only be read' : 'Not available', status: 403 };
  if (parts.length > 2 && !(res === 'budgets' && parts[2] === 'limits' && parts.length <= 4)) return { error: 'Only the item itself, or a budget’s limits, can be changed', status: 403 };
  return { path: '/' + parts.join('/'), write: true };
}

export default { TOOLS, RESOURCES, listTools, callTool, rpc, restPath, slim, INSTRUCTIONS, VERSION };
