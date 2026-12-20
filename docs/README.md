# Restaurant OS — Foundation Documentation

> Working title: **Restaurant OS**. A small, reliable, beautiful restaurant operating system for Bangladesh, delivered as an installable PWA.
> Phase: **v1 implemented (Prompt 2), audited and deployment-ready (Prompt 3)**. These documents remain the contract; implementation decisions D-45…D-64 are in the decision log.
> What is built and how it was verified: **[IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md)** · How to run it: [../README.md](../README.md).

## Reading order

| # | Document | What it answers |
|---|----------|-----------------|
| 1 | [PRODUCT_REQUIREMENTS.md](PRODUCT_REQUIREMENTS.md) | What we build, for whom, scope, numbered requirements, **decision log**, open questions |
| 2 | [SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md) | Stack evaluation, runtime architecture, environments, free-tier limits, **complete folder structure** |
| 3 | [ROLE_PERMISSION_MATRIX.md](ROLE_PERMISSION_MATRIX.md) | Who can do what, role hierarchy |
| 4 | [USER_WORKFLOWS.md](USER_WORKFLOWS.md) | Step-by-step flows per role, order / session / bill / due lifecycles |
| 5 | [DATABASE_DESIGN.md](DATABASE_DESIGN.md) | Every table, column, constraint, index, trigger and transaction procedure |
| 6 | [DATABASE_ERD.md](DATABASE_ERD.md) | Entity-relationship diagrams |
| 7 | [UI_UX_DESIGN_SYSTEM.md](UI_UX_DESIGN_SYSTEM.md) | Visual language, tokens, components, bilingual labels, motion, menu templates |
| 8 | [SCREEN_MAP.md](SCREEN_MAP.md) | Every screen, route, primary action, realtime need |
| 9 | [SECURITY_MODEL.md](SECURITY_MODEL.md) | Authentication, RLS, trusted functions, threat model |
| 10 | [API_AND_REALTIME_DESIGN.md](API_AND_REALTIME_DESIGN.md) | RPC catalog, Edge Functions, error codes, realtime channels, notifications |
| 11 | [IMPLEMENTATION_ROADMAP.md](IMPLEMENTATION_ROADMAP.md) | Phases, acceptance criteria, risks, deferred features |
| 12 | [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md) | What is built, verification evidence per checklist item, gaps, risks |

## Deployment and operations (Prompt 3)

| Document | For | What it answers |
|----------|-----|-----------------|
| **[HOSTING_GUIDE_BN_EN.txt](HOSTING_GUIDE_BN_EN.txt)** | the operator | Short guide: first admin, installing the APK, updating the live app |
| **[HOSTING_GUIDE_FULL_BN_EN.txt](HOSTING_GUIDE_FULL_BN_EN.txt)** | the operator (beginner) | Host the app from zero on GitHub + Supabase + Cloudflare Pages, 17 chapters, Bangla + English |
| [LOCAL_SETUP_GUIDE_BN_EN.txt](LOCAL_SETUP_GUIDE_BN_EN.txt) | developers | Run and test the app on your own computer |
| [DAILY_USER_GUIDE_BN_EN.txt](DAILY_USER_GUIDE_BN_EN.txt) | owners, waiters, chefs | Everyday use |
| [ADMIN_GUIDE_BN_EN.txt](ADMIN_GUIDE_BN_EN.txt) | platform admin | Restaurants, owners, fees, weekly duties, adding admins, incidents |
| [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md) | operator | Backup format, schedule, tested restore procedure |
| [PRODUCTION_CHECKLIST.md](PRODUCTION_CHECKLIST.md) | operator | Everything to tick before real transactions |
| [FREE_HOSTING_LIMITATIONS.md](FREE_HOSTING_LIMITATIONS.md) | decision makers | Verified free-plan limits (with sources), operational risks, upgrade path |
| [FINAL_AUDIT_REPORT.md](FINAL_AUDIT_REPORT.md) | everyone | Feature status, problems found and fixed, remaining limitations, readiness |
| [SECURITY_AUDIT.md](SECURITY_AUDIT.md) | reviewers | Access boundaries attacked via direct DB requests, findings, residual risks |

## The most important decisions (summary)

Full rationale is in the decision log in [PRODUCT_REQUIREMENTS.md](PRODUCT_REQUIREMENTS.md#9-decision-log).

1. **Phone + password login without SMS.** Supabase Auth is used with a *synthetic, non-deliverable email identifier* derived from the normalized phone number (`8801XXXXXXXXX@<auth-domain>`). No SMS provider and no SMS cost. Real phone numbers live in `user_profiles.phone`. (D-01)
2. **Business logic lives in Postgres functions (RPC).** All financial writes go through `SECURITY DEFINER` functions that run in one transaction, lock rows in a fixed order and take an idempotency key. Browsers never write financial tables directly. Edge Functions are used **only** where the Supabase Auth admin API (secret key) is required. (D-27, D-40)
3. **Tenant isolation everywhere.** Every tenant row has `restaurant_id`. RLS checks the caller's *active membership in an active restaurant* on every query. Composite foreign keys stop rows from referencing another restaurant. (D-41)
4. **A table becomes occupied when its first order is confirmed.** There is no separate "seat guests" step. (D-03)
5. **Confirmed orders can only shrink.** Adding items always creates a new order (a new kitchen ticket). Reductions are recorded as adjustments with a reason. (D-04, D-09)
6. **Served-item corrections need the owner's approval PIN by default.** The owner can relax this to "reason only". Either way every correction is recorded and reported. (D-08)
7. **Nothing financial is ever hard-deleted.** Mistakes are voided with a reason and audited. (D-10, D-42)
8. **Glass effects are used on navigation chrome and overlays only.** There is an automatic Lite mode for low-end Android phones. (D-20)
9. **A "business day" starts at 04:00 Asia/Dhaka by default**, so late-night sales count toward the correct day. (D-13)
10. **Public menu QR codes encode an immutable random code** (`/m/k7p2qx`). Renaming a restaurant never breaks printed QR codes. Buy the production domain before printing the first QR. (D-18)

## Conventions used in these documents

- **Bangla / English labels** are written `বাংলা / English`.
- **Requirement IDs** look like `FR-WTR-05`; **decision IDs** look like `D-08`.
- **SQL identifiers** are `snake_case`. Enum values are lowercase (`picked_up`).
- **Money** is BDT (৳) stored as `numeric(12,2)`.
- **Timestamps** are `timestamptz` (UTC in storage). They are displayed in the restaurant's time zone (default `Asia/Dhaka`).
