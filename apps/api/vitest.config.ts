import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Integration tests talk to the docker compose infra (Postgres, Redis, OpenSandbox).
    include: ['src/**/*.test.ts'],
    globalSetup: ['./test/global-setup.ts'],
    setupFiles: ['./test/setup.ts'],
    // Files share one test database (and its migrations): run them one at a time.
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
