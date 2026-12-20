# Final Audit Report (Prompt 3)

> Date: 2026-11-30 · Roles: QA, security audit, DevOps, documentation.
> Rule used throughout: a feature is **Verified** only when a named test ran and passed. "Not verified" items are
> listed openly. No step against a hosted Supabase / Cloudflare deployment was executed by this audit — those need
> the owner's accounts and are in the manual steps (§8).

## 1. Test runs (executed 2026-11-30)

| Check | Command | Result |
|---|---|---|
| Everything below in one go | `npm run test:all` | all steps PASS (summary printed at the end) |
| Lint | `npm run lint` | clean |
| Typecheck | `npm run typecheck` | clean |
| Unit | `npm test` | **29 / 29** (3 files: money, phone, business date, bill math, i18n, request timeout) |
| Database + Edge Functions | `npm run test:db` | **126 / 126** (12 files) on real PostgreSQL 17.12 + all 20 migrations |
| Build + budgets | `npm run build` | staff initial JS **188.0 KB gz** (budget 200), public menu **13.0 KB gz** (budget 70), precache 1,507 KiB |
| Browser (API mocked) | `npm run test:e2e` | **47 / 47**: smoke 14, layout audit 4 viewports × 6 = 24, resilience/PWA 9 |
| Browser compatibility | `npm run test:all -- --compat` | smoke suite on **Edge 14/14, Firefox 14/14, WebKit (iPhone 13 profile) 14/14** |
| Dependency audit | `npm audit --omit=dev` | 0 vulnerabilities (runtime); 4 moderate in build tooling (SECURITY_AUDIT §4) |
| Full flow against a live backend | `E2E_FULL=1 … --project=full-phone` | **not run** (needs Docker/`supabase start` or a hosted staging project) |

New suites written in this phase: `70_test_restaurant_bd` (15), `80_security_audit` (31), `85_bootstrap_deploy` (3),
`90_backup_restore` (1), `95_verify_deployment` (1), `tests/unit/net.test.ts` (4), `tests/e2e/responsive.spec.ts`
(6 × 4 viewports), `tests/e2e/resilience.spec.ts` (9), compat projects.

## 2. Feature status

| Area | Status | Evidence |
|---|---|---|
| Auth: phone + password, role routing, workspace picker, blocked, forced password change | Verified (server + mocked UI) | 10_tenancy_auth, 60, smoke "routes …"; resilience "session expired" |
| Admin: create restaurant + owner (atomic), edit, suspend/restore, owners, fees | Verified (server) · UI mocked | 60, 70 "Admin workflows", 50 |
| Owner: staff, menu, prices, templates, tables, PIN, sales/payments/dues/adjustments review, direct sales | Verified (server) · UI mocked | 20, 60, 70 "Owner workflows", 70 financial, 50 |
| Waiter: table → order → customizations → confirm → second order → view others' orders → bill → edit qty / remove → full / partial / due → close | Verified (server) · UI flow mocked | 30, 40, 70; resilience (order confirm) |
| Multi-waiter on one table | Verified (server) | 70 "two waiters ordering at the same moment…" |
| Chef: receive, start, ready, all waiters notified, different waiter picks up, attribution | Verified (server: notification rows) | 30, 70 |
| Realtime delivery over websocket | **Not verified live** | degraded indicator + refetch-on-reconnect verified (resilience); data correctness does not depend on realtime |
| Financial cases 1–12, historical prices, duplicate prevention | Verified (independent re-derivation from raw rows) | 70 (see §3) |
| Reports (daily, monthly, by collector, by creator) | Verified | 50, 70 "Reports reconcile…" |
| Tenant isolation / security boundaries | Verified (direct DB requests) | 80, 10, 00 — SECURITY_AUDIT.md |
| Public QR menu, 5 templates, unavailable page | Verified (server + mocked UI) | 20, smoke, layout audit |
| QR image generation | Built; PNG generation not automated | QR page renders in layout audit; manual check in PRODUCTION_CHECKLIST |
| PWA: manifest, icons, service worker, offline shell, offline menu | Verified (Chromium, mocked API) | resilience "manifest…", "service worker activates…offline" |
| PWA install prompt on a real phone | **Not verified** (cannot be automated) | manual step |
| Storage uploads end to end | **Not verified** (policies verified at SQL level) | manual step |
| Backup/restore | Restore logic verified; pg_dump/psql binaries not run | 90 + BACKUP_AND_RECOVERY.md |
| Deployment verification SQL | Verified | 95 |
| Web Push, coach marks, admin MFA | **Not implemented** | §6 |

## 3. Functional test matrix ("Test Restaurant BD", Prompt 3 §2)

Accounts: platform admin, owner, Waiter 1, Waiter 2, chef — created by the test with throw-away credentials (no real
credentials in the repository). Amounts in BDT; every expectation is re-derived from raw table rows, not from the
report functions under test.

