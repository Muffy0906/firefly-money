/* Several Firefly reads in one request: the app sends the Overview's first reads together, this asks Firefly for them
   (a few at a time) and writes each answer as its own line as soon as it arrives, so none waits for the slowest. */
export const BATCH_MAX = 80, BATCH_AT_ONCE = 6;
export type BatchAnswer = { s: number, t?: string, b?: string };

// The paths asked for, or null when the request isn't a list of Firefly reads
export function batchPaths(text: string): string[] | null {
  let get: unknown; try { get = (JSON.parse(text) as { get?: unknown }).get; } catch { return null; }
  if (!Array.isArray(get) || !get.length || get.length > BATCH_MAX) return null;
  const out: string[] = [];
  for (const p of get) {
    if (typeof p !== 'string' || !p.startsWith('/api/v1/')) return null;
    const u = new URL(p, 'http://batch');      // resolves any ".." before the check below
    if (!u.pathname.startsWith('/api/v1/')) return null;
    out.push(u.pathname + u.search);
  }
  return out;
}

// At most n of these run at once, across every batch, so batches don't pile up on Firefly
export function limiter(n: number) {
  let active = 0; const waiting: (() => void)[] = [];
  return async <T>(fn: () => Promise<T>): Promise<T> => {
    if (active >= n) await new Promise<void>(go => waiting.push(go)); else active++;
    try { return await fn(); } finally { const next = waiting.shift(); if (next) next(); else active--; }
  };
}
