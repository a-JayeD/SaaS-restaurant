# Restaurant OS — রেস্টুরেন্ট ওএস

A multi-tenant restaurant management PWA for Bangladesh: waiter ordering on ordinary Android phones, a kitchen board,
billing with audited corrections, manual payment records (cash, bKash, Nagad, card…), dues, owner sales reports,
a library of 78 ready dishes, platform administration and a public QR menu with five designs. Bangla + English throughout.

- **Frontend:** React 19 + TypeScript (strict), Vite 8, Tailwind CSS 4, TanStack Query, Zustand, React Router, vite-plugin-pwa (Workbox).
  The public menu is a separate ~13 KB (gz) Preact-compat bundle.
- **Backend:** Supabase — PostgreSQL 17 with Row Level Security on every table, all money logic in transactional
  `SECURITY DEFINER` RPCs with idempotency keys, Realtime (invalidation signals), Storage, and Edge Functions for the
  operations that need the Auth admin API.
- **Docs (the contract):** [`docs/`](docs/README.md). Implementation status and verification evidence:
  [`docs/IMPLEMENTATION_STATUS.md`](docs/IMPLEMENTATION_STATUS.md) · audit: [`docs/FINAL_AUDIT_REPORT.md`](docs/FINAL_AUDIT_REPORT.md),
  [`docs/SECURITY_AUDIT.md`](docs/SECURITY_AUDIT.md).
- **Live app, Android APK, updates (short guide):** [`docs/HOSTING_GUIDE_BN_EN.txt`](docs/HOSTING_GUIDE_BN_EN.txt).
- **Deploy it (from zero, free tier):** [`docs/HOSTING_GUIDE_FULL_BN_EN.txt`](docs/HOSTING_GUIDE_FULL_BN_EN.txt) — GitHub + Supabase +
  Cloudflare Pages, Bangla + English. Before real transactions: [`docs/PRODUCTION_CHECKLIST.md`](docs/PRODUCTION_CHECKLIST.md).

## Quick start (local)

Requirements: Node 22+ (tested with Node 24; `.node-version` pins 22 for Cloudflare), npm.
Step-by-step for beginners: [`docs/LOCAL_SETUP_GUIDE_BN_EN.txt`](docs/LOCAL_SETUP_GUIDE_BN_EN.txt).

```bash
npm ci
cp .env.example .env.local        # then fill in the values for your backend (see "Backends" below)
npm run dev                       # http://localhost:5173  (public menu: http://localhost:5173/m/<menu_code>)
```

### Backends

**A. Supabase CLI (recommended, needs Docker)**

```bash
npx supabase start                                    # Postgres, Auth, Storage, Realtime, Edge runtime + migrations + seed
cp supabase/functions/.env.example supabase/functions/.env
npx supabase functions serve --env-file supabase/functions/.env
npx supabase status -o env                            # copy API_URL and ANON_KEY into .env.local:
#   VITE_SUPABASE_URL=<API_URL>   VITE_SUPABASE_PUBLISHABLE_KEY=<ANON_KEY>
#   VITE_AUTH_IDENTIFIER_DOMAIN=auth.restaurant-os.local
```

**B. Local stack without Docker (dev/test harness)**

```bash
npm run local:stack -- --reset    # embedded PostgreSQL 17 + real PostgREST + Supabase-compatible gateway on :54321
                                  # writes .env.local automatically; then `npm run dev` in a second terminal
```

The harness downloads the PostgREST binary on first run and emulates Auth/Storage/Edge Functions in-process (it runs
the real Edge Function handlers). Realtime is not emulated — the app falls back to refetch-on-focus and 20-second
polling, by design. Use option A or a hosted project for realtime behaviour.

### Demo logins (seed data — local/staging only)

| Role | Phone | Password |
|---|---|---|
| Platform admin | 01700000001 | admin12345 |
| Owner (Demo Kitchen) | 01700000002 | owner12345 |
| Waiter Rahim / Karim | 01700000003 / 01700000004 | 123456 |
| Chef Selim | 01700000005 | 123456 |

Approval PIN for served corrections in the demo restaurant: `4826`.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server (staff app + public menu) |
| `npm run build` | Typecheck → public menu build (Preact) → staff build + service worker → bundle-budget check |
| `npm run preview` | Serve `dist/` (port 4173) |
| `npm run lint` | ESLint (bans `dangerouslySetInnerHTML`, second Supabase clients) |
| `npm run typecheck` | `tsc -b` for app, node/tests, service worker |
| `npm test` | Unit tests (phone, money, business date, bill math, i18n completeness) |
| `npm run test:db` | Database suite on a real PostgreSQL 17 (embedded) with all migrations: RLS, tenant isolation, RPCs, money, concurrency, reports, Edge Function handlers. `TEST_DATABASE_URL` runs it against another (throw-away) database |
| `npm run test:e2e` | Playwright on the production build with the API mocked: smoke, layout audit on 4 viewports, resilience/PWA. `E2E_FULL=1` adds the full business flow against a real backend; `COMPAT=1` adds Edge/Firefox/WebKit projects |
| `npm run test:all` | Every check in order (lint, typecheck, unit, DB, build, browser) with an honest PASS/FAIL/SKIPPED summary. `-- --skip-db`, `-- --skip-e2e`, `-- --compat` |
| `npm run local:stack` | Docker-free local backend (see above) |
| `npm run bootstrap:admin` | One-time: create the first platform admin (reads git-ignored `.env.bootstrap.local`; refuses once an admin exists — D-62) |
| `npm run check:identifier-domain` | CI guard: login identifier domain identical in frontend and Edge Functions |

