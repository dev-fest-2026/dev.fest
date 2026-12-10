import { defineConfig } from 'vitest/config';

/** Offline replay of a recorded clip through the real heartbeat (replay-heartbeat.replay.ts). */
export default defineConfig({
  test: { include: ['scripts/*.replay.ts'], environment: 'node', testTimeout: 120_000 },
});
