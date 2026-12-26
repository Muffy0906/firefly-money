// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { CSP } from './csp.ts';
import { ROUTES, Relay } from './relay.ts';

const ask = (path: string, query = '') => { for (const r of ROUTES) { const m = r.match.exec(path); if (m) return r.upstream(m, new URLSearchParams(query)); } return undefined; };

describe('what the server fetches from other sites for the app', () => {
  it('leaves the page itself talking to this server only', () => { expect(CSP).toContain("default-src 'self'"); expect(CSP).toContain("connect-src 'self';"); });
  it('goes to one known site for each kind, with nothing but what the path holds', () => {
    expect(ask('/logo/streamflix.com')).toBe('https://icons.duckduckgo.com/ip3/streamflix.com.ico');
    expect(ask('/tile/12/1205/1539.png')).toBe('https://tile.openstreetmap.org/12/1205/1539.png');
    expect(ask('/fx/a/USD/EUR,GBP')).toBe('https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR,GBP');
    expect(ask('/fx/b/USD')).toBe('https://open.er-api.com/v6/latest/USD');
    expect(ask('/wx/51.5/-0.1')).toBe('https://api.open-meteo.com/v1/forecast?latitude=51.5&longitude=-0.1&current=weather_code');
    expect(ask('/geo', 'q=Quito&l=zh-TW')).toBe('https://geocoding-api.open-meteo.com/v1/search?name=Quito&count=6&language=zh&format=json');
  });
  it('looks stores up by a chain and a number, and by nothing else', () => {
    expect(decodeURIComponent(ask('/osm/big.box/42')!)).toBe('https://overpass-api.de/api/interpreter?data=[out:json][timeout:15];(nwr["brand"~"big.box",i]["ref"~"^0*42$"];nwr["name"~"big.box",i]["ref"~"^0*42$"];);out center 8;');
    for (const p of ['/osm/big"box/42', '/osm/a/42', '/osm/bigbox/42a', '/osm/bigbox/1234567', '/osm/big box/42']) expect(ask(p), p).toBeUndefined();
  });
  it('sends nothing on that does not fit the pattern', () => {
    for (const p of ['/logo/localhost', '/logo/-x.com', '/tile/25/1/1.png', '/tile/1/1/1.svg', '/fx/a/USD/eur', '/fx/b/USDX', '/wx/51.5074/-0.1278', '/wx/1/2']) expect(ask(p), p).toBeUndefined();
    for (const q of ['q=a', 'q=' + 'a'.repeat(121), 'q=a%26key=1', 'q=<b>', '']) expect(ask('/geo', q), q).toBeNull();
  });
  it('says who is asking, and sends no cookie, token or referrer along', async () => {
    const sent: RequestInit[] = [], f = (async (_u: string | URL | Request, i?: RequestInit) => { sent.push(i || {}); return new Response('{}'); }) as typeof fetch, relay = new Relay(f);
    for (const p of ['/logo/streamflix.com', '/tile/1/0/0.png', '/osm/bigbox/42', '/wx/51.5/-0.1', '/fx/a/USD/EUR', '/fx/b/USD']) await relay.handle(p, new URLSearchParams());
    expect(sent).toHaveLength(6);
    for (const i of sent) { expect(Object.keys(i.headers as object).sort()).toEqual(['Accept', 'Accept-Encoding', 'User-Agent']); expect((i.headers as Record<string, string>)['User-Agent']).toMatch(/^Money/); expect(i.method).toBeUndefined(); }
  });
  it('has a limit for each kind, and keeps answers: pictures and stores for a month, rates and weather for 15 minutes', () => {
    for (const r of ROUTES) { expect(r.burst, r.name).toBeGreaterThan(0); expect(r.burst, r.name).toBeLessThanOrEqual(100); }
    expect(Object.fromEntries(ROUTES.map(r => [r.name, r.ttl / 6e4]))).toEqual({ logo: 43200, tile: 43200, osm: 43200, wx: 15, geo: 1440, 'fx-a': 15, 'fx-b': 15 });
  });
});
