import { defineConfig } from 'vitest/config';

// Unit and page tests (npm test). What needs a real browser lives in dev/smoke.ts.
const all = ['test/**/*.test.ts', 'test/**/*.test.tsx', 'gateway/**/*.test.ts'];
// These replace window.location or read a streamed answer, which only works in a process of its own. The rest share theirs,
// which takes half the time.
const alone = ['apihang', 'batch', 'base.window', 'currencyfresh', 'foreigncurrency', 'map', 'progress'].map(f => `test/${f}.test.ts`);
const common = { environment: 'jsdom', setupFiles: ['test/setup.ts'] };
export default defineConfig({
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  test: {
    projects: [
      { extends: true, test: { ...common, name: 'app', include: all, exclude: alone, pool: 'vmThreads' } },
      { extends: true, test: { ...common, name: 'alone', include: alone, pool: 'forks' } },
    ],
  },
});
