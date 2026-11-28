import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Integration tests talk to the docker compose infra (Postgres, Redis, OpenSandbox).
    include: ['src/**/*.test.ts'],
    setupFiles: ['./test/setup.ts'],
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
