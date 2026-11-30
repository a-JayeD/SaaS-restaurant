#!/usr/bin/env node
// Runs every automated check in order and prints an honest summary (a step that did not run is shown as SKIPPED,
// never as passed). Exit code is non-zero if any step failed.
//
//   npm run test:all                    lint, typecheck, unit, database, build, browser (smoke + 4 viewports + resilience/PWA)
//   npm run test:all -- --skip-db       skip the PostgreSQL suite
//   npm run test:all -- --skip-e2e      skip the browser suites
//   npm run test:all -- --compat        also run the smoke suite on Edge, Firefox and WebKit
//                                       (Firefox/WebKit need `npx playwright install firefox webkit` once)
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const args = new Set(process.argv.slice(2));

// The browser suites mock the Supabase API at the network layer, so the build only needs well-formed PUBLIC values.
// If you have your own .env / .env.local, it is used instead (and still never contains secrets).
const PLACEHOLDERS = {
  VITE_SUPABASE_URL: 'https://example.supabase.co',
  VITE_SUPABASE_PUBLISHABLE_KEY: 'test-placeholder-publishable-key',
  VITE_AUTH_IDENTIFIER_DOMAIN: 'auth.restaurant-os.local',
  VITE_APP_ORIGIN: 'https://app.example.com',
};
const hasEnvFile = ['.env', '.env.local', '.env.production', '.env.production.local'].some((f) => existsSync(f));
const buildEnv = { ...process.env };
if (!hasEnvFile) for (const [k, v] of Object.entries(PLACEHOLDERS)) buildEnv[k] ??= v;

const steps = [
  { name: 'Lint', cmd: 'npm run lint' },
  { name: 'Typecheck', cmd: 'npm run typecheck' },
  { name: 'Unit tests', cmd: 'npm test' },
  { name: 'Database + Edge Function tests (PostgreSQL 17)', cmd: 'npm run test:db', skip: args.has('--skip-db') && '--skip-db' },
  { name: 'Production build + bundle budgets', cmd: 'npm run build', env: buildEnv },
  { name: 'Browser tests (smoke, 4 viewports, resilience/PWA)', cmd: 'npx playwright test', env: buildEnv, needs: 'Production build + bundle budgets', skip: args.has('--skip-e2e') && '--skip-e2e' },
  { name: 'Browser compatibility (Edge, Firefox, WebKit)', cmd: 'npx playwright test --project=compat-edge --project=compat-firefox --project=compat-webkit', env: { ...buildEnv, COMPAT: '1' }, needs: 'Production build + bundle budgets', skip: !args.has('--compat') && 'add --compat' },
];

const results = [];
for (const step of steps) {
  const blocker = step.needs && results.find((r) => r.name === step.needs && r.status !== 'PASS');
  if (step.skip || blocker) {
    results.push({ name: step.name, status: 'SKIPPED', note: step.skip || `${step.needs} did not pass` });
    continue;
  }
  console.log(`\n━━━ ${step.name} ━━━  (${step.cmd})`);
  const t0 = Date.now();
  const r = spawnSync(step.cmd, { stdio: 'inherit', shell: true, env: step.env ?? process.env });
  results.push({ name: step.name, status: r.status === 0 ? 'PASS' : 'FAIL', note: `${((Date.now() - t0) / 1000).toFixed(0)} s` });
}

console.log('\n━━━ Summary ━━━');
for (const r of results) console.log(`${r.status.padEnd(8)} ${r.name}${r.note ? `  (${r.note})` : ''}`);
if (!hasEnvFile) console.log('\nNote: the build used placeholder PUBLIC values (no .env file found). dist/ is a test build — Cloudflare Pages builds its own.');
process.exit(results.some((r) => r.status === 'FAIL') ? 1 : 0);
