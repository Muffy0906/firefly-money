// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PAGES, PageCounts } from './pages.ts';

let dir = '', at = 0, counts: PageCounts;
const onDisk = () => JSON.parse(readFileSync(dir + '/pages.json', 'utf8'));
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'money-pages-')); at = 1000; counts = new PageCounts(dir, () => at); });

describe('most-used pages', () => {
  it('counts visits and answers with the top three, most visited first', () => {
    expect(counts.top()).toEqual([]);
    ['budgets', 'bills', 'budgets', 'overview', 'budgets', 'bills', 'transactions'].forEach(p => counts.visit(p));
    expect(counts.top()).toEqual([{ p: 'budgets', n: 3 }, { p: 'bills', n: 2 }, { p: 'overview', n: 1 }]);
  });
  it('lists up to five with their counts for Settings', () => {
    ['bills', 'bills', 'loans', 'piggy', 'budgets', 'reports', 'timeline'].forEach(p => counts.visit(p));
    expect(counts.shown().map(x => x.p)).toEqual(['bills', 'budgets', 'piggy', 'reports', 'loans']);
    expect(counts.shown()[0].n).toBe(2);
  });
  it('knows only the pages the app can load ahead, and stores nothing else', () => {
    for (const p of ['settings', '../../etc/passwd', 7, '__proto__', undefined]) expect(counts.visit(p)).toBe(false);
    expect(counts.top()).toEqual([]);
  });
  it('saves the counts to disk (page names and numbers only) and reads them back after a restart', () => {
    counts.visit('bills'); counts.visit('bills'); counts.visit('piggy');
    at += 20; counts.flush(false);
    expect(onDisk()).toEqual({ bills: 2, piggy: 1 });
    expect(new PageCounts(dir, () => at).top()).toEqual([{ p: 'bills', n: 2 }, { p: 'piggy', n: 1 }]);
  });
  it('writes at most once every 15 seconds, and the next request catches up', () => {
    counts.visit('loans'); counts.visit('loans'); counts.visit('loans');
    expect(onDisk()).toEqual({ loans: 1 });
    at += 20; counts.flush(false);
    expect(onDisk()).toEqual({ loans: 3 });
  });
  it('forgets everything when asked, in memory and on disk', () => {
    counts.visit('bills'); counts.forget();
    expect(counts.top()).toEqual([]); expect(onDisk()).toEqual({});
  });
  it('keeps working when the folder can not be written', () => {
    const c = new PageCounts('/dev/null/money', () => at);
    expect(c.visit('forecast')).toBe(true); expect(c.top()).toEqual([{ p: 'forecast', n: 1 }]);
  });
  it('halves the counts once they pass 5000 so old habits fade', () => {
    for (let i = 0; i < 4000; i++) counts.visit('bills');
    for (let i = 0; i < 1001; i++) counts.visit('budgets');
    expect(counts.top()).toEqual([{ p: 'bills', n: 2000 }, { p: 'budgets', n: 500 }]);
  });
  it('lists the same pages as the app', () => {
    const list = /PRELOAD = \[([^\]]*)\]/.exec(readFileSync('app/src/features/mostused.ts', 'utf8'))![1].split(',').map(x => x.trim().replace(/'/g, '')).map(x => x || 'overview');
    expect(list.sort()).toEqual([...PAGES].sort());
  });
});
