/* Token-bucket rate limit per key (a client address): `rate` requests a second, bursts up to `burst`. */
export class RateLimit {
  private b = new Map<string, { n: number, t: number }>();
  private rate: number; private burst: number; private now: () => number;
  constructor(rate: number, burst: number, now: () => number = Date.now) { this.rate = rate; this.burst = burst; this.now = now; }
  allow(key: string): boolean {
    const t = this.now(), e = this.b.get(key) ?? { n: this.burst, t };
    e.n = Math.min(this.burst, e.n + (t - e.t) / 1000 * this.rate); e.t = t;
    const ok = e.n >= 1; if (ok) e.n--;
    this.b.set(key, e);
    if (this.b.size > 10000) for (const [k, v] of this.b) if (t - v.t > 60000) this.b.delete(k);
    return ok;
  }
}
