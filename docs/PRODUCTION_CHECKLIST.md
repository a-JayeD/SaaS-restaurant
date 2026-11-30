# Production checklist — complete before accepting real restaurant transactions

Tick every line on **your** deployment. "Verified in repo" means an automated test covers the code path; it does not
replace checking your own hosted project.

## A. Accounts and access

- [ ] GitHub, Supabase and Cloudflare accounts have **2FA/MFA** enabled
- [ ] Repository is private (or you consciously decided to publish it); no `.env*` file other than the two examples is committed (`git ls-files | grep -i env`)
- [ ] Secret key, database password, age private key and `AUTH_IDENTIFIER_DOMAIN` are stored in a password manager
- [ ] Only the platform admin(s) have Supabase dashboard access

## B. Supabase project

- [ ] Plan decided: **Pro for commercial use** (Free pauses after 1 week of inactivity and has no backups — FREE_HOSTING_LIMITATIONS.md)
- [ ] Migrations 0001–0020 applied; `supabase/verify_deployment.sql` → every row `ok = true` (incl. pg_cron job)
- [ ] `supabase/seed.sql` was **not** run on this project (no demo accounts: `select count(*) from auth.users` matches real users)
- [ ] Auth: sign-ups **off**, email provider on, confirm email off, phone/anonymous off, minimum password length 6, no character requirements
- [ ] Auth Site URL = production origin
- [ ] Edge Functions (5) deployed and active; secrets `AUTH_IDENTIFIER_DOMAIN` (= frontend value) and `ALLOWED_ORIGINS` (= production origin) set
- [ ] First platform admin created via the one-time bootstrap; `bootstrap_platform_admin_needed()` returns `false`; `.env.bootstrap.local` deleted
- [ ] Storage: `menu-images` public, `staff-avatars` private (verify query rows 11–12)
- [ ] No table has RLS disabled (verify query row 10) — never "fix" an error by disabling RLS

## C. Frontend (Cloudflare Pages)

- [ ] Build command `npm run build`, output `dist`, Node 22 (`.node-version`)
- [ ] Production variables: the six `VITE_*` values from `.env.example`; **no** secret/service key anywhere in Cloudflare
- [ ] `VITE_APP_ORIGIN` = final public origin **before printing QR codes**
- [ ] `VITE_DEMO_MODE=false`
- [ ] Response headers present (browser devtools → Network → document): CSP, HSTS, X-Content-Type-Options
- [ ] Built bundle contains no secret key (CI step "No secret keys in the browser bundle" green)

## D. Functional smoke test on the hosted system (with a throw-away restaurant)

- [ ] Admin creates a restaurant; owner signs in and is forced to change the password
- [ ] Owner adds a waiter and a chef; both sign in and land on their own screens
- [ ] Owner adds tables, a category, 3 items with a photo, picks a template, sets the approval PIN
- [ ] QR page: PNG downloads; the link opens the menu in an incognito window and on another phone
- [ ] Waiter 1 and Waiter 2 each place an order on the same table → chef sees two tickets
- [ ] Chef: start → ready → both waiters see the ready alert within seconds (realtime) → one picks up
- [ ] Bill with one reduced quantity → partial payment + due → table closes → owner collects the due
- [ ] Owner's sales summary matches a hand calculation
- [ ] A second test restaurant's owner sees none of the first restaurant's data
- [ ] Owner resets a staff password → the staff member's old device loses access (session revocation on hosted Auth)
- [ ] PWA installs on an Android phone and opens full-screen
- [ ] Suspend the test restaurant from admin → its staff are blocked and its QR menu shows "unavailable"; restore works

## E. Backup and recovery

- [ ] age key pair created; private key stored offline in two places
- [ ] `backup.yml` secrets set; a manual run is green and the artifact downloads and decrypts
- [ ] One full restore drill into the staging project succeeded (BACKUP_AND_RECOVERY.md §4); recorded in `scripts/backup-restore.md`
- [ ] Weekly manual backup routine assigned to a person

## F. Operations

- [ ] Someone checks Supabase **Usage** weekly (database size, egress, realtime) — upgrade at ~70 %
- [ ] The restaurant knows the support number (`VITE_SUPPORT_PHONE`) and what to do when the internet drops (orders are never silently lost; retry once online)
- [ ] Waiters keep the app open during service (no background push in v1)
- [ ] Owner has the written list of known limitations (FINAL_AUDIT_REPORT.md §6)
- [ ] Production migrations: staging first, backup first, `deploy-db` workflow or CLI by hand — never automatic
