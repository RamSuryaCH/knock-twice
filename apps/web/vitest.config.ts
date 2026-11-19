import { defineProject } from 'vitest/config';

// Logic tests (scheduler, tap controller, room client, QR encoder, flash
// safety) run in node with fake timers and fake browser objects. Rendered
// screens are checked with react-dom/server here, and with axe-core in a real
// browser by e2e/smoke.mjs.
export default defineProject({
  esbuild: { jsx: 'automatic' },
  test: {
    name: 'web',
    environment: 'node',
    include: ['tests/**/*.test.{ts,tsx}'],
  },
});
