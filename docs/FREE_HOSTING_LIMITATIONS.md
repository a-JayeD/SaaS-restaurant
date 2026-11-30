# Free hosting: verified limits and what they mean for a restaurant

> **Read on 2026-11-30** from the providers' official pages (linked per row). Providers change plans, so re-check the
> linked pages before relying on a number, and look at your own dashboard's *Usage* page every week.
> Rows marked **estimate** are our own calculations, not provider figures. Nothing below means "unlimited forever".

## 1. Chosen architecture

| Part | Service (free plan) | Why |
|---|---|---|
| Source code, CI, nightly backup job | **GitHub Free** | Private repositories at no cost; Actions run tests and backups |
| Database, login, file storage, realtime, server functions | **Supabase Free** | One managed PostgreSQL with RLS + Auth + Storage + Realtime + Edge Functions: everything the app was built on |
| Frontend / PWA hosting | **Cloudflare Pages Free** | Static hosting; requests for static files are free and unlimited; builds from GitHub automatically |

No other service is required. The app is plain PostgreSQL + a static web build, so every part can move later (§6).

## 2. Supabase

Sources: [P] https://supabase.com/pricing · [B] https://supabase.com/docs/guides/platform/billing-on-supabase ·
[BK] https://supabase.com/docs/guides/platform/backups · [EF] https://supabase.com/docs/guides/functions/limits ·
[RT] https://supabase.com/docs/guides/realtime/limits · [ST] https://supabase.com/docs/guides/storage/uploads/file-limits ·
[AK] https://supabase.com/docs/guides/api/api-keys · [SEC] https://supabase.com/docs/guides/functions/secrets ·
[RL] https://supabase.com/docs/guides/auth/rate-limits · [UP] https://supabase.com/docs/guides/platform/upgrading

