import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['scripts/verify-landmarks.check.ts'],
    environment: 'node',
    testTimeout: 120_000,
  },
});
