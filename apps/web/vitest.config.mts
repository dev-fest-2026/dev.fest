import { defineConfig } from 'vitest/config';

/** Unit tests for pure browser-side logic (no DOM, no Next.js). */
export default defineConfig({
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
});
