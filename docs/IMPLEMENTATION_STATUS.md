# Implementation Status (Prompt 2 build · Prompt 3 audit)

> Snapshot: 2026-11-30 (updated after the Prompt 3 QA / security / deployment audit). What is built, how it was verified,
> what is incomplete and what still carries risk. "Verified" always names the test that ran. Nothing below claims a test
> that was not executed. Prompt 3 details: [FINAL_AUDIT_REPORT.md](FINAL_AUDIT_REPORT.md), [SECURITY_AUDIT.md](SECURITY_AUDIT.md).

## 1. Verification summary

| Suite | Command | Environment | Result |
|---|---|---|---|
| All of the below, in order | `npm run test:all` | — | **all PASS** |
| Database & Edge Function integration | `npm run test:db` | Real PostgreSQL 17.12 (embedded binary) + Supabase compatibility shim + all 20 migrations | **126 / 126 passed** (12 files; Prompt 3 added Test Restaurant BD, security audit, bootstrap, backup/restore, deployment verification) |
| Unit | `npm test` | Node | **29 / 29 passed** |
| Browser (API mocked) | `npm run test:e2e` | Production build via `vite preview`, Chrome: smoke (Pixel 5), layout audit on 360×640 / Pixel 7 / 1280×800 / 1440×900, resilience + PWA | **47 / 47 passed** |
| Browser compatibility | `npm run test:all -- --compat` | smoke suite on Edge, Firefox, WebKit (iPhone 13 profile) | **42 / 42 passed** |
| Typecheck | `npm run typecheck` | app, node/tests, service worker | clean |
| Lint | `npm run lint` | ESLint flat config | clean |
| Build + budgets | `npm run build` | staff initial JS **188.0 KB gz** (budget 200), public menu **13.0 KB gz** incl. largest template (budget 70), precache 1,507 KiB | pass |
| Full business flow in a browser against a real backend | `E2E_FULL=1 npx playwright test --project=full-phone` | needs `supabase start` (Docker) or a staging project; CI `e2e` job fixed to run it | **written, NOT run** (see §4) |

The database suite exercises the same code paths the UI calls (every RPC, every RLS policy, the Edge Function handlers
with only the Auth admin API faked). The browser smoke suite verifies UI wiring with mocked responses. The remaining gap
is a browser run against a live backend (realtime delivery, real Auth sessions, Storage uploads).

## 2. Final checklist (Prompt 2 §13)