## Environment variables

See [`.env.example`](.env.example). Only **publishable** values use the `VITE_` prefix. The Supabase service-role/secret
key is never used by the frontend; Edge Functions receive it from Supabase automatically.

| Variable | Where | Notes |
|---|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | frontend | Public by design (RLS protects data) |
| `VITE_APP_ORIGIN` | frontend | Builds QR/menu links. Buy the production domain **before** printing QR codes |
| `VITE_AUTH_IDENTIFIER_DOMAIN` / `AUTH_IDENTIFIER_DOMAIN` | frontend / Edge secret | Synthetic login identifier domain (D-01). **Must never change after launch** |
| `VITE_SUPPORT_PHONE` | frontend | Shown on the forgot-password sheet before login |
| `VITE_DEMO_MODE` | frontend | `true` shows a DEMO ribbon (staging only) |
| `ALLOWED_ORIGINS` | Edge secret | Comma-separated app origins allowed to call Edge Functions |

## Deploying

Follow **[`docs/HOSTING_GUIDE_FULL_BN_EN.txt`](docs/HOSTING_GUIDE_FULL_BN_EN.txt)** (beginner, 17 chapters). In short:

1. **Supabase project** (region closest to Bangladesh, e.g. Mumbai or Singapore). Auth: sign-ups **off**, email
   confirmations **off**, minimum password length 6, no character requirements.
2. `npx supabase link --project-ref <ref>` → `npx supabase db push --remote` (migrations 0001–0020) → run
   [`supabase/verify_deployment.sql`](supabase/verify_deployment.sql) in the SQL editor (every row `ok`) → deploy the five
   Edge Functions with `npx supabase functions deploy <name> --use-api` → `npx supabase secrets set AUTH_IDENTIFIER_DOMAIN=… ALLOWED_ORIGINS=…`.
   Later updates: staging first, backup first; `.github/workflows/deploy-db.yml` is manual-dispatch only.
3. First platform admin, once: dashboard "Add user" + `select public.bootstrap_platform_admin(…)`, or
   `npm run bootstrap:admin` with `.env.bootstrap.local` (self-disabling, D-62).
4. **Cloudflare Pages:** build command `npm run build`, output `dist`, the six `VITE_*` variables; Node 22 from
   `.node-version`. `public/_redirects` and `public/_headers` (CSP, HSTS, caching) are included.
5. Backups (the free tier has none): [`docs/BACKUP_AND_RECOVERY.md`](docs/BACKUP_AND_RECOVERY.md) — nightly encrypted
   workflow (`.github/workflows/backup.yml`) + weekly manual copy + quarterly restore drill.
6. Before real transactions: [`docs/PRODUCTION_CHECKLIST.md`](docs/PRODUCTION_CHECKLIST.md). Free-plan limits and the
   upgrade path: [`docs/FREE_HOSTING_LIMITATIONS.md`](docs/FREE_HOSTING_LIMITATIONS.md).

## Repository layout

```
docs/                    product, architecture, security, schema, workflows, UI system, status (the contract)
supabase/migrations/     0001–0020 forward-only SQL: schema, constraints, RLS, triggers, RPCs, storage, realtime, cron, grants, bootstrap
supabase/functions/      Edge Functions: _shared/core.ts + handlers.ts (runtime-agnostic), one entrypoint per function
supabase/seed.sql        LOCAL/STAGING demo data only (never production)
supabase/verify_deployment.sql  read-only post-migration checks (executed by tests/db/95)
src/app/                 providers, router (lazy per experience), guards, role layouts, stores, session
src/experiences/         auth · admin · owner · waiter · kitchen · public-menu (5 templates) · shared
src/components/          design system (ui), domain components, payment form, adjustments, toasts
src/lib/                 supabase client, rpc, errors, idempotency, realtime, phone, money, time, images, audio, qr, storage
src/i18n/                bilingual message catalog + renderer
src/pwa/                 service worker + update prompt
tests/db/                database & Edge Function integration suites (real PostgreSQL)
tests/unit/              pure unit tests
tests/e2e/               Playwright smoke, layout audit (4 viewports), resilience/PWA (mocked API), full flow (real backend)
scripts/                 local stack, bundle budgets, icons, bootstrap admin, identifier-domain guard, backup runbook
```

## Security model in one paragraph

Every tenant row carries `restaurant_id`; RLS checks an *active membership in an active restaurant with an active
profile and a live session* on every request; composite foreign keys make cross-tenant references impossible; clients
have no write grants on orders, bills, payments or dues — those change only through RPCs that authorize the caller from
the target row, lock rows in a fixed order, take an idempotency key and run in one transaction; history tables refuse
`DELETE` via triggers; the platform admin sees no tenant financials; the public menu is a single anon RPC returning
only public data. Details: [`docs/SECURITY_MODEL.md`](docs/SECURITY_MODEL.md).
