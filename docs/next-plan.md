# `next`: rebuild plan

Long-lived branch. Does **not** merge to `main` until the owner says so. PRs for this work target `next`.

## Stages
- **(a) Data layer** (done first): `app/src/core/data/query.ts`. Keyed cache, shared in-flight reads, stale-while-revalidate, tag-based write invalidation (replaces the global `clearCache()`), subscriptions, in-memory only. Firefly path → tag maps (`readTags`, `writeTags`). Not yet wired into `api.ts`; next step is routing `api()` through it, keeping the retry/limit/status code in `api.ts` as the fetcher.
- **(b) Rendering** (later, ask first): small reactive lib (Preact or Lit) in place of the custom html/innerHTML handlers.
- **(c) Gateway** (later, ask first): testable gateway replacing nginx/njs.
- **(d) Tests** (later): TypeScript Playwright replacing the Python smoke test.

## Rules
- CI (type check, lint, unit tests, build, smoke) must stay green on `next`.
- Small commits. Build on ideas from the "Speed up Firefly fetches" PR on `main`, don't duplicate it; rebase `next` on `main` when needed.
