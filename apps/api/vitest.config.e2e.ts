import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // The e2e files share one test database: run them one after another.
    fileParallelism: false,
    hookTimeout: 30_000,
  },
});
