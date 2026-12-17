# `next`: rebuild plan

Long-lived branch. Does **not** merge to `main` until the owner says so. PRs for this work target `next`.

## Stages
- **(a) Data layer** (done first): `app/src/core/data/query.ts`. Keyed cache, shared in-flight reads, stale-while-revalidate, tag-based write invalidation (replaces the global `clearCache()`), subscriptions, in-memory only. Firefly path → tag maps (`readTags`, `writeTags`). **(a2) done:** `api()` now marks saved reads out of date by tag on writes (`invalidateFor`, using `readTags`/`writeTags`), instead of dirtying everything; a read that was in flight during a write stays out of date. `api.ts` keeps the retry, concurrency and status code. Still to do: move the cache itself onto `QueryClient` once pages stop reading `S.swr`/`S.dirtyAt` directly.
- **(b) Rendering** (started): Preact + `preact-render-to-string`. `core/view.ts` has `render(<Component/>)`, which returns the same `Html` type as `html```, so `paint()`, morphing and `data-onclick` handlers are unchanged and pages move over one at a time. `Raw` embeds helpers not yet ported. First page ported: Unusual (`pages/unusual.tsx`), with a test that its markup matches the old version (`test/view.test.tsx`, `test/fixtures/`). Next: port small pages (places, cleanup, review, rules), then shared helpers (`head`, `panelHead`, `doneState`) to components, then drop the fixtures. Stateful pages (Overview, transactions) come last and may use real client-side rendering.
- **(c) Gateway** (started): `gateway/` is plain Node/TypeScript: sessions (same cookie format as `app/session.js`, tested against it), token-bucket rate limits, the `/api` proxy (session + `X-Money` required, token added, cookies stripped, session renewed), sign-in/out, `money-alive`, static files with the CSP read from the nginx template. Run with `node gateway/gateway.ts`. Tests use a fake Firefly. **nginx stays in production** until parity: logos, map tiles, `/osm`, `/wx`, `/geo`, `/fx`, Apple Pay ingest (`app/ingest.js`) and page counts (`app/pages.js`) are still nginx-only, then the Dockerfile switch.
- **(d) Tests** (done for CI): `dev/smoke.ts` (`npm run smoke`) now runs all the checks CI used the Python test for, on the normal and the flaky demo server. `dev/smoke_test.py` stays only for the README screenshots (`--shots`, used by pages.yml); port that last.

## Rules
- CI (type check, lint, unit tests, build, smoke) must stay green on `next`.
- Small commits. Build on ideas from the "Speed up Firefly fetches" PR on `main`, don't duplicate it; rebase `next` on `main` when needed.
