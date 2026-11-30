// LOCAL DEVELOPMENT / E2E ONLY — `npm run local:stack` (add `-- --reset` for a fresh database).
// Starts: embedded PostgreSQL 17 (5432x) with the Supabase shim + all migrations + demo seed,
// the real PostgREST binary, and the Supabase-compatible gateway on http://127.0.0.1:54321.
// Use `supabase start` instead when Docker is available.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, chmodSync } from 'node:fs';
import { join, resolve } from 'node:path';
import pg from 'pg';
import { signJwt } from './jwt.ts';
import { startGateway } from './gateway.ts';

const ROOT = resolve(import.meta.dirname, '../..');
const DIR = join(ROOT, '.local-stack');
const PG_PORT = Number(process.env.LOCAL_PG_PORT ?? 54322);
const PGRST_PORT = Number(process.env.LOCAL_PGRST_PORT ?? 54330);
const GW_PORT = Number(process.env.LOCAL_GATEWAY_PORT ?? 54321);
const JWT_SECRET = 'super-secret-jwt-token-with-at-least-32-characters-long';   // Supabase CLI's well-known local default
const PGRST_VERSION = 'v14.18';   // close to the PostgREST line used by hosted Supabase
const reset = process.argv.includes('--reset');
const children: ChildProcess[] = [];

function log(...a: unknown[]) {
  console.log('[local-stack]', ...a);
}

async function ensurePostgrest(): Promise<string> {
  const bin = join(DIR, 'bin', process.platform === 'win32' ? 'postgrest.exe' : 'postgrest');
  if (existsSync(bin)) return bin;
  mkdirSync(join(DIR, 'bin'), { recursive: true });
  const arch = process.arch === 'arm64' ? 'aarch64' : 'x86-64';
  const asset = process.platform === 'win32' ? `postgrest-${PGRST_VERSION}-windows-x86-64.zip`
    : process.platform === 'darwin' ? `postgrest-${PGRST_VERSION}-macos-${arch}.tar.xz`
      : `postgrest-${PGRST_VERSION}-linux-static-${arch}.tar.xz`;
  const url = `https://github.com/PostgREST/postgrest/releases/download/${PGRST_VERSION}/${asset}`;
  log('downloading PostgREST', url);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`PostgREST download failed: ${res.status}`);
  const archive = join(DIR, 'bin', asset);
  writeFileSync(archive, Buffer.from(await res.arrayBuffer()));
  execFileSync('tar', ['-xf', archive, '-C', join(DIR, 'bin')]);   // bsdtar on Windows 10+ extracts .zip too
  rmSync(archive, { force: true });
  if (process.platform !== 'win32') chmodSync(bin, 0o755);
  return bin;
}

async function startPostgres() {
  const { default: EmbeddedPostgres } = await import('embedded-postgres');
  const dataDir = join(DIR, 'pgdata');
  if (reset) rmSync(dataDir, { recursive: true, force: true });
  const fresh = !existsSync(join(dataDir, 'PG_VERSION'));
  const db = new EmbeddedPostgres({
    databaseDir: dataDir, user: 'postgres', password: 'postgres', port: PG_PORT, persistent: true,
    initdbFlags: ['--encoding=UTF8', '--locale=C'], onLog: () => {}, onError: (e: unknown) => console.error('[postgres]', String(e)),
  });
  if (fresh) await db.initialise();
  await db.start();
  const url = `postgres://postgres:postgres@127.0.0.1:${PG_PORT}/postgres`;
  if (fresh) {
    log('applying Supabase shim, migrations and demo seed…');
    const c = new pg.Client({ connectionString: url });
    await c.connect();
    await c.query(readFileSync(join(ROOT, 'supabase/tests/support/supabase-shim.sql'), 'utf8'));
    for (const f of readdirSync(join(ROOT, 'supabase/migrations')).filter((x) => x.endsWith('.sql')).sort()) {
      await c.query(readFileSync(join(ROOT, 'supabase/migrations', f), 'utf8'));
    }
    await c.query(readFileSync(join(ROOT, 'supabase/seed.sql'), 'utf8'));
    await c.end();
  }
  return { db, url };
}

async function main() {
  mkdirSync(DIR, { recursive: true });
  const { db, url } = await startPostgres();
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  const code = (await pool.query(`select menu_code from public.restaurants where name = 'Demo Kitchen' limit 1`)).rows[0]?.menu_code;

  const bin = await ensurePostgrest();
  const pgrst = spawn(bin, [], {
    env: {
      ...process.env,
      PGRST_DB_URI: `postgres://authenticator:authenticator@127.0.0.1:${PG_PORT}/postgres`,
      PGRST_DB_SCHEMAS: 'public',
      PGRST_DB_ANON_ROLE: 'anon',
      PGRST_JWT_SECRET: JWT_SECRET,
      PGRST_SERVER_PORT: String(PGRST_PORT),
      PGRST_SERVER_HOST: '127.0.0.1',
      PGRST_DB_POOL: '10',
      PGRST_LOG_LEVEL: 'error',
    },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  children.push(pgrst);

  const now = Math.floor(Date.now() / 1000);
  const anonKey = signJwt({ iss: 'supabase-local', role: 'anon', iat: now, exp: now + 10 * 365 * 86400 }, JWT_SECRET);
  const serviceKey = signJwt({ iss: 'supabase-local', role: 'service_role', iat: now, exp: now + 10 * 365 * 86400 }, JWT_SECRET);
  const publicUrl = `http://127.0.0.1:${GW_PORT}`;
  startGateway({ port: GW_PORT, postgrestPort: PGRST_PORT, jwtSecret: JWT_SECRET, storageDir: join(DIR, 'storage'), pool, serviceKey, anonKey, publicUrl });

  // Wait for PostgREST to answer.
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PGRST_PORT}/`, { headers: { Authorization: `Bearer ${anonKey}` } });
      if (r.status < 500) break;
    } catch { /* not yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }

  const envLocal = join(ROOT, '.env.local');
  const envBody = [
    '# Generated by scripts/local-stack/start.ts — LOCAL DEVELOPMENT ONLY',
    `VITE_SUPABASE_URL=${publicUrl}`,
    `VITE_SUPABASE_PUBLISHABLE_KEY=${anonKey}`,
    'VITE_APP_ORIGIN=http://localhost:5173',
    'VITE_AUTH_IDENTIFIER_DOMAIN=auth.restaurant-os.local',
    'VITE_SUPPORT_PHONE=+8801700000000',
    'VITE_DEMO_MODE=true',
    '',
  ].join('\n');
  if (!existsSync(envLocal) || readFileSync(envLocal, 'utf8').includes('Generated by scripts/local-stack')) writeFileSync(envLocal, envBody);
  writeFileSync(join(DIR, 'keys.json'), JSON.stringify({ url: publicUrl, anonKey, serviceKey, dbUrl: url, menuCode: code }, null, 2));

  log(`ready  → API ${publicUrl}  ·  Postgres ${url}`);
  log(`demo   → public menu http://localhost:5173/m/${code}`);
  log('logins → admin 01700000001/admin12345 · owner 01700000002/owner12345 · waiters 01700000003, 01700000004 · chef 01700000005 (123456)');
  log('now run `npm run dev` in another terminal. Ctrl+C stops everything.');

  const stop = async () => {
    children.forEach((c) => c.kill());
    await pool.end().catch(() => {});
    await db.stop().catch(() => {});
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((e) => {
  console.error(e);
  children.forEach((c) => c.kill());
  process.exit(1);
});
