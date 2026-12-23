/* The first page's reads in one request (POST /api/money-batch, gateway/batch.ts): reads asked for in the same moment are
   sent together, and each answer is handed back as soon as its line arrives. Only where the server says it can (the
   meta tag its gateway fills in). A read it can't answer comes back as null, and api.ts then asks for it on its own. */
import { progReq } from './progress';

export type Batched = { r: Response, body: string } | null;
type Item = { path: string, done: (x: Batched) => void };
// idle: the request is given up after this long without a word (the reads are then asked one by one)
const MAX = 80, IDLE = 25000;
let on = 0, queue: Item[] = [], open = 0, broken = false;
export const batching = () => on > 0 && !broken;
export const batchOpen = () => open;
const serverTakes = () => !window.MONEY_DEMO && document.querySelector<HTMLMetaElement>('meta[name=money-batch]')?.content === '1';
// Batch the reads from now until the returned function is called
export function startBatching(): () => void {
  if (!serverTakes()) return () => {};
  on++;
  let over = false;
  return () => { if (!over) { over = true; on--; } };
}
export function viaBatch(u: URL): Promise<Batched> {
  const pq = progReq(u.pathname);
  open++;
  return new Promise<Batched>(resolve => {
    if (!queue.length) setTimeout(flush, 0);      // everything asked for before this runs goes together
    queue.push({ path: u.pathname + u.search, done: x => { open--; pq.done(); resolve(x); } });
    pq.stage('sending');
  });
}
function flush() {
  const all = queue; queue = [];
  for (let i = 0; i < all.length; i += MAX) void send(all.slice(i, i + MAX));
}
async function send(items: Item[]) {
  const left = new Map(items.entries()), ac = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const wait = () => { clearTimeout(timer); timer = setTimeout(() => ac.abort(), IDLE); };
  const take = (line: string) => {
    const a = JSON.parse(line) as { i: number, s: number, t?: string, b?: string }, item = left.get(a.i);
    if (!item) return;
    left.delete(a.i);
    item.done(a.s === 200 ? { r: new Response(null, { status: 200, headers: { 'Content-Type': a.t || '' } }), body: a.b || '' } : null);
  };
  try {
    wait();
    const r = await fetch('/api/money-batch', { method: 'POST', cache: 'no-store', signal: ac.signal, headers: { 'Content-Type': 'application/json', 'X-Money': '1' }, body: JSON.stringify({ get: items.map(x => x.path) }) });
    if (!r.ok || !(r.headers.get('Content-Type') || '').includes('ndjson') || !r.body) { if (r.status !== 401) broken = true; return; }
    const reader = r.body.getReader(), text = new TextDecoder();
    let buf = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      wait();
      buf += text.decode(value, { stream: true });
      for (let n = buf.indexOf('\n'); n >= 0; n = buf.indexOf('\n')) { take(buf.slice(0, n)); buf = buf.slice(n + 1); }
    }
  } catch { /* dropped or cut short: what's left is asked on its own */ }
  finally { clearTimeout(timer); left.forEach(x => x.done(null)); }
}