| Prompt 3 item | Test (`70_test_restaurant_bd`) |
|---|---|
| Admin: create, assign owner, edit, deactivate, restore, reject unauthorized | "created the restaurant and assigned the owner; edits legal info; owners cannot", "deactivates and restores…; unauthorized callers are rejected" |
| Owner: add/edit/deactivate employees, reset passwords | "edits, deactivates/reactivates employees and resets a password" (+ 60 for creation) |
| Owner: categories, items, prices, templates, tables | fixtures + "changes templates and tables", "historical prices never change previous bills" |
| Owner: review sales, payments, dues, adjustments; direct sales | "owner review screens see the scenario data", "8 · direct owner sale…" |
| Waiter workflow incl. customizations, second order, other waiter's order | "two waiters…" (customizations, two tickets, cross-waiter pickup, combined bill keeps creators, ৳1,060 paid with ৳440 change, new order after settlement → second bill, close) |
| Multi-waiter verification (independent orders, two tickets, one session, original waiter, no merged history) | same test |
| Chef: start, ready, all waiters notified, other waiter picks up, attribution | same test + 30_ordering_kitchen |
| 1 fully paid · 9 new order after settlement | "two waiters…" |
| 2 partial · 4 multiple payments by different waiters · 6 reduced quantity · 7 removed item | "2 · partial payment, 4 · …, 6/7 · …" (৳680 bill: ৳400 bKash by W1 + ৳280 cash by W2) |
| 3 completely unpaid · 12 dues after closure | "3 · completely unpaid bill and 12 · due records survive table closure; owner collects later" (৳440 due, collected 240 + 200) |
| 5 payment correction | "5 · payment correction: owner voids a wrong-method payment…" |
| 8 direct owner sale | "8 · direct owner sale…" (৳3,000: 2,000 paid, 1,000 due) |
| 10 daily report · 11 monthly report | "10 · daily report equals sums recomputed from raw rows", "11 · monthly report…" |
| Historical prices | "historical prices never change previous bills" (৳380 → ৳420) |
| Duplicate requests | "duplicate requests … never duplicate orders, bills, payments or sales" (parallel retries) |
| Global invariants | "bill totals, payments, dues, order subtotals and numbering are all consistent" (every row in the DB) |

## 4. Problems found

No **critical** defect (data loss, cross-tenant access, money miscalculation) was reproduced.

### Major

| # | Problem | Fix | Verified by |
|---|---|---|---|
| M-1 | Login page scrolled sideways on 360-px phones (phone input overflowed by 21 px) | `min-w-0` on the flex input | layout audit, `layout-android-small` |
| M-2 | No request timeout: on a stalled mobile connection order/payment buttons could spin forever | `fetchWithTimeout` (30 s API, 120 s uploads) for supabase-js and Edge calls; new `TIMEOUT` error with "try again — it will not be saved twice" | unit `net.test.ts`; idempotent retry in resilience |
| M-3 | Service worker registered only after login, so the first visit (where staff install the app) had no offline shell | registered on page load in the staff app (not in the customer menu) | resilience "service worker activates… offline" |
| M-4 | First-admin bootstrap: no one-time lock; failure could leave a half-created admin | `bootstrap_platform_admin` (migration 0020), dashboard + script paths | 85 |
| M-5 | Edge Functions ignored Supabase's new `SUPABASE_SECRET_KEYS` | `serverKey()` | 85 |
| M-6 | `deploy-db.yml` migrated production on every push | manual dispatch with typed confirmation | review |
| M-7 | Backup restore runbook needed superuser (`--disable-triggers`); backup workflow produced a format the runbook could not restore on Supabase | new backup format + replica-mode restore; artifact fallback when no S3 | 90 |
| M-8 | CI `e2e` job could never run the full flow (no preview server, `E2E_FULL` unset, CORS origin missing) and the mocked browser suites never ran in CI | fixed job; mocked suites added to `checks` | review (CI itself not run here) |

### Minor

| # | Problem | Fix |
|---|---|---|
| m-1 | Tap targets under FR-UX-03's 48 px: chips (40), ghost/icon buttons (44–45), login language toggle (46), QR colour swatches (44), public menu language/category/contact links (32–40) | sizes raised to 48 px; design system doc updated |
| m-2 | Public-menu service-worker cache matched POST (Cache API cannot store POST) — fallback never worked | menu fetched with GET (STABLE function), route fixed, 15 s timeout |
| m-3 | Bill/direct-sale previews used login-time VAT/service charge | fresh settings query (server remains authoritative) |
| m-4 | Precache downloaded unused font subsets / menu-template fonts (1,986 KiB) | trimmed to 1,507 KiB |
| m-5 | QR image without reserved size (layout shift) | width/height + aspect ratio |
| m-6 | Playwright global `channel` broke non-Chromium projects | per-project channels; Edge/Firefox/WebKit projects |
| m-7 | `.env.example` used legacy key wording, `.local` identifier domain as default | rewritten with placeholders and warnings |