| Item | Free | Pro (for comparison) | Source |
|---|---|---|---|
| Price | $0 / month | from $25 / month (includes $10 compute credit) | [P] |
| Active projects | 2 (paused projects don't count) | per organisation, billed per project | [P][B] |
| Database size | 500 MB (shared CPU, 500 MB RAM) | 8 GB disk included, then $0.125/GB | [P] |
| File storage | 1 GB | 100 GB | [P][ST] |
| Max upload size | 50 MB | 500 GB | [ST] |
| Egress | 5 GB + 5 GB cached egress | 250 GB + 250 GB cached | [P][B] |
| Auth monthly active users | 50,000 | 100,000 | [P] |
| Edge Function invocations | 500,000 / month | 2 million / month | [P] |
| Edge Function runtime | 256 MB memory, 2 s CPU, 150 s wall clock, 100 functions | 400 s wall clock, 1,000 functions | [EF] |
| Realtime | 200 concurrent connections, 2 million messages / month, 100 messages / s | 500 connections, 5 million messages | [P][RT] |
| API requests | unlimited | unlimited | [P] |
| **Pausing** | **paused after 1 week of inactivity**; restore from the dashboard within 1 year. Supabase does not define "inactivity" on these pages | **never paused** | [P][B][UP] |
| **Automatic backups** | **none** ("Not included"); Supabase recommends regular exports with the CLI and off-site copies | daily backups, 7 days kept; PITR add-on from $100 / month | [B][BK] |
| Auth rate limits | token endpoint (password login, refresh): 150 requests / 5 min per IP (bursts 30); configurable | same defaults | [RL] |
| Keys | publishable key (`sb_publishable_…`) is safe in the browser; secret key (`sb_secret_…`) backend only — Supabase rejects it from browsers; legacy `anon`/`service_role` keys are being deprecated in early 2027 and both systems work side by side until then | same | [AK] |

## 3. Cloudflare Pages

Sources: https://developers.cloudflare.com/pages/platform/limits/ · https://developers.cloudflare.com/pages/configuration/build-image/ ·
https://developers.cloudflare.com/pages/configuration/headers/ · https://developers.cloudflare.com/pages/configuration/redirects/ ·
https://developers.cloudflare.com/pages/configuration/custom-domains/ · https://developers.cloudflare.com/pages/functions/pricing/

| Item | Free plan | Our project |
|---|---|---|
| Builds | 500 / month, 1 at a time, 20-minute timeout | one build per push to `main` (≈ 1–2 min) |
| Files per site / file size | 20,000 files, 25 MiB per file | ≈ 130 files, largest < 1 MiB |
| Static requests / bandwidth | "free and unlimited" (static assets) | the whole app is static |
| Custom domains | 100 per project; an apex domain must be a Cloudflare zone, a subdomain only needs a CNAME | optional |
| `_headers` / `_redirects` | 100 header rules; 2,000 static + 100 dynamic redirects | 5 header rules, 3 redirects |
| Pages Functions | 100,000 requests / day (Workers free quota) | **not used** |
| Build image | v3: Node.js 22 by default; pin with `NODE_VERSION` or `.node-version` | `.node-version` = 22 |

## 4. GitHub

Sources: https://docs.github.com/en/billing/managing-billing-for-your-products/managing-billing-for-github-actions/about-billing-for-github-actions · https://github.com/pricing

| Item | Free |
|---|---|
| Repositories | unlimited public and private |
| Actions minutes | public repos: free on standard runners · private repos: 2,000 minutes / month (shown as a $12 credit) |
| Artifact storage / cache | 500 MB (shared with Packages) / 10 GB per repository |

Our CI uses roughly 10–15 minutes per push (database tests + build + browser tests) plus ≈ 3 minutes per nightly backup
(**estimate**). On a private repository that is about 100 pushes a month plus backups within 2,000 minutes.

## 5. Which limits can interrupt restaurant operations?

| Limit | What happens to the restaurant | How the app behaves | What to do |
|---|---|---|---|
| **Project pausing (Free)** | **Everything stops**: nobody can log in, the QR menu shows "unavailable" | Clear error screens, no false success | Restore from the dashboard (one click). Restaurants that close ≥ 7 days (e.g. Eid holidays) are at risk. **Production: use Pro (never paused).** |
| **No backups (Free)** | A deleted project or a bad change cannot be undone by Supabase | — | Nightly encrypted backup workflow + manual weekly copy (BACKUP_AND_RECOVERY.md). Test a restore every 3 months |
| **Database 500 MB** | Writes start failing when the database is full | Orders/payments show errors; nothing is half-saved (transactions) | Measured ≈ **14 KB per complete order cycle** (order → kitchen → bill → payment, incl. indexes, audit, notifications) in a 300-order sample. ≈ 35,000 cycles across all restaurants before 500 MB (**estimate**; Supabase's own schemas also use space). Check *Usage* weekly; upgrade at 70 % |
| **Realtime 2 M messages / month, 200 connections** | Live updates stop or slow down | The app falls back to polling (tables every 30 s, plus refetch on reconnect/visibility): **slower, not wrong** | Rough **estimate**: ~15 change events per order cycle × each connected device ≈ 300,000 messages / month for a restaurant with 150 bills/day and 5 devices — so 2 M fits only a few such restaurants. Watch *Usage → Realtime* |
| **Egress 5 GB** | Supabase may restrict the project when exceeded | Menu images are the main driver | Keep images small (the app converts to 320/960 px WebP); prefer few images per menu; staff devices cache images |
| **Auth rate limit (per IP)** | A whole restaurant shares one Wi-Fi IP | Generic "try again" error with backoff | Defaults (150 token requests / 5 min) are ample for normal use; raise in *Authentication → Rate Limits* if needed |
| **Cloudflare builds (500 / month)** | Only deployments are affected, never the running site | — | Batch changes; preview builds also count |
| **GitHub Actions minutes (private repo)** | Tests/backups stop running when minutes run out | — | Make the repository public only if you are comfortable publishing the code (it contains no secrets); otherwise keep pushes batched |

## 6. Free development vs free pilot vs dependable production

| | Free development | Free pilot (1 restaurant, a few weeks) | Commercial production |
|---|---|---|---|
| Supabase | Free (staging project) | Free (second project) | **Pro** (no pausing, daily backups) — optional PITR |
| Frontend | Cloudflare Pages Free | Cloudflare Pages Free | Cloudflare Pages Free is fine (static) |
| Domain | `*.pages.dev` | `*.pages.dev` or own domain | Own domain (QR codes printed once) |
| Backups | not needed | nightly workflow + weekly manual copy, one restore test | Supabase daily backups **plus** the nightly off-site workflow; quarterly restore drill |
| Who is affected by an outage | only you | one restaurant that accepted the risk in writing | paying customers |
| Acceptable? | yes | yes, if the owner knows the risks (pausing, no automatic backup) | **Free plan is not recommended** |

## 7. Upgrade path (no rebuild)

1. **Supabase Free → Pro**: change the organisation's plan in the Supabase dashboard (billing). The project, its URL and
   its keys stay the same, so no code or configuration changes. Pausing stops and daily backups start.
2. **More capacity later**: Supabase compute add-ons / larger plans, still the same project.
3. **Leave Supabase entirely** (any managed PostgreSQL + Supabase-compatible stack, or self-hosted Supabase): apply the
   same migrations, restore the backup (BACKUP_AND_RECOVERY.md), point `VITE_SUPABASE_URL` at the new API.
4. **Frontend**: `npm run build` produces a plain static folder (`dist/`) that any static host can serve; copy the
   `_headers`/`_redirects` rules into that host's format.
5. **Domain**: keep the identifier domain (`AUTH_IDENTIFIER_DOMAIN`) unchanged forever; the public app domain can change
   (old `*.pages.dev` QR codes keep working as long as that Pages project exists).
