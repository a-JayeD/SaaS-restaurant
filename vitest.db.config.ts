import { defineConfig } from 'vitest/config';

// Database integration tests: real PostgreSQL 17 (embedded binary) + Supabase compatibility shim + all migrations.
// Set TEST_DATABASE_URL to run against an existing database instead (e.g. `supabase start` → postgres://postgres:postgres@127.0.0.1:54322/postgres
// on a throwaway database only: the suite writes fixtures).
export default defineConfig({
  test: {
    include: ['tests/db/**/*.test.ts'],
    globalSetup: ['tests/db/support/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 180_000,
    pool: 'forks',
  },
});
