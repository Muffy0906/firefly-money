# Merging `next` into `main`: what changes and what to check

`next` is ready to review, not yet to merge blind. CI is green on it (type check, lint, ~1,100 unit tests, TypeScript Playwright smoke test on the normal and the flaky demo server, the same smoke test through the Node gateway, and a Docker image build and run).

## What is on `next`
1. **Data layer.** `api()` marks only the saved reads a write can change as out of date (tags from `core/data/query.ts`); a read in flight during a write stays out of date. `QueryClient` exists and is tested but the cache itself is still `api.ts`'s.
2. **Tests.** `dev/smoke.ts` (`npm run smoke`) replaces the Python smoke test in CI. `dev/smoke_test.py` remains for the online demo (`pages.yml`) and the README screenshots (`--shots`). `test/pagegolden.test.ts` compares every page's markup with saved copies.
3. **Gateway.** `gateway/` (Node, no dependencies) replaces nginx + njs in the `Dockerfile`. (The nginx version was removed on 25 Dec 2026; the 2.9.0 image is the last one with it.)
4. **Rendering.** Preact is in the bundle for `render(<Component/>)` (`core/view.ts`). Ported: Recurring (a section of Bills), Scorecard, the Customize bar. Everything else is unchanged `html```.
5. **To do.** Review, Categorize and Places are one page that asks once per payee (old links still open it). `core/filing.ts` holds the filing rule; the gateway runs it as transactions arrive (`gateway/filer.ts`, `/api/money-filing`).
6. **Fewer pages.** Five pages are part of others now: Monthly recap in Reports, Recurring in Bills, Unusual charges in To do, Ask in the search, and the map in Transactions. Old links still open the right place (`FOLDED` in `core/dom.ts`).

## Migration notes for people running the image
- Same environment variables (`FIREFLY_URL`, `FIREFLY_TOKEN`, `DASH_PASSWORD`), same port 80 inside, same `/data` volume (page counts) and healthcheck.
- Existing sign-in cookies keep working, so nobody is signed out. New ones carry a device id the nginx image doesn't know: after a rollback, devices have to sign in again.
- `/data` now also keeps `devices.json` (signed-in and signed-out devices). It should be on a volume.
- New optional variables: `TRUSTED_PROXIES`, `LOG_REQUESTS`.
- Filing by habit is off until it is switched on in To do. Its switch and its list are a Firefly preference (`money_filing`), so nothing new goes in `/data`. On the nginx image the page still files, but only while it is open.
- New: logo and map answers are cached on disk under `/data/cache` (300 MB cap, oldest removed first). Before they lived in nginx's cache (`/var/cache/nginx`, not a volume), so nothing to migrate.
- `LISTEN_PORT` is read by the gateway (default 80 in the image, 8080 when run directly). A non-root user needs a port above 1023 on some hosts, as before.
- TrueNAS and Unraid templates need no change (same variables and port).

## Risks, in order
1. **Production behaviour of the gateway is only tested with fakes and the demo server.** Run it against a real Firefly III for a few days (compose file: use `Dockerfile` on a second port) before switching.
2. **Not at parity with nginx:** relay answers for an unreachable upstream are not retried. (Logs, connection limits and the 50 MB upload cap are in.)
3. **Rate limits** are per client address in memory and reset on restart; behind a reverse proxy every client shares the proxy's address, as with nginx, unless `TRUSTED_PROXIES` is set.
4. **Node version:** the gateway runs `.ts` directly and needs Node 22.18 or newer (the image uses Node 26). It avoids TypeScript syntax Node can't strip (no parameter properties, no enums).
5. **Cache invalidation is broader than strictly needed** (a transaction write invalidates all aggregates). It errs toward fresh, which is what "true to Firefly" needs.
6. **Rendering port is partial.** Pages still on `html``` are covered by the golden test; the transaction form and Settings were not touched.

## Recommended merge checklist
- [ ] Run the `next` image against your real Firefly for a week; watch for 502s from `/api/`, slow logos/tiles, Apple Pay logging, sign-in from the phone and a second browser.
- [ ] Check Apple Pay: POST a test payment with the Shortcut key (`docs/apple-pay.md`).
- [ ] Check a reverse-proxy setup (HTTPS in front): the session cookie must be `Secure` (needs `X-Forwarded-Proto: https`).
- [ ] Compare memory use after a day (relay cache is capped at 64 MB in memory).
- [ ] Rebase `next` on `main` (the "Speed up Firefly fetches" PR touches `api.ts`); re-run CI.
- [ ] Merge with a normal merge commit (not squash) so the stages stay readable; tag the previous main as the rollback point (the 2.9.0 image).
- [ ] Update `unraid/` and TrueNAS descriptions if they mention nginx (none did when checked).
- [ ] Retake the README pictures (`python3 dev/smoke_test.py --shots docs/screenshots`): most still show the old menu.
