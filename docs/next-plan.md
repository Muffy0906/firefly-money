# `next`: rebuild plan

Long-lived branch. Does **not** merge to `main` until the owner says so. PRs for this work target `next`.

## Stages
- **(a) Data layer** (done first): `app/src/core/data/query.ts`. Keyed cache, shared in-flight reads, stale-while-revalidate, tag-based write invalidation (replaces the global `clearCache()`), subscriptions, in-memory only. Firefly path → tag maps (`readTags`, `writeTags`). **(a2) done:** `api()` now marks saved reads out of date by tag on writes (`invalidateFor`, using `readTags`/`writeTags`), instead of dirtying everything; a read that was in flight during a write stays out of date. `api.ts` keeps the retry, concurrency and status code. Still to do: move the cache itself onto `QueryClient` once pages stop reading `S.swr`/`S.dirtyAt` directly.
- **(b) Rendering** (later, ask first): small reactive lib (Preact or Lit) in place of the custom html/innerHTML handlers.
- **(c) Gateway** (later, ask first): testable gateway replacing nginx/njs.
- **(d) Tests** (started): `dev/smoke.ts` (`npm run smoke`) covers sign-in, handlers, every page and form, donuts, search; runs in CI beside the Python test. Remaining to port: the interaction sections (quick add, drafts, Overview customize/drag, bulk select, All time, cleanup, forecast), then screenshots; then drop `dev/smoke_test.py`.

## Rules
- CI (type check, lint, unit tests, build, smoke) must stay green on `next`.
- Small commits. Build on ideas from the "Speed up Firefly fetches" PR on `main`, don't duplicate it; rebase `next` on `main` when needed.
