import { afterEach, describe, expect, it, vi } from 'vitest';
import { ALL_START } from '../app/src/core/base';
import { oldestTxDay } from '../app/src/features/networth';

// Made-up books, newest first. `parts` is what Firefly's page count counts: more than the rows when some are split
function firefly(days: string[], parts: number) {
  const asked: URL[] = [];
  vi.stubGlobal('fetch', async (u: string | URL) => {
    const url = new URL(String(u), location.origin), page = +url.searchParams.get('page')!; asked.push(url);
    const d = days[page - 1];
    return new Response(JSON.stringify({ data: d ? [{ type: 'transactions', id: String(page), attributes: { transactions: [{ date: d + 'T00:00:00+00:00' }] } }] : [], meta: { pagination: { total_pages: parts } } }),
      { headers: { 'Content-Type': 'application/json' } });
  });
  return asked;
}
const days = ['2026-03-05', '2026-02-04', '2025-07-03', '2024-01-02', '2023-05-01'];

describe('the oldest transaction', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('is found when split transactions leave the last pages empty, from a start Firefly accepts', async () => {
    for (const parts of [5, 6, 9, 40]) {
      const asked = firefly(days, parts);
      expect(await oldestTxDay(true), String(parts)).toBe('2023-05-01');
      expect(asked.every(u => u.searchParams.get('start') === ALL_START)).toBe(true);
    }
  });
  it('is empty with no transactions', async () => {
    firefly([], 1);
    expect(await oldestTxDay(true)).toBe('');
  });
});