## 5. Mobile, performance and resilience results (Prompt 3 §5)

| Check | Result |
|---|---|
| Viewports | 360×640 (small Android), Pixel 7 (typical), 1280×800 tablet, 1440×900 desktop: 6 screens groups each (public menu ×5 templates, login, waiter tables/menu/review/ready/orders/more, kitchen, owner home/menu/staff/direct sale/QR/settings/more, admin home/create) |
| Horizontal overflow | none after M-1 |
| Button sizes | all interactive targets ≥ 48 px (labels count for switches; inline text links exempt) after m-1 |
| Bangla font | bundled Noto Sans Bengali loaded on every staff screen and the serif menu templates; modern_cards/minimal menus intentionally use the device's Bengali system font (D-48) |
| Images | item images lazy except the first (LCP); sizes reserved |
| Menu loading speed (cold, Chrome DevTools presets, static assets throttled) | **Fast 3G: first menu item after ≈ 2.1 s; Slow 3G: ≈ 7.1 s; 19 KB transferred** (API responses were mocked locally, so real Supabase latency is extra) |
| Navigation | lazy routes; staff initial JS 188 KB gz |
| Kitchen/waiter under load | kitchen board renders 3 tickets with long Bangla names without overflow on all viewports; double/triple tap → one request; button disabled while waiting |
| Slow internet / failures | offline banner, last data kept, honest error, no navigation to success; server 500 → error, retry reuses the idempotency key; expired session → "log in again"; realtime blocked → degraded indicator; back online → immediate refetch |
| PWA | manifest complete (192, 512, maskable 512), SW active and controlling, app shell and a visited menu open offline |
| Browsers | Chrome, Edge, Firefox, WebKit smoke suites pass. **Physical Android devices and iOS Safari not tested** |

## 6. Remaining limitations

1. **No hosted deployment was performed or tested** by this audit (needs your accounts). Risks to check first on staging:
   identifier-domain acceptance by hosted Auth, session revocation via `auth.sessions` on hosted, Storage HTTP API,
   live Realtime.
2. Full browser flow against a real backend (`tests/e2e/full-flow.spec.ts`) not executed locally (no Docker; the
   Docker-free local stack was not permitted in this environment). The fixed CI `e2e` job should run it on GitHub.
3. Realtime websocket delivery untested (correctness does not depend on it).
4. Storage uploads not exercised end to end.
5. Web Push (background notifications) not implemented — waiters keep the app open.
6. First-use coach marks and per-screen "Listen" help not implemented.
7. Platform-admin MFA (aal2) not enforced.
8. Physical-device performance (2 GB Android) and a TalkBack/axe audit not done.
9. Admin activity feed shows audit action codes rather than translated text.
10. `pg_dump`/`psql` backup commands not executed here (logic tested; first drill must confirm).
11. Free plan: project pausing and no backups (FREE_HOSTING_LIMITATIONS.md) — not suitable for commercial production.

## 7. Deployment readiness

- **Code and configuration: ready to deploy to a staging project and run a pilot**, following
  `docs/HOSTING_GUIDE_FULL_BN_EN.txt`. Placeholders only; no secrets in the repository; secret key never in frontend config.
- **Before real transactions**: complete `docs/PRODUCTION_CHECKLIST.md` on the hosted system (functional smoke test,
  backup + restore drill) and use **Supabase Pro** for commercial operation.

## 8. Final acceptance checklist (Prompt 3 §10)

| Item | Status in this audit | How to close it |
|---|---|---|
| Production frontend loads | Not verified (no deployment) · production build verified locally (`npm run preview`, 47 browser tests) | Hosting guide ch. 8 |
| Admin / owner / waiter / chef login | Verified locally (server auth + routing; mocked UI) | Checklist D on hosted |
| Restaurant isolation | Verified (80, 10, direct DB requests) | Checklist D (second restaurant) |
| Menu public through QR | Verified (anon can call only `get_public_menu`; UI mocked) | ch. 10 incognito test |
| QR image generation | Built; not automated | ch. 10 |
| Orders reach the kitchen | Verified (server) | Checklist D |
| Realtime notifications | Server-side notification rows verified; websocket **not verified** | Checklist D |
| Payment records correct | Verified (70, 40) | — |
| Financial reports correct | Verified (70, 50: independent re-derivation) | — |
| Table sessions close correctly | Verified (40, 70) | — |
| PWA installation where supported | Installability criteria verified (manifest + SW); real install **not verified** | ch. 11 on a phone |
| No secret keys exposed | Verified (bundle scan, repo scan, no secret VITE vars, gitleaks config) | keep CI green |
| Instructions match the project | Commands taken from `package.json`/workflows; `verify_deployment.sql` is executed by a test | your first deployment |
