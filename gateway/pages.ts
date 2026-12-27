/* Most-used pages: the app reports each page you spend time on and asks which you use most, so it can load their data ahead on
   any device you sign in from. Page names and counts only, never Firefly data, kept in MONEY_DATA/pages.json. */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';

// The pages the app can load ahead (app/src/features/mostused.ts keeps the same list; a test checks they match)
export const PAGES = ['overview', 'transactions', 'budgets', 'accounts', 'categories', 'bills', 'piggy', 'forecast', 'reports', 'loans', 'timeline'];
const TOP = 3, SHOWN = 5, SAVE_EVERY = 15, MAX_TOTAL = 5000;

export class PageCounts {
  private n = new Map<string, number>(); private dirty = false; private saved = 0;
  private dir: string; private now: () => number;
  constructor(dir: string, now: () => number = () => Math.floor(Date.now() / 1000)) {
    this.dir = dir; this.now = now;
    try {
      const j = JSON.parse(readFileSync(this.file, 'utf8'));
      for (const p of PAGES) { const v = j?.[p]; if (typeof v === 'number' && v > 0 && v < 1e9) this.n.set(p, Math.floor(v)); }
    } catch { /* no history yet */ }
  }
  private get file() { return this.dir.replace(/\/+$/, '') + '/pages.json'; }
  // The top few are loaded ahead; Settings lists a few more with their counts
  shown() { return this.top(SHOWN); }
  top(most = TOP) { return PAGES.map(p => ({ p, n: this.n.get(p) || 0 })).filter(x => x.n > 0).sort((a, b) => b.n - a.n || PAGES.indexOf(a.p) - PAGES.indexOf(b.p)).slice(0, most); }
  visit(p: unknown): boolean {
    if (typeof p !== 'string' || !PAGES.includes(p)) return false;
    this.n.set(p, (this.n.get(p) || 0) + 1);
    if ([...this.n.values()].reduce((a, b) => a + b, 0) > MAX_TOTAL) for (const [k, v] of this.n) this.n.set(k, Math.floor(v / 2));
    this.dirty = true; this.flush(false); return true;
  }
  forget() { this.n.clear(); this.flush(true); }
  flush(force: boolean) {
    if (!force && !(this.dirty && this.now() - this.saved >= SAVE_EVERY)) return;
    this.saved = this.now(); this.dirty = false;
    try {
      try { mkdirSync(this.dir, { recursive: true }); } catch { /* exists, or not allowed */ }
      writeFileSync(this.file + '.tmp', JSON.stringify(Object.fromEntries(this.n))); renameSync(this.file + '.tmp', this.file);
    } catch { /* read-only folder: counts stay in memory */ }
  }
}
