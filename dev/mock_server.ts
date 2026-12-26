/* Money with made-up data: the real server (gateway/) in front of a pretend Firefly III that answers with the online demo's data
   (app/src/demo/mockapi.ts). Lets you try the app, or develop on it, without a Firefly server.

     npm run demo                                 then open http://127.0.0.1:8765 (password: demo)
     LATENCY=0.15 FAIL_RATE=0.1 npm run demo      a slow, flaky Firefly, to test the retries

   What you change is kept until it stops. Nothing goes out to the internet: logos, map pictures, places, weather and exchange
   rates are made up here too. */
import { createServer } from 'node:http';
import { existsSync, mkdtempSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGateway } from '../gateway/gateway.ts';
import { Invalid, NotFound, createMockApi, seeded } from '../app/src/demo/mockapi.ts';

const { PORT = '8765', LATENCY = '0', FAIL_RATE = '0', FLAKY_SEED = '7', MONEY_VERSION = 'demo' } = process.env;
const root = join(import.meta.dirname, '..', 'app'), TOKEN = 'demo-token', handle = createMockApi();

// FAIL_RATE: this share of reads is refused with a 502, like by a busy server. The same ones each time (FLAKY_SEED), and never one
// address more than three times in a row, because the app tries four times.
const chance = seeded(+FLAKY_SEED), refused = new Map<string, number>();
function refuse(address: string) {
  const n = refused.get(address) || 0, no = n < 3 && chance() < +FAIL_RATE;
  refused.set(address, no ? n + 1 : 0);
  return no;
}

const firefly = createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://firefly'), method = (req.method || 'GET').replace('HEAD', 'GET'), sent: Buffer[] = [];
  const answer = (status: number, data: unknown) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
  for await (const c of req) sent.push(c as Buffer);
  if (+LATENCY) await new Promise(r => setTimeout(r, +LATENCY * 1000));
  if (method === 'GET' && refuse(url.href)) { res.writeHead(502, { 'Content-Type': 'text/html' }); return res.end('<html><body>502 Bad Gateway</body></html>'); }
  if (req.headers.authorization !== 'Bearer ' + TOKEN) return answer(401, { message: 'Unauthenticated.' });
  let body: unknown = null;
  try { body = JSON.parse(Buffer.concat(sent).toString() || 'null'); } catch { /* an uploaded file */ }
  try {
    const out = handle(url.pathname.replace('/api/v1', ''), Object.fromEntries(url.searchParams), method, body && typeof body === 'object' ? body : {});
    if (out === null) { res.writeHead(204); return res.end(); }
    answer(200, out);
  } catch (e) {
    if (e instanceof NotFound) return answer(404, { message: 'Resource not found' });
    if (e instanceof Invalid) return answer(422, { message: e.message, errors: e.errors });
    console.error(e); answer(500, { message: 'The demo doesn’t support that.' });
  }
});

// The other sites the server asks (gateway/relay.ts), and Firefly itself for the reads the server makes on its own
const svg = (inside: string, box: string) => new Response(`<svg xmlns="http://www.w3.org/2000/svg" ${box}>${inside}</svg>`, { headers: { 'Content-Type': 'image/svg+xml' } });
const LOGOS: Record<string, string> = { 'streamflix.com': '#e50914', 'tunesplus.com': '#1db954' };      // the other payees have none
const PLACES = [['Wellington', 'Wellington', 'New Zealand', -41.28664, 174.77557], ['Quito', 'Pichincha', 'Ecuador', -.22985, -78.52495], ['London', 'England', 'United Kingdom', 51.50853, -.12574],
  ['Tromsø', 'Troms', 'Norway', 69.6496, 18.95508]].map(([name, admin1, country, latitude, longitude]) => ({ name: String(name), admin1, country, latitude, longitude }));
const outside: typeof fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.hostname === '127.0.0.1') return fetch(input, init);
  if (url.hostname === 'icons.duckduckgo.com') {
    const color = LOGOS[url.pathname.replace('/ip3/', '').replace(/\.ico$/, '')];
    return color ? svg(`<rect width="32" height="32" rx="7" fill="${color}"/><path d="M11 8v16l13-8z" fill="#fff"/>`, 'viewBox="0 0 32 32"') : new Response('', { status: 404 });
  }
  if (url.hostname === 'tile.openstreetmap.org') return svg('<rect width="256" height="256" fill="#ecebe4"/><path d="M0 .5H256M.5 0V256M0 128H256M128 0V256" stroke="#d6d4ca"/>', 'width="256" height="256"');
  if (url.hostname === 'geocoding-api.open-meteo.com') { const q = (url.searchParams.get('name') || '').toLowerCase().slice(0, 3); return Response.json({ results: PLACES.filter(p => q && p.name.toLowerCase().startsWith(q)) }); }
  if (url.hostname === 'api.open-meteo.com') return Response.json({ current: { weather_code: 61 } });
  if (url.hostname === 'api.frankfurter.dev' || url.hostname === 'open.er-api.com') return Response.json({ base: 'USD', date: new Date().toISOString().slice(0, 10), rates: { INR: 83.9, EUR: .92, JPY: 150.25 } });
  return new Response('', { status: 404 });
};

if (!existsSync(join(root, 'assets/js/app.js'))) console.log('The app isn’t built yet: run  npm install && npm run build  (or npm run watch) first.');
firefly.listen(0, '127.0.0.1', () => {
  const at = 'http://127.0.0.1:' + (firefly.address() as AddressInfo).port;
  createGateway({ firefly: at, token: TOKEN, password: 'demo', staticRoot: root, version: MONEY_VERSION, dataDir: mkdtempSync(join(tmpdir(), 'money-demo-')), fetchImpl: outside })
    .listen(+PORT, '127.0.0.1', () => console.log(`Demo running at http://127.0.0.1:${PORT}  (password: demo)`));
});
