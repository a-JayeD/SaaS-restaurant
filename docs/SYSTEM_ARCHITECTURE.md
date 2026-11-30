# System Architecture

> How Restaurant OS is built, deployed and operated, and why. The complete folder structure is in [§11](#11-complete-folder-structure).

---

## 1. Architecture at a glance

```mermaid
flowchart LR
  subgraph Clients["Clients: mobile browsers and installed PWA"]
    CUST["Customer<br/>phone browser, no login"]
    STAFF["Staff PWA<br/>Owner · Waiter · Chef"]
    ADMIN["Platform Admin<br/>same PWA, /admin"]
  end

  subgraph CF["Cloudflare Pages: static hosting + global CDN"]
    SPA["Staff / Admin SPA<br/>index.html + lazy route chunks"]
    MENU["Public menu entry<br/>menu.html, tiny bundle"]
    SW["Service worker<br/>app shell, fonts, sounds"]
    HDR["_headers / _redirects<br/>CSP, SPA fallback"]
  end

  subgraph SB["Supabase project, region ap-southeast-1 Singapore"]
    AUTH["Auth<br/>JWT sessions"]
    REST["PostgREST Data API<br/>RLS reads + RPC writes"]
    RT["Realtime<br/>Postgres Changes"]
    EF["Edge Functions<br/>account admin ops"]
    ST["Storage<br/>menu-images public<br/>staff-avatars private"]
    subgraph PG["PostgreSQL"]
      TBL["Tenant tables<br/>restaurant_id on every row"]
      RLS["RLS policies<br/>app.* helper functions"]
      RPC["SECURITY DEFINER RPCs<br/>transactional business rules"]
      TRG["Triggers<br/>status events, notifications, audit, no-delete"]
      CRON["pg_cron<br/>fee records, cleanup"]
    end
  end

  GH["GitHub<br/>repo + Actions CI/CD"]
  BK["Off-site encrypted backups"]

  CUST -->|"scan QR: /m/menu_code"| MENU
  STAFF --> SPA
  ADMIN --> SPA
  MENU -->|"rpc get_public_menu as anon"| REST
  MENU -->|"lazy WebP images"| ST
  SPA -->|"signInWithPassword"| AUTH
  SPA -->|"select with RLS, rpc writes"| REST
  SPA <-->|"websocket subscriptions"| RT
  SPA -->|"create staff, reset password"| EF
  SPA -->|"upload compressed images"| ST
  EF -->|"secret key, server side only"| AUTH
  EF --> PG
  REST --> PG
  RT --> PG
  GH -->|"build and deploy on push"| CF
  GH -->|"db push, functions deploy"| SB
  GH -->|"nightly pg_dump, encrypted"| BK
```

**Request paths**

| Path | Who | How | Trust boundary |
|---|---|---|---|
| Read operational data | Staff | PostgREST `select` with the user JWT. RLS filters rows by active membership. | RLS |
| Change operational/financial data | Staff | PostgREST `rpc/<function>` with the user JWT. A `SECURITY DEFINER` function validates role, locks rows and writes in one transaction. | Function body |
| Simple configuration CRUD (menu, tables, settings) | Owner | PostgREST insert/update with RLS write policies (owner-only) + audit triggers | RLS + triggers |
| Account administration (create user, reset password, change phone) | Admin / Owner | Edge Function verifies the caller's JWT and role, then uses the Auth admin API with the secret key | Edge Function |
| Public menu | Anyone | `rpc/get_public_menu` as `anon`. No table grants to `anon`. | Function body |
| Live updates | Staff | Realtime Postgres Changes on whitelisted tables. RLS applies per subscriber. | RLS |

## 2. Stack evaluation

The preferred stack holds up. Each element was kept. The additions below fill gaps the brief left open.

| Layer | Choice | Verdict | Reasoning |
|---|---|---|---|
| UI framework | **React 19 + TypeScript (strict)** | Keep | Mature ecosystem, team familiarity, excellent PWA tooling |
| Build | **Vite** (multi-page: `index.html` staff app, `menu.html` public menu) | Keep | Fast builds. Multi-page output keeps the customer menu bundle tiny |
| Routing | **React Router** (library mode, lazy routes) | Add | Familiar, small, code-splitting per experience |
| Server state | **TanStack Query** | Add | Caching, refetch on focus/reconnect, invalidation from realtime events, retry policies |
| Client state | **Zustand** (cart, active workspace, UI prefs) | Add | Tiny and simple. Persisted slices via localStorage |
| Forms / validation | **React Hook Form + Zod** | Add | Same Zod schemas validate in browser and in Edge Functions |
| Styling | **Tailwind CSS v4** with CSS-variable design tokens | Add | Fast iteration, tokens for light/dark/lite themes, small CSS output |
| Accessible primitives | **Radix UI** (Dialog, Popover, Tabs, Switch) | Add | Accessibility for focus traps and keyboard handling, which are hard to build by hand |
| Motion | CSS transitions + View Transitions API, **Motion** (`LazyMotion` + `domAnimation`) for sheets/lists | Add | Restrained motion. Reduced-motion aware. ~15 KB lazily loaded |
| Icons | **Phosphor Icons** (fill/duotone weights, tree-shaken) + custom food/status icons | Add | Filled/duotone glyphs are more recognizable for low-literacy users |
| PWA | **vite-plugin-pwa** (injectManifest, Workbox) | Add | Custom service worker needed for push handling later |
| QR | `qrcode` (client-side PNG/SVG) | Add | No server needed |
| Images | `browser-image-compression` or canvas-based resize → WebP | Add | Supabase image transforms are paid. Keeps egress low |
| Database | **Supabase PostgreSQL** | Keep | Relational integrity, transactions, RLS, pg_cron, free tier |
| Auth | **Supabase Auth** (email/password with synthetic identifier, D-01) | Keep (adapted) | No SMS dependency |
| Files | **Supabase Storage** | Keep | Storage RLS integrated with the same membership model |
| Realtime | **Supabase Realtime** (Postgres Changes) | Keep | RLS-aware. Enough for tens of restaurants |
| Server logic | **Postgres RPC functions** (primary) + **Edge Functions** (Auth admin only) | Keep (rebalanced) | Transactions and row locks live in the database. Fewer cold starts and fewer moving parts |
| Hosting | **Cloudflare Pages** | Keep | Free with unmetered static bandwidth and a Dhaka-near CDN. `_headers` for security headers. (Workers static assets is an equivalent alternative.) |
| CI/CD | **GitHub + GitHub Actions** | Keep | Lint, typecheck, tests, pgTAP, deploy, backups |
| Testing | **Vitest**, **Playwright** (mobile viewport), **pgTAP** via `supabase test db` | Add | Money and RLS must be tested automatically |
| Error monitoring | **Sentry** free plan (optional, PII scrubbed) | Optional | Visibility into crashes on cheap devices |

**Rejected alternatives**

- *Next.js / SSR:* no SEO need (customers arrive by QR), and SSR adds server cost and complexity. A static multi-page Vite build achieves fast first paint for the menu.
- *Firebase:* weaker relational integrity and transactions for financial data. Rules are harder to test than SQL RLS.
- *Custom Node backend:* another service to host and secure. Postgres functions cover the business logic transactionally.
- *Supabase Broadcast-from-database from day one:* more setup (private channels, `realtime.messages` policies). Postgres Changes is sufficient at the expected scale. Migration path documented in [API_AND_REALTIME_DESIGN.md](API_AND_REALTIME_DESIGN.md).

## 3. Frontend architecture

### 3.1 Two entry points

| Entry | URL space | Contents | Budget (gzipped) |
|---|---|---|---|
| `index.html` → `src/main.tsx` | `/login`, `/workspace`, `/admin/*`, `/owner/*`, `/waiter/*`, `/kitchen/*` | Full staff app. Each experience is a lazy chunk | ≤ 200 KB initial, ≤ 120 KB per experience chunk |
| `menu.html` → `src/menu-main.tsx` | `/m/:menuCode` | Public menu. No Supabase SDK (plain `fetch` to `/rest/v1/rpc/get_public_menu`), no auth, no Motion, one template chunk loaded on demand | ≤ 70 KB incl. template |

Cloudflare `_redirects`:

```
/m/*   /menu.html   200
/*     /index.html  200
```

### 3.2 Layers

```
experiences/  → screens per role (compose modules + ui components)
modules/      → domain logic: queries, mutations, schemas, domain components
components/   → design system (ui primitives, glass surfaces, icons)
lib/          → infrastructure (supabase client, realtime, errors, money, time, phone, audio, device)
i18n/         → message catalog (bn/en) + provider
```

Rules:

1. `experiences/*` may import `modules/*`, `components/*`, `lib/*`, `i18n/*`. Never another experience.
2. `modules/*` never import `experiences/*`.
3. Only `lib/supabase.ts` creates the Supabase client (publishable key only).
4. All RPC calls go through `modules/<domain>/mutations.ts`. These attach the idempotency key and map errors via `lib/errors.ts`.

### 3.3 Data flow

- **Reads:** TanStack Query hooks (`useTableOverview`, `useKitchenBoard`…) with query keys scoped by `restaurantId`: `['r', restaurantId, 'tables']`.
- **Writes:** mutation hooks call RPCs. On success they invalidate the affected keys. Kitchen status changes use optimistic updates with rollback. Money operations are never optimistic: the button shows progress and waits for the server.
- **Realtime:** `lib/realtime.ts` holds one channel per workspace with the subscriptions each screen needs. Events invalidate query keys (throttled to ≤ 1 refetch / 2 s per key). On `SUBSCRIBED` after a reconnect it invalidates everything for the workspace.
- **Workspace context:** active `restaurantId` + role in a persisted Zustand store. Switching workspace clears the query cache and reconnects realtime.

### 3.4 Cross-cutting frontend services

| Service | File | Responsibility |
|---|---|---|
| i18n | `i18n/` | `t(key)` returns `{bn, en}`. The `<Label k="…"/>` component renders according to the mode (`bn`, `en`, `bn_en`). Formatting of money, dates and numerals |
| Theme | `styles/tokens.css` + `lib/device.ts` | Light/dark, Lite mode detection, reduced motion/transparency |
| Audio | `lib/audio.ts` | Earcons (preloaded), `speechSynthesis` with `bn-BD`/`bn-IN` voice detection, user toggle |
| Device | `lib/device.ts` | Wake Lock (kitchen), vibration, install prompt, online/offline state |
| Errors | `lib/errors.ts` | Maps RPC error codes → bilingual messages and suggested actions |
| Time | `lib/time.ts` | Restaurant time zone formatting, business-date calculation (mirrors the SQL) |
| Money | `lib/money.ts` | `৳ 1,25,000` formatting, numeral style, safe decimal arithmetic for previews (server is authoritative) |

### 3.5 PWA behavior

- Manifest: name, short name, `display: standalone`, `start_url: /login`, theme/background colours, maskable 192/512 icons. Separate `scope` not needed (single origin).
- Service worker (Workbox via `injectManifest`):
  - Precache: app shell, route chunks, fonts (subset woff2), sounds, icons.
  - Runtime: `menu-images` → `CacheFirst` (immutable hashed names, 30-day expiry, 200 entries). Supabase REST → `NetworkOnly` (never cache authenticated API responses in SW).
  - Push handler (phase 8): show notification and focus/open the app at the target route.
- Updates: `registerType: 'prompt'`. The app shows an "Update available" chip. It never auto-reloads during an in-progress order, bill or payment (a guard flag is set by those screens).

## 4. Backend architecture

### 4.1 Postgres schemas

| Schema | Exposed via API | Contents |
|---|---|---|
| `public` | Yes | Tables (protected by RLS/grants) and the **public RPC surface** (functions intended to be called by clients) |
| `app` | **No** | RLS helper functions, internal helpers (`app.idempotency_begin`, `app.next_counter`, `app.business_date`), trigger functions |
| `auth`, `storage`, `realtime` | Supabase-managed | Not modified except via documented hooks/policies |

Only functions listed in the RPC catalog ([API_AND_REALTIME_DESIGN.md](API_AND_REALTIME_DESIGN.md#4-rpc-catalog)) get `EXECUTE` granted to `authenticated` (and `get_public_menu` to `anon`). Everything else has `EXECUTE` revoked from `public`, `anon`, `authenticated`.

### 4.2 Where logic lives

| Kind of logic | Location | Example |
|---|---|---|
| Invariants that must always hold | Constraints, composite FKs, partial unique indexes | One open session per table. Bill due = total − paid − written off |
| Business operations with money or multi-row state | `SECURITY DEFINER` RPCs | `place_order`, `create_bill`, `settle_bill`, `close_table_session` |
| Side effects that must follow a state change | Triggers | Order status event rows, ready notifications, audit rows, updated_at, delete prevention |
| Auth admin operations | Edge Functions | `staff-create`, `staff-reset-password` |
| Scheduled maintenance | `pg_cron` | Monthly fee records, purge idempotency keys (7 d) and read notifications (30 d), expire approval grants |
| Presentation and drafts | Browser | Cart, bill review draft, payment form |

### 4.3 Edge Functions

All functions use the same pattern: CORS allow-list → verify caller JWT → load the caller's role from the database → validate input with Zod → perform the Auth admin operation → write DB rows → audit → respond. If a DB write fails after an Auth user was created, compensate by deleting that Auth user. See [SECURITY_MODEL.md](SECURITY_MODEL.md#6-trusted-server-operations).

| Function | Caller | Purpose |
|---|---|---|
| `admin-create-restaurant` | Platform admin | Create (or link) owner Auth user + profile + restaurant + settings + membership + first fee record |
| `admin-reset-owner-password` | Platform admin | Temporary password, must-change flag, revoke sessions, audit |
| `staff-create` | Owner | Create (or link) waiter/chef Auth user + profile + membership |
| `staff-update-identity` | Owner / Admin | Change phone (Auth identifier) and name/photo when permitted (D-33) |
| `staff-reset-password` | Owner / Admin | Reset password with D-33 rule, revoke sessions, audit |
| `push-dispatch` (phase 8) | Database webhook | Send Web Push for new `notifications` rows |

### 4.4 Storage

| Bucket | Public | Path pattern | Limits | Write access |
|---|---|---|---|---|
| `menu-images` | Yes (read) | `{restaurant_id}/items/{item_id}/{sha8}-{320\|960}.webp`, `{restaurant_id}/brand/{logo\|cover}-{sha8}.webp` | 1 MB, `image/webp`, `image/jpeg`, `image/png` | Owners of that restaurant |
| `staff-avatars` | No | `{restaurant_id}/{user_id}/{sha8}.webp` | 512 KB, same types | Owners of that restaurant. Read: members via signed URLs (1 h) |

Content-hashed filenames allow `Cache-Control: public, max-age=31536000, immutable`. Old files are removed by the owner flow after a successful replace. Files referenced by historical records are never needed, since bills snapshot text and not images.

### 4.5 Realtime

Publication `supabase_realtime` includes only: `orders`, `order_items`, `table_sessions`, `bills`, `payments`, `notifications`. Filters are always `restaurant_id=eq.<id>` (or `recipient_id=eq.<uid>` for notifications). Details in [API_AND_REALTIME_DESIGN.md](API_AND_REALTIME_DESIGN.md#7-realtime-design).

### 4.6 Time and money

- DB time zone stays UTC. `restaurants.timezone` defaults to `Asia/Dhaka`.
- `app.business_date(restaurant_id, ts)` = `((ts at time zone tz) - make_interval(hours => business_day_start_hour))::date`. It is computed once at insert and stored.
- Money arithmetic happens only in SQL `numeric`. The browser shows previews using the same formulas but always displays the server result after commit.

## 5. Environments

| Env | Frontend | Backend | Data | Purpose |
|---|---|---|---|---|
| **Local** | `vite dev` | `supabase start` (Docker): Postgres, Auth, Storage, Realtime, Edge runtime | `supabase/seed.sql` demo restaurant | Development, pgTAP, Playwright |
| **Staging** | Cloudflare Pages preview deployments (per branch/PR) | Supabase free project #2 | Synthetic data only | Demo, QA, pilot rehearsal |
| **Production** | Cloudflare Pages production (custom domain) | Supabase project #1 (Singapore) | Real tenants | Live |

Environment variables:

| Variable | Where | Notes |
|---|---|---|
| `VITE_SUPABASE_URL` | Frontend | Public |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Frontend | Public (publishable/anon key). Safe only because RLS is complete |
| `VITE_APP_ORIGIN` | Frontend | e.g. `https://app.example.com`, used to build QR URLs |
| `VITE_AUTH_IDENTIFIER_DOMAIN` | Frontend | e.g. `auth.example.com`. **Must never change after launch** (it is part of every login identifier) |
| `SUPABASE_SERVICE_ROLE_KEY` / secret key | Edge Functions (auto-injected), local scripts | **Never** in frontend, repo, or CI logs |
| `AUTH_IDENTIFIER_DOMAIN` | Edge Functions secret | Same value as the frontend variable |
| `ALLOWED_ORIGINS` | Edge Functions secret | Production + staging origins |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | Frontend (public) / Edge secret (private) | Phase 8 |
| `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD` (deploy-db); `BACKUP_DATABASE_URL`, `BACKUP_AGE_RECIPIENT`, optional `BACKUP_S3_*` (backup) | GitHub Actions secrets | Deploy (manual dispatch) and backup workflows (D-64) |

Region: **Singapore (ap-southeast-1)** is the default because traffic from Bangladesh commonly routes through Singapore. Before creating the production project, measure round-trip times from Grameenphone, Robi and Banglalink mobile data and a local broadband ISP against Singapore and Mumbai (ap-south-1). Pick the lower p50. The region cannot be changed later without migration.

## 6. CI/CD pipeline

```mermaid
flowchart LR
  PR["Pull request"] --> CI["ci.yml<br/>install, lint, typecheck,<br/>vitest, build budgets,<br/>supabase start + pgTAP,<br/>playwright smoke"]
  CI --> PREV["Cloudflare preview deploy<br/>(staging Supabase)"]
  MAIN["Merge to main"] --> PROD_FE["Cloudflare production deploy"]
  MAIN --> GATE{"Migrations or functions<br/>changed?"}
  GATE -- yes --> APPROVE["Manual approval<br/>(GitHub environment)"]
  APPROVE --> DB["deploy-db.yml<br/>supabase db push,<br/>functions deploy"]
  GATE -- no --> DONE["Done"]
  NIGHT["Nightly schedule"] --> BK["backup.yml<br/>pg_dump, encrypt, upload,<br/>retain 30 daily + 12 monthly"]
```

Rules:

- Migrations are forward-only, numbered files in `supabase/migrations/`. Never edit an applied migration.
- Database deploys happen **before** or together with the frontend that needs them. Migrations are written to be backward compatible with the currently deployed frontend (expand → migrate → contract).
- Bundle-size budgets fail CI when exceeded (`index` ≤ 200 KB gz initial, `menu` ≤ 70 KB gz).
- Type generation (`supabase gen types typescript --local`) runs in CI and fails if `src/types/database.types.ts` is stale.

## 7. Observability and operations

| Concern | Approach |
|---|---|
| Client errors | Optional Sentry (free plan) with PII scrubbing (no phone numbers, no names). Breadcrumbs exclude payloads |
| Server errors | Supabase logs (API, Postgres, Edge Functions). RPCs raise coded exceptions |
| Business health | Admin dashboard: last activity per restaurant, open sessions, failed logins (from Auth logs) |
| Uptime | Free external monitor (e.g. UptimeRobot-style) pinging the public menu of a demo restaurant and a health RPC every 5 min. *(Prompt 3 correction: Supabase does not document what counts as "activity", so a pinger is **not** a guaranteed way to avoid free-tier pausing — use Pro for production.)* |
| Backups | Nightly encrypted logical dump (GitHub Actions → off-site bucket). Quarterly restore drill into the staging project, documented in `scripts/backup-restore.md` |
| Data retention | Financial and audit data are kept indefinitely. Notifications are purged 30 days after read. Idempotency keys after 7 days. Approval grants after 1 day |

## 8. Scalability path

| Stage | Signal | Action |
|---|---|---|
| 1–3 restaurants | Free tier | Current design |
| 3–20 restaurants | DB > 300 MB, need backups/PITR, any paying customer SLA | Supabase Pro (8 GB DB, daily backups, no pausing). Optional PITR add-on |
| 20–100 restaurants | Realtime > ~150 concurrent connections, Postgres Changes CPU | Move hot streams to Broadcast-from-database with private channels. Add composite indexes based on `pg_stat_statements` |
| 100+ | Reporting load | Daily summary rollup table maintained by trigger/cron. Read replica for reports |

## 9. Free-tier constraints and upgrade triggers

Verify current figures at supabase.com/pricing and cloudflare.com/plans before launch. **Prompt 3 re-verified the limits from the official pages on 2026-11-30 and measured database growth (≈ 14 KB per complete order cycle): see [FREE_HOSTING_LIMITATIONS.md](FREE_HOSTING_LIMITATIONS.md), which supersedes the approximate table below.** Prompt 1 estimate:

| Service | Free allowance (approx.) | Impact | Mitigation |
|---|---|---|---|
| Supabase DB | 500 MB | ~150–550 MB per busy restaurant-year depending on volume (orders + items + events + bills + audit) | Lean audit (§DATABASE_DESIGN 6), purge transient rows, upgrade trigger at 300 MB |
| Supabase Storage | 1 GB | ~80 KB per item image pair → ~10,000 items | Client compression, delete replaced images |
| Supabase egress | ~5 GB/month | Menu images are the main consumer | Immutable caching, small thumbnails, SW cache-first |
| Realtime | ~200 concurrent connections, ~2 M messages/month | ~8–12 connected devices per restaurant | Single channel per device. Invalidate-not-stream |
| Edge Functions | ~500 K invocations/month | Only account ops (tiny) | Fine |
| Auth MAU | 50 K | Fine | — |
| Project pausing | Paused after 1 week of inactivity (Supabase does not define inactivity) | Fatal for a production business | Restore from the dashboard; **Pro for production** (paid projects are never paused). A pinger is not a documented safeguard |
| Backups | **None on free** | Data loss risk | Nightly `pg_dump` workflow from day one |
| Cloudflare Pages | Unmetered static bandwidth, ~500 builds/month | Fine | — |

**Recommendation:** run the pilot on free tier with nightly backups. Move production to Supabase Pro as soon as the first restaurant pays (≈ US$25/month, covered by one or two monthly fees).

## 10. Key technical risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| RLS mistake leaks tenant data | Medium | Severe | Helper-function pattern, pgTAP cross-tenant tests for every table, no direct writes to financial tables |
| Glass UI janky on low-end phones | High | Medium | D-20 Lite mode, performance budget tests on a real 2 GB device |
| Realtime drops in background (Android) | High | Medium | Refetch on focus/reconnect, Web Push in phase 8, ready banner polling fallback every 20 s while visible |
| Double charges from retries | Medium | Severe | Idempotency keys + row locks + unique constraints |
| Free-tier pause or data loss | Medium | Severe | Nightly encrypted backups, weekly manual copy, early Pro upgrade |
| Synthetic email domain changed by mistake | Low | Severe (all logins break) | Documented as immutable. Startup assertion compares the frontend and Edge values |
| Bangla speech voice missing on device | High | Low | Audio optional. Earcons always available |

## 10a. Implementation notes (Prompt 2)

- Two Vite builds: `vite.menu.config.ts` (public menu, Preact compat, D-48) runs first, then `vite.config.ts` (staff app +
  service worker) with `emptyOutDir: false` so the precache includes the menu. `vite dev` serves both entries.
- Edge Functions: `supabase/functions/_shared/core.ts` (CORS, caller verification, validation, coded errors) and
  `handlers.ts` (all five functions); each `supabase/functions/<name>/index.ts` is a two-line `Deno.serve` entrypoint (D-55).
- Tests live in `tests/db` (integration, real PostgreSQL), `tests/unit`, `tests/e2e` instead of `supabase/tests/*.sql`
  (D-47); `supabase/tests/support/supabase-shim.sql` recreates the Supabase roles/auth/storage objects for those runs.
- Migration `0019_function_grants.sql` revokes EXECUTE on everything and re-grants exactly the RPC catalog.
- `scripts/local-stack/` is the Docker-free dev/E2E backend (D-60).

## 11. Complete folder structure

```
restaurant-os/
├── .github/
│   └── workflows/
│       ├── ci.yml                         # lint, typecheck, vitest, build budgets, pgTAP, playwright smoke
│       ├── deploy-db.yml                  # supabase db push + functions deploy (manual approval)
│       └── backup.yml                     # nightly encrypted pg_dump → off-site storage
├── docs/                                  # this foundation documentation
├── public/
│   ├── _headers                           # CSP, HSTS, X-Content-Type-Options, Referrer-Policy, Permissions-Policy
│   ├── _redirects                         # /m/* → /menu.html, /* → /index.html
│   ├── manifest.webmanifest               # (or generated by vite-plugin-pwa)
│   ├── icons/                             # pwa-192.png, pwa-512.png, maskable-512.png, apple-touch-icon.png
│   ├── fonts/                             # self-hosted subset woff2: NotoSansBengali-var, Inter-var (+ template fonts)
│   ├── sounds/                            # new-order.mp3, ready.mp3, success.mp3, error.mp3, changed.mp3
│   └── illustrations/                     # empty states, status illustrations (SVG)
├── index.html                             # staff/admin SPA entry
├── menu.html                              # public menu entry (separate lightweight bundle)
├── src/
│   ├── main.tsx                           # staff/admin bootstrap
│   ├── menu-main.tsx                      # public menu bootstrap (no supabase-js)
│   ├── app/
│   │   ├── App.tsx
│   │   ├── router.tsx                     # route tree; lazy() per experience
│   │   ├── providers.tsx                  # QueryClient, I18n, Theme, Auth, Workspace, Realtime
│   │   ├── guards/
│   │   │   ├── RequireAuth.tsx
│   │   │   ├── RequireWorkspace.tsx
│   │   │   └── RequireRole.tsx
│   │   └── layouts/
│   │       ├── AuthLayout.tsx
│   │       ├── AdminLayout.tsx
│   │       ├── OwnerLayout.tsx            # glass top bar + 5-item bottom nav
│   │       ├── WaiterLayout.tsx           # glass top bar + 4-item bottom nav + ready banner
│   │       └── KitchenLayout.tsx          # full-screen board, dark default, wake lock
│   ├── experiences/
│   │   ├── auth/                          # LoginPage, ChangePasswordPage, WorkspacePickerPage, BlockedPage, ForgotPasswordSheet
│   │   ├── admin/
│   │   │   ├── dashboard/
│   │   │   ├── restaurants/               # list, create, detail (info, owners, fees, status), edit
│   │   │   ├── fees/                      # month overview
│   │   │   └── settings/
│   │   ├── owner/
│   │   │   ├── dashboard/
│   │   │   ├── sales/                     # summary, by-collector, by-creator, bills list
│   │   │   ├── bills/                     # bill detail, open bills, collect payment
│   │   │   ├── dues/
│   │   │   ├── direct-sale/
│   │   │   ├── tables/                    # overview, session view, manage
│   │   │   ├── menu/                      # categories, items, item form, archived
│   │   │   ├── templates/                 # gallery + preview
│   │   │   ├── qr/
│   │   │   ├── staff/
│   │   │   ├── corrections/
│   │   │   ├── settings/                  # restaurant settings, approval PIN, presets, branding
│   │   │   └── more/
│   │   ├── waiter/
│   │   │   ├── tables/                    # overview, session screen
│   │   │   ├── order/                     # menu picker, customization sheet, review, success
│   │   │   ├── bill/                      # select orders, adjust sheet, bill preview
│   │   │   ├── payment/                   # settle, receipt
│   │   │   ├── ready/
│   │   │   ├── orders/
│   │   │   └── more/
│   │   ├── kitchen/                       # KitchenBoard, TicketCard, KitchenSettingsSheet
│   │   └── public-menu/
│   │       ├── PublicMenuPage.tsx
│   │       ├── shared/                    # header, category nav, item sheet, language toggle, unavailable page
│   │       └── templates/
│   │           ├── classic/
│   │           ├── modern-cards/
│   │           ├── minimal/
│   │           ├── premium-dark/
│   │           └── bengali-heritage/
│   ├── modules/                           # each: api.ts, queries.ts, mutations.ts, schemas.ts, types.ts, components/
│   │   ├── auth/                          # signIn (phone → identifier), get_my_context, change password
│   │   ├── workspace/                     # active restaurant store, switching, member directory
│   │   ├── restaurants/                   # admin restaurant ops, settings
│   │   ├── subscriptions/                 # fee records
│   │   ├── staff/
│   │   ├── menu/
│   │   ├── tables/
│   │   ├── orders/                        # cart store, place_order, adjust, kitchen actions, pickup
│   │   ├── billing/                       # create_bill, bill preview math, void
│   │   ├── payments/                      # settle_bill, collect due, write-off, void payment
│   │   ├── direct-sales/
│   │   ├── reports/
│   │   └── notifications/                 # realtime alerts, sound/vibration, push subscription (phase 8)
│   ├── components/
│   │   ├── ui/                            # Button, ActionButton, BilingualLabel, IconTile, Sheet, Dialog, ConfirmDialog,
│   │   │                                  # Toast, Chip, ChipGroup, QuantityStepper, NumericKeypad, PinPad, StatusBadge,
│   │   │                                  # MoneyText, Skeleton, EmptyState, OfflineBanner, SegmentedControl, Switch
│   │   ├── glass/                         # GlassBar, GlassSheet, FrostCard
│   │   └── icons/                         # custom food & status icons
│   ├── lib/
│   │   ├── supabase.ts                    # browser client (publishable key only)
│   │   ├── queryClient.ts
│   │   ├── realtime.ts                    # channel manager, throttled invalidation, reconnect handling
│   │   ├── errors.ts                      # RPC error code → i18n message + action
│   │   ├── idempotency.ts                 # key per user action
│   │   ├── phone.ts                       # BD normalize/validate, identifier derivation
│   │   ├── money.ts
│   │   ├── time.ts
│   │   ├── images.ts                      # crop 4:3, resize 320/960, WebP, sha8
│   │   ├── audio.ts
│   │   ├── device.ts                      # lite mode, wake lock, vibrate, install prompt, online state
│   │   └── qr.ts
│   ├── i18n/
│   │   ├── messages/                      # common.ts, auth.ts, admin.ts, owner.ts, waiter.ts, kitchen.ts, menu.ts, errors.ts
│   │   ├── I18nProvider.tsx
│   │   ├── Label.tsx                      # bilingual label renderer
│   │   └── format.ts                      # numerals, money, dates per mode
│   ├── styles/
│   │   ├── tokens.css                     # colors, type, spacing, radius, shadow, motion (light/dark/lite)
│   │   ├── glass.css
│   │   ├── base.css
│   │   └── print.css                      # 58/80 mm receipts, A6 QR card
│   ├── types/
│   │   ├── database.types.ts              # generated
│   │   └── domain.ts
│   └── pwa/
│       ├── sw.ts                          # Workbox injectManifest + push handler
│       └── registerSW.ts
├── supabase/
│   ├── config.toml
│   ├── migrations/
│   │   ├── 0001_extensions_schemas.sql    # pgcrypto, pg_cron, schema app
│   │   ├── 0002_enums.sql
│   │   ├── 0003_identity_tenancy.sql      # restaurants, settings, secrets, profiles, platform_admins, memberships
│   │   ├── 0004_menu_tables.sql           # templates, categories, items, tables
│   │   ├── 0005_sessions_orders.sql       # sessions, orders, items, events, adjustments, approval_grants
│   │   ├── 0006_billing_payments.sql      # bills, bill_items, payments, dues, direct_sales
│   │   ├── 0007_platform_system.sql       # subscription_records, system_settings, counters, idempotency, notifications, push, audit
│   │   ├── 0008_rls_helpers.sql
│   │   ├── 0009_rls_policies_grants.sql
│   │   ├── 0010_triggers.sql              # updated_at, no-delete, immutability, status events, notifications, audit
│   │   ├── 0011_rpc_context_public.sql    # get_my_context, get_public_menu, get_table_overview
│   │   ├── 0012_rpc_ordering_kitchen.sql
│   │   ├── 0013_rpc_billing_payments.sql
│   │   ├── 0014_rpc_owner_admin.sql
│   │   ├── 0015_rpc_reports.sql
│   │   ├── 0016_storage.sql               # buckets + storage.objects policies
│   │   ├── 0017_realtime.sql              # publication membership
│   │   └── 0018_cron.sql
│   ├── functions/
│   │   ├── _shared/                       # cors.ts, caller.ts, adminClient.ts, phone.ts, errors.ts, schemas.ts, audit.ts
│   │   ├── admin-create-restaurant/index.ts
│   │   ├── admin-reset-owner-password/index.ts
│   │   ├── staff-create/index.ts
│   │   ├── staff-update-identity/index.ts
│   │   ├── staff-reset-password/index.ts
│   │   └── push-dispatch/index.ts         # phase 8
│   ├── seed.sql                           # LOCAL ONLY: demo restaurant, menu, tables, staff
│   └── tests/
│       ├── 00_helpers.sql                 # test users, JWT claim helpers
│       ├── rls_tenant_isolation.test.sql
│       ├── rls_role_permissions.test.sql
│       ├── rpc_ordering.test.sql
│       ├── rpc_billing.test.sql
│       ├── rpc_payments.test.sql
│       ├── rpc_session_close.test.sql
│       └── reports.test.sql
├── scripts/
│   ├── bootstrap-platform-admin.ts        # one-time, run locally with secret key from env
│   ├── gen-types.sh
│   ├── check-identifier-domain.ts         # asserts frontend/edge identifier domain match
│   └── backup-restore.md
├── tests/
│   ├── unit/                              # phone, money, business date, bill preview math, i18n completeness
│   └── e2e/                               # login-routing, order-to-kitchen, ready-pickup, billing-adjustment,
│                                          # payment-split-due, session-close, public-menu, tenant-isolation-smoke
├── .env.example
├── .gitignore                             # .env*, supabase/.temp, coverage, dist
├── eslint.config.js
├── package.json
├── pnpm-lock.yaml
├── tsconfig.json
├── vite.config.ts                         # multi-page (index, menu), PWA plugin, bundle budgets
├── playwright.config.ts
└── README.md
```
