# Implementation Roadmap

> The order in which Restaurant OS gets built, what "done" means for each phase, and what is deliberately deferred.
> Estimates assume **one full-time developer working with AI assistance**. Treat them as planning ranges, not commitments.

---

## 1. Strategy

1. **Foundation first, money last but deepest.** Schema, RLS and test harness come before any screen. Billing and payments get the most tests.
2. **Vertical slices.** Each phase ships a usable slice end-to-end (DB → RPC → UI → tests), demoable on a real phone.
3. **Test the dangerous parts automatically.** RLS, idempotency, concurrency and money arithmetic are covered by pgTAP in CI from the first migration.
4. **Real device from week one.** A 2–3 GB RAM Android phone is the reference device for every UI review.
5. **Pilot before polish creep.** Ship to 1–2 friendly restaurants after phase 8 and let real usage drive v1.1.

## 1a. Status after Prompt 2 (2026-11-30)

| Phase | Status |
|---|---|
| P1 Scaffold & data platform | Done — migrations 0001–0019, RLS/trigger/RPC suites (Vitest on real PostgreSQL, D-47), CI workflow, budgets |
| P2 Auth, workspaces, platform admin | Done (admin MFA/aal2 not yet enforced) |
| P3 Owner setup | Done |
| P4 Public menu, templates, QR | Done |
| P5 Ordering, kitchen, ready/pickup | Done (realtime delivery not yet run live) |
| P6 Billing, payments, close table | Done |
| P7 Owner money | Done |
| P8 Hardening | Partial — backups workflow, secret scan, budgets, a11y fixes done; Web Push dispatch, coach marks, device perf/TalkBack audit open |
| P9 Pilot | Not started |

Details and evidence: [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md).

## 2. Phase overview

```mermaid
flowchart LR
  P0["P0 Foundation docs<br/>done"] --> P1["P1 Scaffold and<br/>data platform<br/>1.5 wk"]
  P1 --> P2["P2 Auth, workspaces,<br/>platform admin<br/>1 wk"]
  P2 --> P3["P3 Owner setup:<br/>staff, tables, menu<br/>1.5 wk"]
  P3 --> P4["P4 Public menu,<br/>5 templates, QR<br/>1.5 wk"]
  P3 --> P5["P5 Ordering, kitchen,<br/>ready and pickup<br/>2 wk"]
  P5 --> P6["P6 Billing, payments,<br/>close table<br/>2 wk"]
  P6 --> P7["P7 Owner money:<br/>dashboard, reports,<br/>dues, direct sale<br/>1.5 wk"]
  P4 --> P8["P8 Hardening:<br/>push, audio, a11y,<br/>perf, backups<br/>1.5 wk"]
  P7 --> P8
  P8 --> P9["P9 Pilot<br/>2 to 4 wk"]
```

Indicative total: **~13–15 weeks** to pilot. P4 can run in parallel with P5 if a second contributor is available.

## 3. Phases in detail

### P0 — Foundation documentation ✅

