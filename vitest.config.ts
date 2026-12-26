import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    // Hundreds of random families take a while on a busy computer.
    testTimeout: 60_000
  }
});
