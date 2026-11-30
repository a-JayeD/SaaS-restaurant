import { readdirSync, readFileSync, rmSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import pg from 'pg';
import type { TestProject } from 'vitest/node';

const ROOT = resolve(import.meta.dirname, '../../..');
const PORT = Number(process.env.TEST_PG_PORT ?? 54420);
let embedded: { stop: () => Promise<void> } | null = null;

export async function applySchema(connectionString: string) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await client.query(readFileSync(join(ROOT, 'supabase/tests/support/supabase-shim.sql'), 'utf8'));
    const dir = join(ROOT, 'supabase/migrations');
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
      try {
        await client.query(readFileSync(join(dir, file), 'utf8'));
      } catch (e) {
        const err = e as Error & { position?: string; where?: string };
        throw new Error(`Migration ${file} failed: ${err.message}${err.where ? `\n${err.where}` : ''}${err.position ? ` (pos ${err.position})` : ''}`, { cause: e });
      }
    }
  } finally {
    await client.end();
  }
}

export default async function setup(project: TestProject) {
  let url = process.env.TEST_DATABASE_URL;
  if (!url) {
    const { default: EmbeddedPostgres } = await import('embedded-postgres');
    const dataDir = join(ROOT, '.tmp', 'pg-test');
    rmSync(dataDir, { recursive: true, force: true });
    mkdirSync(join(ROOT, '.tmp'), { recursive: true });
    const pgInstance = new EmbeddedPostgres({
      databaseDir: dataDir, user: 'postgres', password: 'postgres', port: PORT, persistent: false,
      initdbFlags: ['--encoding=UTF8', '--locale=C'],
      onLog: () => {}, onError: () => {},
    });
    await pgInstance.initialise();
    await pgInstance.start();
    embedded = pgInstance;
    const admin = new pg.Client({ connectionString: `postgres://postgres:postgres@localhost:${PORT}/postgres` });
    await admin.connect();
    await admin.query("create database restaurant_os_test encoding 'UTF8' template template0");
    await admin.end();
    url = `postgres://postgres:postgres@localhost:${PORT}/restaurant_os_test`;
  }
  try {
    await applySchema(url);
  } catch (e) {
    if (embedded) await embedded.stop();
    throw e;
  }
  project.provide('databaseUrl', url);
  return async () => {
    if (embedded) await embedded.stop();
  };
}

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}