**Deliverables:** `docs/` (this set).
**Exit:** operator reviews the [decision log](PRODUCT_REQUIREMENTS.md#9-decision-log) and [open questions](PRODUCT_REQUIREMENTS.md#10-open-questions-defaults-applied-until-answered). Any changed decision is updated in the docs before P1 starts.

### P1 — Scaffold and data platform (≈ 1.5 weeks)

**Build**

- Repo per [folder structure](SYSTEM_ARCHITECTURE.md#11-complete-folder-structure): Vite multi-page (`index.html`, `menu.html`), React, TS strict, Tailwind v4 tokens, ESLint (incl. no `dangerouslySetInnerHTML`), Vitest, Playwright (Pixel-5-like viewport), vite-plugin-pwa shell, bundle-size budgets.
- Design system primitives: `Button`/`ActionButton`, `Label` (bilingual), `GlassBar`, `FrostCard`, `Sheet`, `ConfirmDialog`, `Toast`, `Chip(Group)`, `QuantityStepper`, `NumericKeypad`, `PinPad`, `StatusBadge`, `MoneyText`, `Skeleton`, `EmptyState`, `OfflineBanner`. Light/dark/Lite themes. Reduced motion.
- i18n framework + message catalogs skeleton + completeness test (every key has `bn` and `en`).
- `lib/`: supabase client, rpc wrapper, error mapping, idempotency, phone, money, time/business date, device (Lite detection, wake lock, vibrate), audio (earcons).
- Supabase local (`supabase init/start`). Migrations `0001`–`0010`: extensions, enums, all tables, constraints, indexes, RLS helpers, all policies & grants, triggers (no-delete, immutability, updated_at, status events, notifications, subtotal, guards, audit).
- `seed.sql` demo data. `scripts/bootstrap-platform-admin.ts`. Type generation.
- CI (`ci.yml`): lint, typecheck, unit, build budgets, `supabase start` + `supabase test db`.

**Acceptance criteria**

- [ ] `pnpm build` produces `index` ≤ 200 KB gz initial and `menu` ≤ 70 KB gz (empty shell).
- [ ] pgTAP: RLS enabled on every `public` table. Cross-tenant select/insert/update denied on every table. `anon` denied on every table. `delete` on history tables raises.
- [ ] Supabase security advisor: no RLS-disabled tables, no mutable `search_path` functions, no unindexed FKs.
- [ ] Component gallery page (dev-only) renders all primitives in light/dark/Lite at 360 px.
- [ ] App installs as a PWA on Android Chrome (Lighthouse installability passes).

### P2 — Authentication, workspaces and platform admin (≈ 1 week)

**Build**

- Login (phone normalization, identifier derivation, errors, backoff), `get_my_context`, routing guards, workspace picker, blocked/no-access screens, change password (+ `clear_must_change_password`), logout, forgot-password sheet.
- Edge Functions `_shared` (cors, caller, adminClient, schemas, errors, audit) + `admin-create-restaurant` (with link-existing and compensation) + `admin-reset-owner-password` (+ session revocation).
- Admin RPCs (`admin_platform_summary`, `admin_list_restaurants`, `admin_restaurant_status`, `admin_set_restaurant_status`, `admin_generate_subscription_records`, `admin_record_subscription_payment`). Monthly cron.
- Admin screens S-ADM-01…12. TOTP MFA for platform admin (aal2 check).

**Acceptance criteria**

- [ ] One login screen routes the admin, owner, waiter and chef test users to the correct landing pages. Nobody chooses a role.
- [ ] Multi-membership test user sees the workspace picker. The last workspace is remembered.
- [ ] Creating a restaurant yields a working owner login and an immutable menu code. Failure injection after Auth user creation leaves no orphan Auth user.
- [ ] Suspending a restaurant blocks its logged-in users on their next request (verified by E2E), and restoring re-enables them.
- [ ] Owner password reset invalidates the old password and existing sessions, and forces a change.
- [ ] Fee records auto-generate (cron) and via the button idempotently.

### P3 — Owner setup: staff, tables, menu, settings (≈ 1.5 weeks)

**Build**

- Edge `staff-create`, `staff-update-identity`, `staff-reset-password` (D-33 rule), `set_membership_status` RPC. Staff screens S-OWN-22…24 with share-credentials sheet.
- Tables manage (S-OWN-14) with active-label uniqueness and the deactivate guard.
- Menu: categories/items CRUD, reorder (drag + ▲▼), availability toggle, archive/restore, image pipeline (crop 4:3 → 320/960 WebP → upload → row update → old file cleanup).
- Settings, presets editor, branding upload, approval PIN (`set_approval_pin`) and policy.
- First-run setup checklist on the dashboard.

**Acceptance criteria**

- [ ] Owner can fully set up a demo restaurant on the reference phone in < 30 minutes.
- [ ] New waiter/chef can log in immediately with the shown password. A deactivated employee is blocked instantly.
- [ ] Owner of restaurant A cannot reset the password of a user who is also a member of restaurant B (`CANNOT_MANAGE_SHARED_ACCOUNT`).
- [ ] Price change does not alter any existing order/bill snapshot (pgTAP).
- [ ] Uploaded images are WebP, ≤ 120 KB (960) / ≤ 30 KB (320), EXIF stripped.

### P4 — Public menu, five templates, QR (≈ 1.5 weeks)

**Build**

- `get_public_menu` RPC (anon), `menu.html` entry without supabase-js, shared public components, five templates as lazy chunks, preview ribbon, language toggle, unavailable page, localStorage SWR cache.
- Owner template gallery + iframe preview (S-OWN-19/20). QR screen with PNG download, A6 print card (print CSS), share/copy.

**Acceptance criteria**

- [ ] All five templates render the same data correctly in Bangla, English and both, with/without images and with unavailable items shown/hidden.
- [ ] Public menu: JS ≤ 70 KB gz, one data request, LCP < 2.5 s and CLS < 0.05 on throttled 4G (Lighthouse mobile).
- [ ] Unknown, suspended and archived codes all show the same friendly unavailable page.
- [ ] Switching templates changes no menu rows (pgTAP/assertion). The QR URL never changes.

### P5 — Ordering, kitchen, ready and pickup (≈ 2 weeks)

**Build**

- `get_table_overview`, `get_session_detail`, `place_order`, `start_order_preparation`, `mark_order_ready`, `revert_order_status`, `mark_order_picked_up`, `adjust_order_items`, `verify_approval_pin`, `get_member_directory`.
- Realtime layer (`lib/realtime.ts`) with throttled invalidation, reconnect handling and 20 s safety polling.
- Waiter screens S-WTR-01…06, 12, 13 (tables grid, ready banner, menu picker + customization sheet + persisted cart, review, success, session, adjust, ready, active orders).
- Kitchen board S-KIT-01/02: phone tabs + tablet columns, tickets, optimistic transitions, undo snackbar, sounds, optional voice, wake lock, changed/cancelled visuals, late indicator.

**Acceptance criteria**

- [ ] Waiter goes from table tap to confirmed 3-item order in ≤ 30 s on the reference phone (timed test with a non-technical tester).
- [ ] New order appears on the kitchen board within 2 s p95 (measured over 50 orders on 4G).
- [ ] Concurrent first orders on one table produce exactly one session (parallel pgTAP test + E2E with two browsers).
- [ ] Double-tap / retry of Confirm creates one order (idempotency E2E with network throttling).
- [ ] Ready alert reaches all waiters. Pickup by one removes it for others with the picker's name.
- [ ] Reduction on a `preparing` order shows "Changed" on the ticket. A served correction without a PIN is rejected. With the PIN it is accepted and the owner is notified.

### P6 — Billing, payments, close table (≈ 2 weeks)

**Build**

- `create_bill` (with adjustments and approval), `void_bill`, `settle_bill`, `close_table_session`, `get_bill_detail` (waiter window).
- Screens S-WTR-07…11: select orders, adjust sheet with stage badge and PinPad, bill preview, payment (full/partial/due, split, cash change, TrxID, due reason chips, customer info), receipt with stamp, print CSS (58/80 mm), table-empty dialog with guard blockers and shortcuts.
- Owner settle-at-counter S-OWN-06/07 (shared payment component).

**Acceptance criteria**

- [ ] The water-bottle scenario (ordered 2, consumed 1) works end-to-end. The original quantity is preserved, the adjustment is recorded with reason, employee and time, and the bill shows `2 → 1`.
- [ ] Bill totals always equal Σ billed lines (+ VAT/SC/rounding when enabled) (property-based unit tests on preview math + pgTAP on server math).
- [ ] Settlement with split methods, partial + due and pure due all produce correct `paid/due/status` and `remaining_due_after` snapshots.
- [ ] Network-retry of Confirm Payment never duplicates payments. Concurrent settlement attempts → exactly one succeeds.
- [ ] A session cannot close with unbilled orders, open bills or kitchen-pending orders, and each blocker shows its shortcut. It can close with documented dues.
- [ ] Voiding a bill with payments is rejected. Voiding an unpaid bill returns orders to unbilled.

### P7 — Owner money: dashboard, reports, dues, direct sale, corrections (≈ 1.5 weeks)

**Build**

- Report RPCs (`report_daily_summary`, `report_collections_by_collector`, `report_orders_by_creator`, `report_bills`, `report_corrections`), `collect_due_payment`, `write_off_due`, `void_payment`, `record_direct_sale`.
- Screens S-OWN-01…11, 25: dashboard KPIs with realtime refresh, drill-down chain to full bill detail with timeline, method breakdown, date filters, dues list/detail, direct sale (menu or amount only), corrections report.

**Acceptance criteria**

- [ ] Dashboard numbers reconcile exactly with the sum of bill details for a seeded day (automated reconciliation test).
- [ ] Collections are attributed to the collector. Orders-by-creator is reported separately. Both drill down to the full bill.
- [ ] Late-night sales (01:30) count toward the previous business day with the default 04:00 start.
- [ ] Void payment and write-off update bill/due states correctly and appear in the corrections report with reason and actor.
- [ ] Direct sales appear in sales totals marked "Direct" and support partial/due.

### P8 — Hardening and delight (≈ 1.5 weeks)

**Build**

- Web Push (`push_subscriptions`, `push-dispatch`, SW push handler, permission UX).
- Audio assistance (speech synthesis with Bangla voice detection, per-screen "Listen" help), optional pre-recorded clips for ~20 key phrases if device coverage is poor.
- First-use coach marks per role.
- Performance pass on the reference device (Lite mode thresholds, list rendering, font loading), accessibility audit (axe + manual TalkBack), offline/error state polish, update prompt guard.
- `backup.yml` nightly encrypted dump + first restore drill. Uptime pinger. Optional Sentry with PII scrubbing. Secret scanning in CI.
- Security review against [SECURITY_MODEL §17](SECURITY_MODEL.md#17-security-test-plan-pgtap--playwright). Concurrency soak test (e.g. 10 simulated waiters for 30 min).

**Acceptance criteria**

- [ ] Waiter with a locked phone receives "order ready" via push within 5 s (Android Chrome installed PWA).
- [ ] Table grid and menu scroll at ≥ 50 fps on the reference device in Lite mode.
- [ ] axe: zero serious/critical issues on all main screens. TalkBack can complete order → bill → payment.
- [ ] A backup is restored into staging and passes the smoke E2E suite.
- [ ] The soak test ends with zero duplicate orders/payments and reconciled totals.

### P9 — Pilot (2–4 weeks)

**Activities:** onboard 1–2 friendly restaurants, on-site training (30 min per role, Bangla), printed QR table cards, daily check-ins in week one, weekly after. Collect issues in a simple tracker. Measure time-to-order, kitchen latency, correction counts and staff questions.

**Exit criteria**

- [ ] One full week of real service with no data-integrity incident.
- [ ] Owner confirms daily totals match their cash count (± explained differences).
- [ ] Staff complete core tasks without help after day 3.
- [ ] Decision taken on Supabase Pro upgrade and v1.1 priorities.

## 4. Definition of Done (every feature)

- [ ] Server rules implemented in RPC/RLS (not only UI). pgTAP tests for allowed and denied roles, cross-tenant and idempotent replay where applicable.
- [ ] UI states: loading, empty, error (catalog message + action), offline, success.
- [ ] Every string in the message catalog with `bn` and `en`. Verified in all three language modes.
- [ ] Works at 360 px width, 130 % font scale, light/dark/Lite, reduced motion.
- [ ] Touch targets meet 48/56/64 px rules. No colour-only status.
- [ ] Audit entries written for privileged or corrective actions.
- [ ] Docs updated if behaviour differs from these documents (decision log entry for any new decision).

## 5. Go-live checklist (production)

- [ ] Product domain purchased. `VITE_APP_ORIGIN` and `AUTH_IDENTIFIER_DOMAIN` final (identifier domain never changes again).
- [ ] Production Supabase project created in the measured best region. Auth: sign-ups disabled, email confirmations off, email recovery off, min password length set, rate limits tuned for shared restaurant IPs.
- [ ] Secret key only in Edge Function secrets. CI bundle grep confirms there is none in `dist/`.
- [ ] Security advisor clean. pgTAP suite green against a production-like DB.
- [ ] `_headers` CSP/HSTS deployed. Custom domain on Cloudflare with HTTPS.
- [ ] Platform admin bootstrapped with MFA. Support phone in system settings.
- [ ] Nightly backups running and one restore drill passed. Uptime pinger active.
- [ ] Terms of service and privacy notice page linked from the login screen.
- [ ] QR cards printed **with the production domain**.
- [ ] Decision on Supabase Pro taken (recommended as soon as a restaurant pays).

## 6. Risk register

| Risk | Phase | Likelihood | Impact | Mitigation | Owner signal |
|---|---|---|---|---|---|
| RLS policy gap leaks tenant data | P1+ | Medium | Severe | Helper-function pattern, cross-tenant pgTAP for every table/RPC, advisor in CI | Any failing isolation test blocks merge |
| Glass UI too heavy for cheap phones | P1, P8 | High | Medium | Glass on chrome only, Lite mode, real-device reviews | fps < 50 on reference device |
| Staff struggle with the app | P5–P9 | Medium | High | Bilingual icon labels, coach marks, audio, pilot training, iterate on observed friction | Time-to-order > 45 s after day 3 |
| Realtime unreliable on mobile networks | P5 | Medium | Medium | Refetch on reconnect/focus, safety polling, push | Missed-ready complaints in pilot |
| Served-correction PIN slows service | P6, P9 | Medium | Medium | Owner can switch to `reason_only`. v1.1 remote approval | Owners disabling the PIN |
| Free-tier limits (DB, realtime messages, pause) | P9 | High at > 3 restaurants | High | Pinger, lean audit, upgrade triggers | DB > 300 MB or > 1.5 M realtime msgs/month |
| Scope creep (discounts, printers, inventory) | All | High | Medium | Deferred backlog with explicit v1.1 review | New requests go to the backlog first |
| Single developer bus factor | All | Medium | High | Docs-first, migrations in Git, tests as specification | — |

## 7. Deferred features backlog

| Feature | Why deferred | Likely version |
|---|---|---|
| Remote owner approval request (approve served corrections from owner's phone) | PIN covers v1. Adds a request workflow | v1.1 |
| Waiter "My today" (own collections/orders) | Nice-to-have. RLS already supports it | v1.1 |
| Chef marks item finished (availability) | Owner-only in the brief | v1.1 |
| Thermal printer support (ESC/POS via Web Bluetooth/USB or an Android print-bridge app) | Hardware variety. Browser print first | v1.1–v1.2 |
| Discounts (bill-level, with reason and approval) | Not in brief. Needs the same approval model | v1.1 |
| Kitchen-bypass items (bottled drinks skip the kitchen) | Simplicity in v1 (D-22) | v1.1 |
| Priced modifiers/add-ons | Workaround: add-on menu items (D-06) | v1.2 |
| Item-level split bills | Order-level split covers most cases (D-07) | v1.2 |
| Offline order queue | Conflict handling for money (D-19) | v1.2+ |
| SMS OTP self-service password reset | Needs SMS gateway + cost (D-01/D-02) | v1.2 |
| Manager role (owner-delegated permissions) | Roles fixed by brief | v1.2 |
| CSV/PDF export of reports | Operator can export via SQL meanwhile | v1.1 |
| Customer self-ordering from QR / table-specific QR | Explicitly out of v1 | v2 |
| Online payment (bKash/Nagad merchant APIs) | Explicitly out of v1 | v2 |
| Inventory, purchasing, recipes | Not a v1 goal | v2+ |
| Multi-branch group analytics | One restaurant = one tenant in v1 | v2 |
| Online subscription billing for restaurants | Manual ledger suffices early | v2 |
| Daily summary rollup tables, read replica | Only needed at scale | When reports slow down |

## 8. Suggested next prompt

**Prompt 2 — P1 Scaffold and data platform:** create the repository skeleton exactly as in the folder structure, the design-system primitives and tokens, the i18n framework, and migrations `0001`–`0010` with pgTAP tests for RLS and tenant isolation, plus CI. No feature screens yet beyond a dev-only component gallery and the login screen shell.
