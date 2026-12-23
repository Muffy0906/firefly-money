import { afterEach, describe, expect, it, vi } from 'vitest';
import { batching, startBatching, viaBatch } from '../app/src/core/batch';

const url = (p: string) => new URL('/api/v1' + p, location.origin);
const meta = (content: string) => { document.head.innerHTML = '<meta name="money-batch" content="' + content + '">'; };
afterEach(() => { vi.unstubAllGlobals(); document.head.innerHTML = ''; });

describe('first page in one request', () => {
  it('stays off where the server does not say it takes batches', () => {
    meta('${MONEY_BATCH}');
    startBatching();
    expect(batching()).toBe(false);
  });
  it('sends what is asked together once, and hands back what could not be read as null', async () => {
    meta('1');
    const sent: string[][] = [];
    vi.stubGlobal('fetch', async (_u: string, init: RequestInit) => {
      sent.push((JSON.parse(String(init.body)) as { get: string[] }).get);
      // the second answer first, in pieces; the third never comes
      const lines = [{ i: 1, s: 500 }, { i: 0, s: 200, t: 'application/json', b: '{"a":1}' }].map(x => JSON.stringify(x) + '\n').join('');
      const bytes = new TextEncoder().encode(lines);
      return new Response(new ReadableStream({ start(c) { c.enqueue(bytes.slice(0, 10)); c.enqueue(bytes.slice(10)); c.close(); } }), { headers: { 'Content-Type': 'application/x-ndjson' } });
    });
    const end = startBatching();
    const got = await Promise.all([viaBatch(url('/budgets')), viaBatch(url('/tags')), viaBatch(url('/bills?page=1'))]);
    end();
    expect(sent).toEqual([['/api/v1/budgets', '/api/v1/tags', '/api/v1/bills?page=1']]);
    expect(got[0]?.body).toBe('{"a":1}');
    expect(got.slice(1)).toEqual([null, null]);
    expect(batching()).toBe(false);
  });
});
