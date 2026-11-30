# Security Audit (Prompt 3)

> Date: 2026-11-30 · Scope: database (RLS, grants, RPCs, triggers, storage policies), Edge Functions, frontend,
> build/deploy configuration, secrets handling.
> Method: **direct database requests under the same roles PostgREST uses** (`anon`, `authenticated` with a JWT claim
> set, `service_role`) on a real PostgreSQL 17 with all migrations — not through the UI. Every claim below names the
> test that exercised it. **RLS being enabled is not treated as proof of anything**; access boundaries were attacked.
> What was *not* tested is listed in §5. This document does not declare the system "production-secure".

## 1. Test evidence

| Suite (`npm run test:db`) | Tests | Focus |
|---|---|---|
| `tests/db/80_security_audit.test.ts` | 31 | Two fully populated restaurants (A, B); every request from A targets B |
| `tests/db/10_tenancy_auth.test.ts` | (Prompt 2) | Tenant isolation on 19 tables, writes, storage paths; admin has no financial access; deactivation / revoked sessions / suspension |
| `tests/db/00_schema.test.ts` | (Prompt 2) | RLS on every table, no anon table grants, no financial write grants, service-role-only functions, `search_path` pinned on every `SECURITY DEFINER` |
| `tests/db/60_edge_functions.test.ts` | (Prompt 2) | Real Edge Function handlers: unauthenticated / non-admin / foreign origin refused, atomic account creation with compensation |
| `tests/db/85_bootstrap_deploy.test.ts` | 3 | One-time platform-admin bootstrap: not executable by API roles, self-disabling, identifier validation; server-key selection |
| `tests/db/70_test_restaurant_bd.test.ts` | 15 | "Test Restaurant BD": unauthorized admin operations rejected, duplicate-request races, financial invariants |
| `tests/db/90_backup_restore.test.ts` | 1 | Isolation still holds after a restore |

Full run: **12 files, 126 tests, all passing** (see FINAL_AUDIT_REPORT.md §1 for the exact command output).

## 2. Results by attack class