| # | Item | Status | Evidence |
|---|---|---|---|
| 1 | Admin can create a restaurant | Verified (server) · UI built | `60_edge_functions` › *creates restaurant + owner login + membership atomically*, *links an existing phone identity*, *compensates…no orphan login*; UI `admin/RestaurantPages.tsx` |
| 2 | Owner can log in | Verified (server + mocked UI) | `60_edge_functions` (password works after creation), `10_tenancy_auth` › *get_my_context routes the owner*; smoke › *routes owner to /owner* |
| 3 | Owner can create a waiter and chef | Verified (server) · UI built | `60_edge_functions` › *owner creates a waiter and a chef; they can log in…* |
| 4 | Employee accounts can log in | Verified (server + mocked UI) | same test (bcrypt password check + `get_my_context` as the new waiter); smoke › *routes waiter/chef* |
| 5 | Correct interface per person | Verified (mocked UI) | smoke › *routes waiter → /waiter, chef → /kitchen, owner → /owner, admin → /admin, multi → /workspace, blocked → /blocked* |
| 6 | Owner can create and edit menu items | Verified (server: RLS writes) · UI built | `20_menu_public` › *owner updates, hides (availability) and archives items*; fixtures create categories/items through owner RLS writes |
| 7 | Public QR menu works without authentication | Verified (server + mocked UI) | `20_menu_public` › *serves only public data…to anon*; `00_schema` › *anon may execute only get_public_menu*; smoke › public menu tests |
| 8 | Five templates display real menu data | Verified (mocked UI) | smoke › *template classic / modern_cards / minimal / premium_dark / bengali_heritage renders real menu data*; `20_menu_public` › *switching templates changes no menu rows* |
| 9 | Multiple separate orders for one table | Verified (server) | `30_ordering_kitchen` › *creates separate orders (tickets) for one table in the same session, by different waiters* |
| 10 | Chef sees separate order tickets | Verified (server + mocked UI) | `30_ordering_kitchen` (kitchen board RPC, no prices); smoke › *routes chef* (ticket #101 with customization chip) |
| 11 | Chef can start and complete preparation | Verified (server) | `30_ordering_kitchen` › *New → Preparing → Ready…*, *kitchen undo within 15 s* |
| 12 | All waiters receive ready notifications | Verified (server: notification rows per active waiter) · realtime delivery not run | `30_ordering_kitchen` › *…notifies every active waiter* |
| 13 | Any waiter can pick up a ready order | Verified (server) | same test: picked up by a different waiter, others' alerts resolved with the picker's name, second pickup → `ORDER_ALREADY_PICKED_UP`, chef → `FORBIDDEN` |
| 14 | Payment and due records are correct | Verified (server) | `40_billing_payments` › split payments with change, partial + due, pure due, D-45 waiter collection, write-off, void payment, retries/concurrency |
| 15 | Audited bill adjustment | Verified (server) | `40_billing_payments` › *water-bottle scenario (2 → 1)*; `30_ordering_kitchen` › *served corrections need a single-use owner-PIN grant…* |
| 16 | Owner sees correct sales and payment statistics | Verified (server) | `50_reports_admin` › *daily summary reconciles exactly with stored bills and payments* |
| 17 | Employee attribution is correct | Verified (server) | `50_reports_admin` › *collections are attributed to the collector, separately from order creators* |
| 18 | Direct owner sales recorded separately | Screen removed (D-68) · server still tested | `50_reports_admin` › *direct sales are bills with source=direct, attributed to the owner* |
| 19 | Table closure works correctly | Verified (server) | `40_billing_payments` › *close guards: unbilled → open bill → kitchen; documented dues may remain; next guest gets a new session* |
| 20 | Restaurant data is isolated | Verified (server) | `10_tenancy_auth` › tenant isolation block (19 tables, writes, RPCs, storage paths, admin has no financial access) |
| 21 | Auth and RLS prevent unauthorized access | Verified (server) | `00_schema` (RLS on every table, no anon grants, no financial write grants, service-role-only functions), deactivation/revoked-session/suspension tests |
| 22 | Mobile interfaces on common sizes | Verified on emulated viewports · physical devices not tested | Prompt 3 layout audit (`tests/e2e/responsive.spec.ts`): no horizontal overflow, all targets ≥ 48 px, Bangla web font loaded, images lazy/sized on 4 viewports × 22 screens. Not yet checked on a physical 2–3 GB Android device or at 130 % font scale |

## 3. Modules

| Module | Status | Notes |
|---|---|---|
| A · Authentication | Done | One login (phone + password), synthetic identifier (D-01), routing per role, workspace picker, blocked screen, forced password change, session liveness in RLS, backoff, logout |
| B · Admin dashboard | Done | Overview, list/search/filter, create (atomic, link-existing, compensation), edit, suspend/archive/restore with reason, owners (reset password, change phone, add owner, deactivate account), fee ledger (generate, record, waive), platform settings, activity |
| C · Owner dashboard | Done | Home KPIs (clickable), alerts, setup checklist, activity; employees (add/edit/photo/phone/role/reset/deactivate); food library of 78 dishes; menu (categories, items, images, bilingual, availability, order, archive/restore); 5 templates + live preview; tables (add/rename/reorder/disable, live overview, session view, close forgotten table); dues; counter settlement; corrections; settings, PIN & policy, presets, branding; data export |
| D · Waiter | Done | Table grid (colour + icon + text), ready banner, menu picker with search/categories/images/customization/notes, persisted cart, review & confirm (idempotent), success screen, session screen, adjust order, make bill with adjustments + PIN, bill, payment (full/partial/due/split/change/TrxID), receipt, table empty with guard shortcuts, ready queue, active orders |
| E · Kitchen | Done | Phone tabs / tablet columns, tickets with customizations and notes, changed/cancelled/late indicators, optimistic transitions, 15-s undo, pulse + vibration, wake lock |
| F · Reports | Done | Summary, by collector (owner direct sales split out), by order creator, bills (status/source/waiter/table filters, keyset pagination, CSV), payments drill-down, bill details with adjustment history and timeline, corrections, dues |
| G · Public menu | Done | `/m/<code>` (+ `/menu/<code>` alias), 5 templates, language toggle, item sheet, lazy WebP images, SWR cache, unavailable page, preview ribbon |
| QR | Done | Client-side QR from the stable URL, colour styles/regenerate, PNG, A6 card PNG, print, copy/share |
| PWA | Done | Manifest, icons (incl. maskable), service worker (precache, menu images cache-first, public menu network-first, push handler), update prompt guarded during money flows, splash |
| Database & security | Done | 19 migrations, composite FKs, checks, partial unique indexes, RLS on all tables, storage policies, audit trail, no-delete/immutability triggers, idempotency, cron |
| Realtime | Implemented, not run live | One channel per workspace, throttled invalidation, reconnect/visibility/online refetch, 20-s polling safety net, connection indicator |

## 4. Incomplete / not verified

0. **No hosted deployment has been performed or tested** (Supabase/Cloudflare accounts are the operator's). Follow
   `docs/HOSTING_GUIDE_FULL_BN_EN.txt` and `docs/PRODUCTION_CHECKLIST.md`.
1. **Browser run against a live backend.** `tests/e2e/full-flow.spec.ts` covers checklist items 1–19 through the real UI but
   was not executed: starting the Docker-free local stack (downloads and runs the PostgREST binary) was not permitted in
   this environment, and Docker is not installed. Run it with `supabase start` (see README) or `npm run local:stack`.
2. **Realtime delivery** (Supabase Realtime websocket) is untested; correctness does not depend on it (polling + refetch).
3. **Storage uploads** (menu images, logos, avatars) were not exercised end-to-end; the storage RLS policies are tested.
4. **Web Push** (FR-NOT-03, S priority, phase 8): service-worker push handler exists; subscription UI and `push-dispatch` function are not implemented.
5. **First-use coach marks** (FR-UX-06, S) are not implemented.
6. **Platform-admin MFA (aal2)** is not enforced yet (phase 2 in the security model).
7. **Physical-device performance** (2 GB Android, smoothness of the new motion) and an axe/TalkBack audit have not been done.
8. Admin activity labels show the audit action code (e.g. `restaurant status change`) rather than translated text.
9. Backup/restore: restore logic verified (`90_backup_restore`); the `pg_dump`/`psql` commands were not executed on the
   development machine — the first restore drill must confirm them.

## 5. Risks to check on the first real deployment

| Risk | Why | Mitigation |
|---|---|---|
| GoTrue may reject the synthetic identifier domain | Newer Supabase Auth versions validate email domains | Use a real subdomain you control (A record, no MX) as `AUTH_IDENTIFIER_DOMAIN`; test `admin-create-restaurant` once on staging before launch |
| `delete from auth.sessions` privileges | Session revocation and the RLS session check use `auth.sessions` from `SECURITY DEFINER` functions owned by `postgres` | Verified on PostgreSQL 17 locally; confirm on the hosted project (password reset → old device loses access) |
| PostgREST/Supabase version differences | Local tests used PostgreSQL 17.12 and the shim; hosted Supabase may differ slightly | Run `npm run test:db` with `TEST_DATABASE_URL` against a throw-away staging database |
| Free-tier limits | DB 500 MB (measured ≈ 14 KB per order cycle), realtime messages, **project pausing after 1 week of inactivity**, **no backups** | Nightly encrypted backup workflow, weekly manual copy, Pro for commercial use (FREE_HOSTING_LIMITATIONS.md) |
| Bundle headroom | Staff initial JS 187 / 200 KB | Keep new screens lazy; budget check fails CI when exceeded |

## 6. Prompt 3 changes (summary)

Fixes: login overflow on 360-px phones; request timeouts (`src/lib/net.ts`, `TIMEOUT` error); service worker registered
on `/login`; public menu fetched with GET so the SW can cache it; 48-px tap targets; fresh VAT/service charge in bill
previews; trimmed precache; one-time admin bootstrap function (migration 0020); `SUPABASE_SECRET_KEYS` support;
manual-only production migrations; backup workflow + tested restore procedure; CI e2e job and browser suites in CI;
`.env.example`, `.env.bootstrap.example`, `.node-version`, `.gitleaks.toml`, `supabase/verify_deployment.sql`,
`npm run test:all`. Decisions D-61…D-64. Full list with severities: FINAL_AUDIT_REPORT.md §4.

## 7. December 2026 redesign (summary)

New light design and motion; "Add food" no longer hidden under the bottom menu; food library (78 dishes); five redrawn
menu themes; "More" replaced by Settings; language choice in the header; sound, voice, Lite mode, dark theme, numerals
and the owner's direct-sale screen removed. No database change. Decisions D-65…D-71.
Checked 2026-12-20: lint, typecheck, unit 32, database 127, smoke 16, layout 32 (4 screen sizes, including "no button is
hidden under the bottom menu"), offline/PWA 9. The browser suites use simulated data; `full-flow.spec.ts` (real backend)
was adjusted but not run.
