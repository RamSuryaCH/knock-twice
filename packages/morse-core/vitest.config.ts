import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: 'morse-core',
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