| Attack | Test (80 unless noted) | Result |
|---|---|---|
| **Cross-tenant reads** of employees (memberships + profiles), tables, menu categories/items, sessions, orders, order items, adjustments, bills, bill items, payments, dues, direct sales, settings, fee records, audit log, notifications, status events | "A's owner, waiter and chef read no … of B" (18 resources × 3 roles); "cannot see B's employee profiles or directory" | **0 rows** for every resource and role |
| **IDOR / BOLA via RPC** with B's ids: session/bill detail, open session, table overview, kitchen board, active orders, sales/collector/bill/due/correction reports, data export, PIN status | "cannot open B's objects by id through any RPC" (13 RPCs) | `FORBIDDEN` for all |
| **Cross-tenant writes / unauthorized bill changes**: place order on B's table, adjust/bill B's order, settle/void B's bill, void B's payment, collect/write off B's due, close B's session, kitchen transitions, deactivate B's staff, set B's PIN, direct sale in B, verify B's PIN | "cannot change B's orders, bills, payments, dues or tables" (15 RPCs) | `FORBIDDEN` for all; B's open bill unchanged (`open`, paid 0.00) |
| **Direct table writes** (bypassing RPCs) | "cannot write B rows directly, or move its own rows into B"; "nobody but definer functions can write money tables" | RLS `WITH CHECK` blocks inserts into B; updates match 0 rows; changing `restaurant_id` denied by column grants; **INSERT/UPDATE/DELETE on bills, payments, dues, orders, order items, audit log denied for owner, waiter and anon** |
| **Financial tampering** with client-supplied values | "client-supplied money is never trusted" | negative / sub-paisa amounts, unknown method, tendered < amount → `VALIDATION_FAILED`; over-payment (single or split) → `PAYMENT_EXCEEDS_DUE`; > 4 split lines → `VALIDATION_FAILED`; partial payment without a due reason → `DUE_REASON_REQUIRED`; bill untouched. Totals are always recomputed server-side from stored prices (70: historical price change leaves old bills unchanged) |
| **Duplicate requests** | 70: parallel identical idempotency keys for order, bill, payment, direct sale, close; Prompt 2 concurrency tests | exactly one effect each |
| **Role escalation** | "users cannot elevate themselves" | self-update of `is_active`/`must_change_password` denied (column grants); insert into `platform_admins` / `restaurant_memberships` denied; waiter cannot change own role (0 rows); owner cannot promote staff to owner via direct update (RLS `WITH CHECK`); users may change only their own display preferences |
| **Unauthorized account creation / restaurant creation / owner or admin assignment** | "no API role can create restaurants, owners, admins or staff" + 85 bootstrap tests | `admin_provision_restaurant`, `link_or_create_membership`, `finish_password_reset`, `apply_identity_update`, `can_manage_account`, `bootstrap_platform_admin(_needed)` → `permission denied for function` for owner, waiter and anon. Even via `service_role`, the functions re-check the claimed actor (waiter actor → `FORBIDDEN`; owner of A acting on B → `FORBIDDEN`). There is no sign-up path (`enable_signup = false`) |
| **Anonymous access** | "anon can execute only the public menu function"; 00_schema | anon can execute exactly one function (`get_public_menu`), which returns only public fields (name, display names, taglines, address, contact phone, logo/cover paths) |
| **Secrets in the database** | "never exposes secrets, grants, idempotency responses…" | `restaurant_secrets` (PIN hash), `approval_grants`, `idempotency_keys`, `restaurant_counters` → permission denied; other users' notifications invisible and not updatable; notification payload not writable; non-public platform settings hidden |
| **Password handling** | "stores no passwords in application tables" | no password/secret/token columns in `public` (only the boolean `must_change_password`); approval PIN stored as bcrypt (or unset); login passwords live only in Supabase Auth (bcrypt); temporary passwords are generated with a CSPRNG and shown once |
| **Session handling** | "a globally deactivated account and a revoked session lose access immediately" | deactivation → `FORBIDDEN` on the next request; deleting the session (what a password reset does) → `FORBIDDEN` and 0 rows even with a still-valid JWT; a forged JWT for a user without profile/membership sees nothing |
| **Storage** | "avatars are private per restaurant; menu-image writes are restricted to the owner prefix" | A's owner sees none of B's avatars; anon sees no avatars; same-restaurant staff can; A cannot upload into or delete from B's `menu-images` prefix; `menu-images` rejects SVG (script-capable) and is capped at 1 MiB |
| **Bootstrap abuse** | 85 | after the first admin exists every call returns `BOOTSTRAP_ALREADY_DONE`; identifier must equal the phone digits; concurrent attempts serialized by a table lock |
| **Service key exposure** | CI step "No secret keys in the browser bundle"; local scan (this audit) | `dist/` contains no `sb_secret_…` key material and no JWT payload with `role=service_role`; no `VITE_*SECRET*`/`*SERVICE*` variables exist; repository scan found only throw-away localhost credentials of the embedded test database (allow-listed in `.gitleaks.toml`) |
| **Edge Function auth** | 60 + `supabase/config.toml` | gateway `verify_jwt = true` **and** in-code `auth.getUser(token)` **and** database authorization (`edge_caller_context`) — three layers; CORS allow-list + `ORIGIN_NOT_ALLOWED`; POST only; coded errors without internals |

## 3. Findings and fixes in this audit

