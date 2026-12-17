import { defineConfig } from 'vitest/config';

// Unit tests for the app's pure logic (npm test). The page-level checks live in dev/smoke_test.py.
export default defineConfig({
  // app/agent.js imports its tools the way nginx's njs does (js_path), by file name
  resolve: { alias: { 'agent-core.js': new URL('./app/agent-core.js', import.meta.url).pathname } },
  test: {
    environment: 'jsdom',
    include: ['test/**/*.test.ts'],
    setupFiles: ['test/setup.ts'],
  },
});
