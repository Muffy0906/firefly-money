/* What the container's log says, and the "Recent problems" list in Settings → About (kept in memory, gone on a restart).
   By default only problems are logged: errors, refused sign-ins, and slow answers. LOG_REQUESTS=1 logs every request.
   Nothing personal goes in: no query strings (searches), no tag names, no places or shop names, no headers or bodies. */
export type Problem = { t: number, method: string, path: string, status: number, ms: number, why: string, n: number };
export type Slow = { t: number, method: string, path: string, ms: number };
export const SLOW = 3000, REPEAT = 60000, DAY = 864e5;
const KEEP_PROBLEMS = 30, KEEP_SLOW = 8;

/* A request's path without anything that says what you bought, searched for or where you were */
export function safePath(url: string): string {
  const path = url.split('?')[0], relay = /^\/api\/(logo|tile|osm|wx|geo|fx)(?=\/|$)/.exec(path);
  if (relay) return relay[0];
  if (!path.startsWith('/api/')) return path.startsWith('/assets/') ? '/assets' : '/';
  return path.replace(/^(\/api\/v1\/tags\/)[^/]+/, '$1…').replace(/[^\x21-\x7e…]/g, '?').slice(0, 120);
}

export class Log {
  readonly since: number;
  private problems: Problem[] = []; private slow = new Map<string, Slow>();
  private quiet = new Map<string, { t: number, n: number }>();
  private out: (line: string) => void; private now: () => number; private all: boolean;
  constructor(out: (line: string) => void = () => {}, all = false, now: () => number = Date.now) { this.out = out; this.all = all; this.now = now; this.since = now(); }
  line(text: string) { this.out(new Date(this.now()).toISOString() + ' ' + text); }

  /* status 0: the browser gave up before the answer came */
  request(method: string, url: string, status: number, ms: number, why = '', firefly = false) {
    const path = safePath(url), t = this.now();
    // 401 is "sign in first" and 404 is often a normal answer ("no such preference yet"), so neither is a problem by itself
    const bad = status >= 400 && status !== 404 && (status !== 401 || !!why), late = ms >= SLOW;
    if (firefly && status > 0 && status < 400) this.addSlow({ t, method, path, ms });
    if (bad || (late && !status)) this.addProblem({ t, method, path, status, ms, why: why || (status ? '' : 'No answer before the browser stopped waiting'), n: 1 });
    if (!bad && !late) { if (this.all) this.write(method, path, status, ms, why); return; }
    // While Firefly is down the app asks every few seconds: say it once a minute, with how many were left out
    const key = method + path + status, q = this.quiet.get(key);
    if (!this.all && q && t - q.t < REPEAT) { q.n++; return; }
    this.write(method, path, status, ms, why + (q?.n ? ' (and ' + q.n + ' more like it)' : ''));
    this.quiet.set(key, { t, n: 0 });
    if (this.quiet.size > 500) for (const [k, v] of this.quiet) if (t - v.t >= REPEAT) this.quiet.delete(k);
  }
  private write(method: string, path: string, status: number, ms: number, why: string) { this.line(`${method} ${path} ${status || 'gave-up'} ${Math.round(ms)}ms${why ? ' ' + why : ''}`); }
  private addProblem(p: Problem) {
    const same = this.problems.find(x => x.method === p.method && x.path === p.path && x.status === p.status && x.why === p.why);
    if (same) { this.problems.splice(this.problems.indexOf(same), 1); p.n = same.n + 1; }
    this.problems.unshift(p); this.problems.length = Math.min(this.problems.length, KEEP_PROBLEMS);
  }
  private addSlow(s: Slow) {
    const key = s.method + s.path, old = this.slow.get(key);
    if (old && old.ms >= s.ms && s.t - old.t < DAY) return;
    this.slow.set(key, s);
    if (this.slow.size > 200) for (const x of [...this.slow].sort((a, b) => a[1].ms - b[1].ms).slice(0, 100)) this.slow.delete(x[0]);
  }
  /* The last day's problems (newest first) and slowest Firefly calls (slowest first) */
  report() {
    const from = this.now() - DAY;
    return { since: this.since, problems: this.problems.filter(x => x.t >= from), slow: [...this.slow.values()].filter(x => x.t >= from).sort((a, b) => b.ms - a.ms).slice(0, KEEP_SLOW) };
  }
}
