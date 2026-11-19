import { defineConfig } from 'vitest/config';

// Root config: every workspace package or app that ships a vitest.config.ts
// becomes its own project, so `pnpm test` at the root runs all of them.
// Apps (apps/server, apps/web) can pick their own environment (node, jsdom).
export default defineConfig({
  test: {
    projects: ['packages/*/vitest.config.ts', 'apps/*/vitest.config.ts'],
  },
});
