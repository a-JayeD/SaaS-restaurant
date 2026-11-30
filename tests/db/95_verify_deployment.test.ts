// Keeps supabase/verify_deployment.sql (hosting guide, chapter 4, steps 8–12) honest: it runs the exact file against a
// database built from all migrations and requires every check to pass.
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { sql } from './support/db';

it('supabase/verify_deployment.sql passes on a database built from the migrations', async () => {
  const rows = await sql<{ step: number; item: string; found: string; expected: string; ok: boolean | null }>(readFileSync('supabase/verify_deployment.sql', 'utf8'));
  expect(rows.length).toBeGreaterThanOrEqual(18);
  const failed = rows.filter((r) => r.ok === false);
  expect(failed, JSON.stringify(failed, null, 1)).toEqual([]);
  // Only the pg_cron row may be "not applicable" (the local test database has no pg_cron; hosted Supabase does).
  expect(rows.filter((r) => r.ok === null).map((r) => r.item)).toEqual(['daily maintenance job (pg_cron)']);
});
