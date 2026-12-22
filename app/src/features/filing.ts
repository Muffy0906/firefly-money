import { AuthError, NET_BUSY, NET_RETRY, api, sleep } from '../core/api';
import { Filer, type Filing, type Send } from '../core/filing';
import { invalidate } from '../core/lists';

/* Filing by habit, from the app's side. The Money server does the work (gateway/filer.ts), also while no one has the app
   open. Where the server can't (the online demo, the older nginx image), the same code runs here instead, and then only
   files when To do is opened. */
export type FilingNow = Filing & { filed?: number, undone?: number, byServer: boolean };

let here: Filer | null = null;
const send: Send = async (method, path, query, body) => {
  try {
    const res = await api(path, { method: method as 'GET', params: Object.fromEntries(new URLSearchParams(query)), body: body ? JSON.parse(body) : undefined, fresh: true, keepCache: path.startsWith('/preferences') });
    return { status: 200, text: JSON.stringify(res || {}) };
  } catch (e) {
    const status = (e as { status?: number }).status;
    if (e instanceof AuthError || !status) throw e;
    return { status, text: '' };
  }
};
// Reading the list is tried a few times when the server is busy, like every other read (core/api.ts). A change is sent once.
async function ask(body?: Record<string, unknown>): Promise<Response> {
  for (let i = 0; ; i++) {
    const last = !!body || i >= NET_RETRY.length;
    try {
      const r = await fetch('/api/money-filing', { cache: 'no-store', ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}), headers: { 'X-Money': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) } });
      if (last || !NET_BUSY.has(r.status)) return r;
    } catch (e) { if (last) throw e; }
    await sleep(NET_RETRY[i]);
  }
}
/* body: {on}, {run}, {file}, {undo} or {seen} (see Filer.handle in core/filing.ts); without one, the list as it is */
export async function filing(body?: Record<string, unknown>): Promise<FilingNow> {
  if (!here) {
    const r = await ask(body);
    if (r.status === 401) throw new AuthError('Please sign in again.');
    const j = await r.json().catch(() => null) as (Filing & { filed?: number, undone?: number, message?: string }) | null;
    if (r.ok && j && Array.isArray(j.log)) { if (j.filed || j.undone) invalidate(); return { ...j, byServer: true }; }
    if (r.status !== 404 && r.status !== 405 && !r.ok) throw new Error(j?.message || 'Firefly III didn’t take that. Try again in a moment.');
    here = new Filer(send);      // no such thing on this server
  }
  const done = here.handle(body || null); if (!done) throw new Error('That isn’t something it can do.');
  return { ...await done, byServer: false };
}
