/* Relays (logos, map tiles, store lookup, weather, place search, exchange rates), under /api/ and for a signed-in app only:
   this server asks the other site, so the browser never contacts it, and that site only sees this server. None needs a key. Only what
   fits these patterns is sent on, so the server can't be used to ask for anything else. Answers are kept in memory (bounded), keyed
   by upstream URL; map pictures for a month, as OpenStreetMap's tile policy asks for at least a week, with a clear User-Agent. */
const UA = 'Money/1 (self-hosted Firefly III frontend; +https://github.com/Muffy0906/firefly-money)';
export type Route = {
  name: string, match: RegExp, upstream: (m: RegExpMatchArray, q: URLSearchParams) => string | null,
  host?: string, ua: string, ttl: number, failTtl: number, cache: string, json?: boolean, timeout: number, burst: number, noLogo?: boolean,
};
const json = { ua: UA, json: true, cache: 'no-store', timeout: 10000, burst: 20 };
const GEO_LANG: Record<string, string> = { es: 'es', de: 'de', it: 'it', fr: 'fr', 'zh-CN': 'zh', 'zh-TW': 'zh' };
export const ROUTES: Route[] = [
  { name: 'logo', match: /^\/logo\/([a-z0-9][a-z0-9.-]{0,62}\.[a-z]{2,12})$/, upstream: m => `https://icons.duckduckgo.com/ip3/${m[1]}.ico`, ua: 'Money', ttl: 30 * 864e5, failTtl: 864e5,
    cache: 'private, max-age=604800', timeout: 10000, burst: 100, noLogo: true },
  { name: 'tile', match: /^\/tile\/(1?[0-9])\/([0-9]{1,6})\/([0-9]{1,6})\.png$/, upstream: m => `https://tile.openstreetmap.org/${m[1]}/${m[2]}/${m[3]}.png`, ua: UA, ttl: 30 * 864e5, failTtl: 6e5,
    cache: 'private, max-age=604800', timeout: 10000, burst: 100 },
  { name: 'osm', match: /^\/osm\/([a-z0-9.]{2,30})\/([0-9]{1,6})$/, ua: UA, ttl: 30 * 864e5, failTtl: 6e4, cache: 'private, max-age=86400', timeout: 20000, burst: 20,
    upstream: m => `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(`[out:json][timeout:15];(nwr["brand"~"${m[1]}",i]["ref"~"^0*${m[2]}$"];nwr["name"~"${m[1]}",i]["ref"~"^0*${m[2]}$"];);out center 8;`)}` },
  { name: 'wx', match: /^\/wx\/(-?[0-9]{1,2}\.[0-9])\/(-?[0-9]{1,3}\.[0-9])$/, ttl: 15 * 6e4, failTtl: 6e4, ...json,
    upstream: m => `https://api.open-meteo.com/v1/forecast?latitude=${m[1]}&longitude=${m[2]}&current=weather_code` },
  { name: 'geo', match: /^\/geo$/, ttl: 864e5, failTtl: 6e4, ...json,
    upstream: (_m, q) => { const t = q.get('q') || ''; return /^[A-Za-z0-9%+._,'-]{2,120}$/.test(t) ? `https://geocoding-api.open-meteo.com/v1/search?name=${t}&count=6&language=${GEO_LANG[q.get('l') || ''] || 'en'}&format=json` : null; } },
  { name: 'fx-a', match: /^\/fx\/a\/([A-Z]{3})\/([A-Z]{3}(?:,[A-Z]{3}){0,39})$/, ttl: 15 * 6e4, failTtl: 6e4, ...json, upstream: m => `https://api.frankfurter.dev/v1/latest?base=${m[1]}&symbols=${m[2]}` },
  { name: 'fx-b', match: /^\/fx\/b\/([A-Z]{3})$/, ttl: 15 * 6e4, failTtl: 6e4, ...json, upstream: m => `https://open.er-api.com/v6/latest/${m[1]}` },
];

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';

type Hit = { t: number, ttl: number, status: number, type: string, body: Buffer };
export class Relay {
  private cache = new Map<string, Hit>(); private bytes = 0; private inflight = new Map<string, Promise<Hit>>();
  private fetchImpl: typeof fetch; private now: () => number; private maxBytes: number;
  private dir: string; private diskMax: number; private disk = 0;      // bytes written since the last prune, plus what that found
  // dir: where good answers are also kept on disk (survives restarts); diskMax: bytes, oldest files go first
  constructor(fetchImpl: typeof fetch = fetch, now: () => number = Date.now, maxBytes = 64 * 2 ** 20, dir = '', diskMax = 300 * 2 ** 20) {
    this.fetchImpl = fetchImpl; this.now = now; this.maxBytes = maxBytes; this.dir = dir; this.diskMax = diskMax;
    if (dir) { try { mkdirSync(dir, { recursive: true }); } catch { this.dir = ''; } }
    if (this.dir) setTimeout(() => { try { this.prune(); } catch { /* folder gone */ } }, 10000).unref();      // after the server is up: stat-ing a big cache folder on a slow disk used to delay listening
  }
  private file(url: string) { return this.dir + '/' + createHash('sha256').update(url).digest('hex'); }
  private prune() {
    const fs = readdirSync(this.dir).filter(f => /^[0-9a-f]{64}(\.json)?$/.test(f)).flatMap(f => { try { return [{ f, st: statSync(this.dir + '/' + f) }]; } catch { return []; } }).sort((a, b) => b.st.mtimeMs - a.st.mtimeMs);
    // Down to 90% of the limit, so a full cache isn't scanned again on every new picture. Answers past the longest keeping time go too.
    let total = 0; const old = Date.now() - 31 * 864e5;
    for (const x of fs) { if (total + x.st.size <= this.diskMax * .9 && x.st.mtimeMs >= old) total += x.st.size; else try { unlinkSync(this.dir + '/' + x.f); } catch { /* gone */ } }
    this.disk = total;
  }
  private readDisk(url: string): Hit | null {
    if (!this.dir) return null;
    try {
      const m = JSON.parse(readFileSync(this.file(url) + '.json', 'utf8')) as { t: number, ttl: number, type: string };
      if (this.now() - m.t >= m.ttl) return null;
      return { ...m, status: 200, body: readFileSync(this.file(url)) };
    } catch { return null; }
  }
  private writeDisk(url: string, h: Hit) {
    if (!this.dir || h.status !== 200) return;
    try {
      const meta = JSON.stringify({ t: h.t, ttl: h.ttl, type: h.type });
      writeFileSync(this.file(url), h.body); writeFileSync(this.file(url) + '.json', meta);
      this.disk += h.body.length + meta.length; if (this.disk > this.diskMax) this.prune();
    } catch { /* read-only folder: memory only */ }
  }
  /* Returns a response for a relay path, or null when the path isn't a relay (or answers 400 for an invalid query). */
  async handle(path: string, query: URLSearchParams): Promise<{ status: number, headers: Record<string, string>, body: Buffer } | null> {
    for (const r of ROUTES) {
      const m = r.match.exec(path); if (!m) continue;
      const url = r.upstream(m, query);
      if (!url) return { status: 400, headers: {}, body: Buffer.alloc(0) };
      const hit = await this.get(r, url);
      const headers: Record<string, string> = { 'X-Content-Type-Options': 'nosniff' };
      if (hit.status === 200) { headers['Content-Type'] = r.json ? 'application/json' : hit.type; headers['Cache-Control'] = r.cache; return { status: 200, headers, body: hit.body }; }
      // a failure: logos answer a plain, cacheable 404 and the app shows the monogram; the rest say 502
      if (r.noLogo) { headers['Cache-Control'] = 'private, max-age=86400'; return { status: 404, headers, body: Buffer.alloc(0) }; }
      return { status: 502, headers, body: Buffer.alloc(0) };
    }
    return null;
  }
  limitFor(path: string) { return ROUTES.find(r => r.match.test(path))?.burst; }
  private async get(r: Route, url: string): Promise<Hit> {
    const c = this.cache.get(url);
    if (c && this.now() - c.t < c.ttl) { this.cache.delete(url); this.cache.set(url, c); return c; }      // most recent last
    const d = this.readDisk(url); if (d) { this.remember(url, d); return d; }
    const f = this.inflight.get(url); if (f) return f;
    const p = this.fetchOne(r, url).finally(() => this.inflight.delete(url));
    this.inflight.set(url, p); return p;
  }
  private async fetchOne(r: Route, url: string): Promise<Hit> {
    let hit: Hit;
    try {
      const res = await this.fetchImpl(url, { headers: { 'User-Agent': r.ua, Accept: r.json ? 'application/json' : '*/*', 'Accept-Encoding': 'identity' }, signal: AbortSignal.timeout(r.timeout), redirect: 'follow' });
      const body = Buffer.from(await res.arrayBuffer());
      hit = { t: this.now(), ttl: res.status === 200 ? r.ttl : r.failTtl, status: res.status === 200 ? 200 : 502, type: res.headers.get('content-type') || 'application/octet-stream', body };
    } catch { hit = { t: this.now(), ttl: r.failTtl, status: 502, type: '', body: Buffer.alloc(0) }; }
    this.remember(url, hit); this.writeDisk(url, hit);
    return hit;
  }
  private remember(url: string, hit: Hit) {
    const old = this.cache.get(url); if (old) { this.bytes -= old.body.length; this.cache.delete(url); }      // refreshed: count it once, as the newest
    this.cache.set(url, hit); this.bytes += hit.body.length;
    for (const [k, v] of this.cache) { if (this.bytes <= this.maxBytes) break; this.cache.delete(k); this.bytes -= v.body.length; }
  }
}