| # | Severity | Finding | Fix |
|---|---|---|---|
| S-1 | Major | First-admin bootstrap script had no one-time lock and could leave a half-created admin (profile rows cannot be deleted, so its compensation could fail) | New service-role-only `public.bootstrap_platform_admin` (migration 0020): atomic, identifier-validated, **self-disabling once any admin exists**, audited; script and dashboard path both use it; credentials only from a git-ignored local env file (D-62) |
| S-2 | Major | Edge Functions read only the legacy `SUPABASE_SERVICE_ROLE_KEY`; on projects using the new API keys account management would fail, tempting operators to paste keys manually | `serverKey()` reads Supabase's injected `SUPABASE_SECRET_KEYS` (JSON, `default`), then legacy names; nothing to copy by hand (tested in 85) |
| S-3 | Major (operational) | `deploy-db.yml` applied migrations to production automatically on every push touching `supabase/` | Manual dispatch only, with a typed project-ref confirmation and migration status shown first |
| S-4 | Minor | Restore runbook used `pg_restore --disable-triggers` (needs superuser; would fail on Supabase and invite running as a more privileged role) | Restore via `session_replication_role = replica` in one transaction; logic tested (90) |
| S-5 | Minor | No secret-scan allow-list; gitleaks would flag test fixtures, encouraging people to disable the scan | `.gitleaks.toml` extends the default rules and allow-lists only named dev/test files |
| S-6 | Considered, not changed | Research note suggested `verify_jwt = false` for projects on new keys | Supabase's guidance is to keep it **on** for functions called only with user JWTs (all five are); kept on (D-61) |

## 4. Dependency audit

`npm audit --omit=dev`: **0 vulnerabilities** in runtime dependencies (2026-11-30).
`npm audit` (incl. dev): 4 moderate advisories in build tooling only (`workbox-build` → `glob`/`minimatch`, ReDoS /
cancellation issues). They run on the build machine with our own fixed glob patterns and never reach the browser; the
suggested "fix" downgrades `vite-plugin-pwa`. Accepted; re-check when `vite-plugin-pwa` updates.

## 5. Not verified / residual risks (honest list)

| Risk | Why it matters | Status / mitigation |
|---|---|---|
| **Hosted Supabase not exercised** | Tests ran on PostgreSQL 17 + a Supabase compatibility shim. Hosted Auth (GoTrue), PostgREST and Storage API versions may differ | Run PRODUCTION_CHECKLIST §D on staging; optionally `TEST_DATABASE_URL=<staging> npm run test:db` against a throw-away staging database |
| Session revocation on hosted Auth | Liveness/revocation rely on `auth.sessions` access from `SECURITY DEFINER` functions owned by `postgres` | Verified locally; confirm on staging: reset a password → the old device loses access (checklist D) |
| Synthetic identifier domain acceptance | Hosted Auth may reject reserved/odd domains | Use a domain you control or your `*.pages.dev` name; bootstrap fails early (before any data) if rejected; script refuses `.local/.test/.example` on hosted URLs |
| Storage API enforcement | Storage RLS policies were tested at SQL level, not through the Storage HTTP API | Checklist D (owner upload works; staff of another restaurant cannot read avatars) |
| Realtime authorization | `postgres_changes` delivery relies on Supabase Realtime applying RLS per subscriber | Realtime carries only invalidation signals; data is always re-read through RLS-protected RPCs. Live delivery untested |
| **No MFA for platform admins** (aal2) | A stolen admin password allows account management for all restaurants (not their financial data) | Open item. Mitigate: strong unique password, admin login only on own device, 2FA on Supabase/GitHub/Cloudflare |
| Tokens in `localStorage` (supabase-js default) | An XSS bug would expose the session | CSP `script-src 'self'`, no `dangerouslySetInnerHTML` (lint-banned), React escaping; `style-src 'unsafe-inline'` remains (Tailwind/runtime styles) |
| Public menu codes are enumerable | 7-character codes could be guessed | Only public menu data is exposed; suspended restaurants return the same "unavailable" shape |
| Auth brute force | Rate limits are per IP (Supabase defaults); the app adds client backoff only | Default token limit 150 / 5 min / IP; adjust in dashboard; approval PIN has server-side lockout |
| Backups contain personal data and password hashes | Leaked backups expose phones and bcrypt hashes | Encrypted with age before leaving the machine/runner; private key offline |
| Free plan operations | Pausing / no backups are availability risks, not confidentiality ones | FREE_HOSTING_LIMITATIONS.md; Pro recommended for commercial use |
| Physical device security | Shared restaurant phones | Per-person accounts; owner can deactivate or reset (revokes sessions) |
