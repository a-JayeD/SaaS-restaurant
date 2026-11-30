# Security Model

> How Restaurant OS authenticates people, isolates tenants, protects money and keeps an audit trail. Permission intent: [ROLE_PERMISSION_MATRIX.md](ROLE_PERMISSION_MATRIX.md). Schema: [DATABASE_DESIGN.md](DATABASE_DESIGN.md).

---

## 1. Principles

1. **The database is the security boundary.** The browser is untrusted. RLS and `SECURITY DEFINER` functions enforce every rule, and UI hiding is cosmetic.
2. **Least privilege by default.** API roles start with no table privileges. Each grant is explicit.
3. **Tenant isolation is structural.** Every tenant row carries `restaurant_id`. RLS checks active membership. Composite FKs make cross-tenant references impossible.
4. **Money changes only through audited, transactional functions.** There are no direct writes to financial tables.
5. **Secrets never reach the client.** Only the publishable (anon) key ships in the bundle. The secret / service-role key lives only in Edge Function secrets and the operator's local environment.
6. **History is immutable.** No hard deletes. Corrections are new records with reasons.
7. **Deny on doubt.** Unknown role, inactive restaurant, expired grant or ambiguous input → refuse with a coded error.

## 2. Authentication workflow

```mermaid
flowchart TD
  A["Login screen<br/>phone + password"] --> B["Normalize phone<br/>to +8801XXXXXXXXX"]
  B --> C{"Valid BD mobile?"}
  C -- No --> A1["Inline error:<br/>enter a valid mobile number"] --> A
  C -- Yes --> D["Derive identifier<br/>8801XXXXXXXXX@auth-domain"]
  D --> E["supabase.auth.signInWithPassword"]
  E --> F{"Credentials OK?"}
  F -- No --> A2["Generic error: phone or password wrong<br/>Auth rate limits apply"] --> A
  F -- Yes --> G["rpc get_my_context"]
  G --> H{"Profile active?"}
  H -- No --> X1["Blocked screen<br/>logout only"]
  H -- Yes --> I{"must_change_password?"}
  I -- Yes --> J["Change password screen"] --> G
  I -- No --> K["Workspaces = active memberships<br/>in active restaurants<br/>+ Platform Console if admin"]
  K --> L{"How many?"}
  L -- "0" --> X2["No-access screen<br/>membership inactive or restaurant suspended"]
  L -- "1" --> M["Open workspace"]
  L -- "2 or more" --> N["Workspace picker<br/>last used preselected"] --> M
  M --> R{"Role in workspace"}
  R -- "platform admin" --> R1["/admin"]
  R -- "owner" --> R2["/owner"]
  R -- "waiter" --> R3["/waiter"]
  R -- "chef" --> R4["/kitchen"]
```

## 3. Identity, passwords and sessions

### 3.1 Synthetic identifier (D-01)

| Item | Rule |
|---|---|
| Login identifier | `<E.164 digits without +>@<AUTH_IDENTIFIER_DOMAIN>`, e.g. `8801712345678@auth.example.com` |
| Domain | A subdomain the operator owns with **no MX record**. No email is ever sent: email confirmations and email-based recovery are disabled, and users are created with `email_confirm: true` |
| Source of truth for phone | `user_profiles.phone` (unique). The identifier is re-derived on phone change by `staff-update-identity` |
| Immutability | `AUTH_IDENTIFIER_DOMAIN` must never change after launch. `scripts/check-identifier-domain.ts` runs in CI and compares the frontend and Edge configuration |
| Public sign-up | **Disabled** in Supabase Auth settings. Users are only created via the Auth admin API in Edge Functions |
| Future | Real phone OTP (for self-service reset) can be added with Supabase's custom SMS sender hook and a Bangladeshi SMS gateway, without changing user IDs |

### 3.2 Passwords

| Item | Rule |
|---|---|
| Minimum length | 6 (Supabase global setting). The UI requires ≥ 8 for owners and the platform admin |
| Easy passwords for staff | "Make easy password" generates 6 random digits (CSPRNG via `crypto.getRandomValues`), shown once |
| Storage | Supabase Auth (bcrypt). Never logged, never stored by the app |
| Resets | Owner → staff, admin → owners, via Edge Functions only. A temporary password is shown once. Existing sessions are revoked. Audited. Must-change flag on by default for owners (D-02) |
| Who may reset whom | The owner only if *all* of the target user's memberships are in restaurants the caller owns (`app.owns_all_memberships_of`, D-33). Otherwise only the platform admin can |
| Brute force | Supabase Auth IP rate limits (tune for restaurant NAT: many staff share one IP). Client-side exponential backoff after 3 failures. Generic error messages |

### 3.3 Sessions

| Item | Rule |
|---|---|
| Token lifetime | Access JWT 1 h (default), rotating refresh tokens. Sessions persist on the device until logout |
| Immediate deactivation | RLS helpers require active profile + active membership + active restaurant on **every** request, so deactivation and suspension take effect immediately |
| Session revocation | `app.revoke_user_sessions(user_id)` (service-role only) deletes the user's rows in `auth.sessions` (refresh tokens cascade). Used on password reset and deactivation |
| Session liveness check (hardening) | `app.member_role()` also verifies the JWT's `session_id` claim still exists in `auth.sessions`. Revoked sessions lose data access before the access token expires. One PK lookup per request. Verify the claim name against the Supabase version in use during implementation |
| Shared kitchen device | Logged in as a chef account. Chef role cannot read money or staff data. Screen wake lock only, no auto-logout |
| Logout | `signOut({ scope: 'local' })`. Clears the TanStack cache, Zustand persisted slices (except language) and push subscription |
| Platform admin hardening | Enable Supabase TOTP MFA for platform admins. `app.is_platform_admin()` requires `auth.jwt()->>'aal' = 'aal2'` (phase 2) |

## 4. Authorization layers

| Layer | Mechanism | Protects |
|---|---|---|
| 1. API role grants | `anon`: execute `get_public_menu` only. `authenticated`: select on readable tables, update on a few columns, execute on catalogued RPCs | Everything not explicitly granted |
| 2. Row Level Security | Policies using `app.*` helpers on every table (RLS enabled on 100 % of `public` tables, verified by the Supabase linter + pgTAP) | Tenant isolation, role reads, owner config writes |
| 3. RPC guards | `app.require_role(restaurant_id, roles)` at the top of every `SECURITY DEFINER` function, plus state checks | Role-specific state changes and money |
| 4. Constraints & triggers | Composite FKs, checks, unique partial indexes, immutability/no-delete triggers | Integrity even if a function has a bug |
| 5. Edge Function checks | JWT verification + role lookup + D-33 rule + Zod validation | Account administration |

### 4.1 Default privileges

Supabase grants broad privileges on new `public` tables to `anon`/`authenticated` by default. The first migration resets this:

```sql
alter default privileges in schema public revoke all on tables    from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
```

Every table/function migration then grants exactly what §5 and the RPC catalog list.

## 5. Row Level Security

### 5.1 Helper functions

```sql
create or replace function app.is_platform_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.platform_admins pa
    join public.user_profiles up on up.id = pa.user_id
    where pa.user_id = (select auth.uid()) and up.is_active
  );
$$;

create or replace function app.member_role(p_restaurant_id uuid)
returns public.membership_role language sql stable security definer set search_path = '' as $$
  select m.role
  from public.restaurant_memberships m
  join public.restaurants   r  on r.id  = m.restaurant_id
  join public.user_profiles up on up.id = m.user_id
  where m.restaurant_id = p_restaurant_id
    and m.user_id = (select auth.uid())
    and m.status = 'active'
    and r.status = 'active'
    and up.is_active;
$$;

create or replace function app.has_role(p_restaurant_id uuid, p_roles public.membership_role[])
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(app.member_role(p_restaurant_id) = any (p_roles), false);
$$;

grant execute on function app.is_platform_admin(), app.member_role(uuid),
  app.has_role(uuid, public.membership_role[]) to authenticated;
```

Performance notes: `(select auth.uid())` is evaluated once per statement (init-plan). The partial index `restaurant_memberships (user_id) where status = 'active'` makes the lookup a single index probe. Policies pass `restaurant_id` (the row's column), so Postgres caches results per distinct value within a statement.

### 5.2 Policy matrix

`S` = select, `I` = insert, `U` = update, `D` = delete. "RPC" = no direct policy; writes only through functions. "—" = no access.

| Table | Owner | Waiter | Chef | Platform admin | Notes |
|---|---|---|---|---|---|
| `restaurants` | S (own) | S (own) | S (own) | S, U (all) | Insert only via `admin_provision_restaurant` (service role). `menu_code` immutable |
| `restaurant_settings` | S, U (own) | S | S | S | |
| `restaurant_secrets` | — | — | — | — | Functions only |
| `user_profiles` | S (self + profiles sharing a restaurant where caller is owner), U self prefs | S self, U self prefs | S self, U self prefs | S (users holding an owner membership) | Self-update limited by column grants to `ui_language, numeral_style, theme, lite_mode, audio_assist`. Co-worker names come from `rpc get_member_directory` |
| `platform_admins` | — | — | — | S self | First row only via the one-time, service-role-only `bootstrap_platform_admin` (self-disabling, D-62); further admins by the database owner via SQL |
| `restaurant_memberships` | S (own restaurant), U (`short_address`, `role`) | S self | S self | S (owner memberships) | Inserts via Edge Functions. Status via `rpc set_membership_status`. Last-owner trigger |
| `menu_templates` | S | S | S | S | Migration-managed |
| `menu_categories`, `menu_items` | S, I, U | S | S | — | No delete (archive) |
| `restaurant_tables` | S, I, U | S | S | — | Deactivate guard trigger |
| `table_sessions` | S | S | — | — | RPC writes |
| `orders`, `order_items`, `order_status_events` | S | S | S | — | RPC/trigger writes |
| `order_item_adjustments` | S | S | — | — | RPC writes |
| `approval_grants` | — | — | — | — | Functions only |
| `bills`, `bill_items`, `payments`, `due_records` | S (all history) | S where `business_date >= app.current_business_date(restaurant_id) - 1` (D-34) | — | — | `bill_items` and `due_records` policies check via their bill |
| `direct_sales` | S | — | — | — | RPC writes |
| `subscription_records` | S (own) | — | — | S, I, U | |
| `system_settings` | S (`is_public`) | S (`is_public`) | S (`is_public`) | S, U | |
| `restaurant_counters`, `idempotency_keys` | — | — | — | — | Functions only |
| `notifications` | S, U(`read_at`) own | S, U(`read_at`) own | S, U(`read_at`) own | S, U own | `recipient_id = auth.uid()` |
| `push_subscriptions` | S, I, D own | S, I, D own | S, I, D own | own | `user_id = auth.uid()` |
| `audit_logs` | S where `restaurant_id` = own and `scope = 'tenant'` | — | — | S where `scope = 'platform'` | Insert by functions/triggers only |

`anon` has **no** table privileges. Example policies:

```sql
alter table public.orders enable row level security;
create policy orders_select on public.orders
  for select to authenticated
  using ( app.has_role(restaurant_id, '{owner,waiter,chef}') );

alter table public.payments enable row level security;
create policy payments_select_owner on public.payments
  for select to authenticated
  using ( app.has_role(restaurant_id, '{owner}') );
create policy payments_select_waiter_recent on public.payments
  for select to authenticated
  using ( app.has_role(restaurant_id, '{waiter}')
          and business_date >= app.current_business_date(restaurant_id) - 1 );

alter table public.menu_items enable row level security;
create policy menu_items_select on public.menu_items
  for select to authenticated using ( app.has_role(restaurant_id, '{owner,waiter,chef}') );
create policy menu_items_owner_insert on public.menu_items
  for insert to authenticated with check ( app.has_role(restaurant_id, '{owner}') );
create policy menu_items_owner_update on public.menu_items
  for update to authenticated
  using ( app.has_role(restaurant_id, '{owner}') )
  with check ( app.has_role(restaurant_id, '{owner}') );

grant select on public.orders, public.payments to authenticated;
grant select, insert, update on public.menu_items to authenticated;
-- no grant of insert/update/delete on orders/payments to anyone but function owners
```

`with check` on owner updates prevents moving a row to another restaurant. Composite FKs also block cross-tenant references.

## 6. Trusted server operations

### 6.1 RPC function template

```sql
create or replace function public.settle_bill(
  p_bill_id uuid, p_payments jsonb, p_due jsonb, p_idempotency_key uuid
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_replay jsonb;
  v_bill   public.bills;
  v_role   public.membership_role;
begin
  select restaurant_id into v_bill.restaurant_id from public.bills where id = p_bill_id;
  if not found then perform app.raise_error('BILL_NOT_FOUND'); end if;

  v_role := app.require_role(v_bill.restaurant_id, '{waiter,owner}');      -- 1. authorize
  v_replay := app.idempotency_begin(p_idempotency_key, 'settle_bill', v_bill.restaurant_id);
  if v_replay is not null then return v_replay; end if;                     -- 2. replay

  select * into v_bill from public.bills where id = p_bill_id for update;  -- 3. lock
  -- 4. validate state and input, 5. write rows, 6. recompute, 7. audit/notify
  -- ... (see DATABASE_DESIGN §9.5)

  return app.idempotency_finish(p_idempotency_key, jsonb_build_object('bill_id', v_bill.id));
end;
$$;

revoke all on function public.settle_bill(uuid, jsonb, jsonb, uuid) from public, anon;
grant execute on function public.settle_bill(uuid, jsonb, jsonb, uuid) to authenticated;
```

Mandatory checklist for every `SECURITY DEFINER` function:

- [ ] `set search_path = ''` and fully qualified identifiers
- [ ] Authorize first (`app.require_role` / `app.is_platform_admin`) using the restaurant of the **target row**, never a client-supplied restaurant id alone
- [ ] Idempotency for mutations
- [ ] Locks in the global order ([DATABASE_DESIGN §9.0](DATABASE_DESIGN.md#90-global-lock-order))
- [ ] Server-side prices/totals only. Client numbers are treated as requests (amounts) and validated
- [ ] Input size limits (array lengths, text lengths)
- [ ] Coded errors via `app.raise_error`. No data in error messages beyond what the caller may see
- [ ] `EXECUTE` revoked from `public, anon`. Granted to `authenticated` only if catalogued
- [ ] pgTAP tests: allowed role succeeds, each other role fails, cross-tenant fails, replay returns the same result

### 6.2 Edge Function template

```ts
// supabase/functions/staff-reset-password/index.ts (shape)
import { corsHeaders, preflight } from '../_shared/cors.ts';
import { getCaller } from '../_shared/caller.ts';          // verifies JWT with auth.getUser(jwt)
import { adminClient } from '../_shared/adminClient.ts';   // secret key from env, server only
import { ResetSchema } from '../_shared/schemas.ts';       // zod
import { fail, ok } from '../_shared/errors.ts';

Deno.serve(async (req) => {
  const pre = preflight(req); if (pre) return pre;         // origin allow-list
  const caller = await getCaller(req);                     // 401 if missing/invalid
  const input = ResetSchema.parse(await req.json());       // 400 on invalid

  const db = adminClient();
  // caller must be an active owner of input.restaurantId AND own all memberships of target (D-33),
  // or be a platform admin
  const { data: allowed } = await db.rpc('can_manage_account', {
    p_caller: caller.id, p_restaurant_id: input.restaurantId, p_target: input.userId });
  if (!allowed) return fail('CANNOT_MANAGE_SHARED_ACCOUNT', 403);

  const temp = input.password ?? generateTempPassword();
  await db.auth.admin.updateUserById(input.userId, { password: temp });
  await db.rpc('finish_password_reset', {                   // must_change flag, revoke sessions, audit
    p_actor: caller.id, p_target: input.userId, p_restaurant_id: input.restaurantId,
    p_must_change: input.mustChange });
  return ok({ temporaryPassword: temp });                  // shown once, never logged
});
```

Rules: the secret key is read from the function environment only. Responses never echo secrets except the one-time temporary password. Logs exclude passwords and phone numbers. CORS allows only configured origins. Functions run with JWT verification enabled, except `push-dispatch`, which is invoked by a database webhook with a shared secret header.

Service-role-only DB functions (`admin_provision_restaurant`, `can_manage_account`, `finish_password_reset`, `link_or_create_membership`, `app.revoke_user_sessions`) have `EXECUTE` granted only to `service_role`.

## 7. Storage security

```sql
-- menu-images: public read; owners write only under their restaurant prefix
create policy menu_images_owner_write on storage.objects for insert to authenticated
  with check ( bucket_id = 'menu-images'
               and app.has_role(((storage.foldername(name))[1])::uuid, '{owner}') );
create policy menu_images_owner_update on storage.objects for update to authenticated
  using ( bucket_id = 'menu-images'
          and app.has_role(((storage.foldername(name))[1])::uuid, '{owner}') );
create policy menu_images_owner_delete on storage.objects for delete to authenticated
  using ( bucket_id = 'menu-images'
          and app.has_role(((storage.foldername(name))[1])::uuid, '{owner}') );

-- staff-avatars: private; members of the restaurant read (signed URLs), owners write
create policy avatars_member_read on storage.objects for select to authenticated
  using ( bucket_id = 'staff-avatars'
          and app.has_role(((storage.foldername(name))[1])::uuid, '{owner,waiter,chef}') );
```

Bucket limits: allowed MIME `image/webp, image/jpeg, image/png` (**no SVG**, which can carry script), size ≤ 1 MB (menu) / 512 KB (avatars). The client re-encodes all images to WebP, which also strips EXIF/GPS metadata from camera photos.

## 8. Approval PIN (served corrections)

| Aspect | Design |
|---|---|
| Storage | `restaurant_secrets.approval_pin_hash = crypt(pin, gen_salt('bf', 10))`. The table has RLS with no policies |
| Format | 4–6 digits. Rejects trivial PINs (`0000`, `1234`, repeated digits) |
| Set / change | `rpc set_approval_pin` (owner only). Audited (`settings.approval_pin_set`, no PIN in the log) |
| Verification | `rpc verify_approval_pin` returns a result object (does not raise), so failed-attempt counters commit. 5 consecutive failures → 10-minute lock per restaurant |
| Grant | Success creates `approval_grants` row: single use, bound to the requesting waiter, expires in 10 minutes |
| Consumption | `app.consume_approval_grant` inside `create_bill` / `adjust_order_items`: same restaurant, `granted_to = caller`, unexpired, unused → marks used |
| Visibility | Served corrections notify owners in realtime and appear in the corrections report with `approval_method` |
| Policy switch | Owner may choose `reason_only`. The switch itself is audited |

## 9. Secrets management

| Secret | Location | Rotation |
|---|---|---|
| Publishable / anon key | Frontend env (public by design) | On compromise of RLS assumptions only |
| Secret / service-role key | Supabase Edge Function secrets (auto-injected), operator's local `.env.bootstrap.local` (gitignored, deleted after the one-time bootstrap) | Immediately on suspected leak (Supabase dashboard → API Keys: create a new secret key, delete the old one) |
| DB password, Supabase access token | GitHub Actions secrets (environment-protected) | Every 6 months / on staff change |
| Backup encryption key | GitHub Actions secret + operator's password manager | Yearly. Keep old keys to restore old backups |
| VAPID private key (phase 8) | Edge Function secret | On leak (re-subscribe clients) |

CI guard: a secret-scanning step (e.g. gitleaks) blocks commits containing keys. `.env*` files are gitignored except `.env.example`.

## 10. Client hardening

`public/_headers` (Cloudflare Pages):

```
/*
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(self), microphone=(), geolocation=(), payment=(), usb=()
  Cross-Origin-Opener-Policy: same-origin
  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://<project>.supabase.co; font-src 'self'; connect-src 'self' https://<project>.supabase.co wss://<project>.supabase.co; frame-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'; manifest-src 'self'; worker-src 'self'; object-src 'none'
```

- `style-src 'unsafe-inline'` is needed for animation inline styles. No inline scripts are allowed.
- `frame-ancestors 'self'` lets the owner preview the public menu in an in-app iframe and blocks third-party framing (clickjacking).
- All user-generated text (menu names/descriptions, notes, due reasons) is rendered as **text** (React escaping). There is no `dangerouslySetInnerHTML` anywhere (lint rule).
- No third-party scripts on the public menu. The staff app may load Sentry only when configured.
- Tokens: Supabase JS stores the session in `localStorage` (standard for SPAs). XSS prevention via CSP + escaping is therefore critical.

## 11. Input validation

| Layer | Validation |
|---|---|
| Browser | Zod schemas (shared): phone format, lengths, quantities 1–99, money ≥ 0 with 2 decimals, required reasons |
| Edge Functions | Same Zod schemas, plus normalization (phone → E.164) |
| RPCs | Re-validate everything relevant to integrity: array sizes (≤ 50 lines), quantities, enum values, amounts vs outstanding, text lengths, preset keys |
| Constraints | Final backstop (checks, FKs, uniques) |

## 12. Audit and monitoring

- `audit_logs` covers privileged and corrective actions plus configuration diffs ([DATABASE_DESIGN §6](DATABASE_DESIGN.md#6-audit-strategy-lean-by-design)). `scope = 'platform' | 'tenant'` decides visibility.
- Domain history (orders, items, status events, adjustments, bills, payments, dues) is immutable and itself auditable.
- Owners see the corrections report and receive realtime notifications for served corrections, voids, write-offs and new dues.
- Operator monitoring: Supabase Auth logs (failed logins), API error rates, Edge Function errors and the security advisor (RLS disabled, unindexed FKs, mutable search_path) checked before every release.

## 13. Threat model

| # | Threat | Actor | Impact | Mitigations |
|---|---|---|---|---|
| T1 | Reading another restaurant's data via the API | Malicious staff of tenant A | Severe | RLS on all tables. Helpers derive tenant from the row. pgTAP cross-tenant tests for every table/RPC. No anon table access |
| T2 | Writing into another tenant (e.g. order with B's menu item) | Malicious staff | Severe | RPCs load items by `id AND restaurant_id`. Composite FKs. `with check` on owner writes |
| T3 | Waiter collects full cash, records a lower bill | Waiter | High (most common fraud) | Served corrections require owner PIN (default). Every adjustment is attributed and reported. Original quantities preserved. Bills show `2 → 1` |
| T4 | Waiter deletes or edits payments | Waiter | High | No write grants on payments. Only owners void, with reason. Immutable columns. No deletes |
| T5 | Duplicate payments/orders from retries or double taps | Accidental | Medium | Idempotency keys, row locks, `amount <= outstanding` |
| T6 | Price tampering from the client | Malicious staff | High | Prices always snapshotted server-side from `menu_items` |
| T7 | Brute-forcing the approval PIN | Waiter | Medium | bcrypt hash unreadable. Server-side attempt counting. 10-min lock after 5 failures. Grants single-use and bound to the waiter |
| T8 | Stolen or lost staff phone | Thief | Medium | Owner deactivates the employee → immediate RLS block + session revocation. Waiters have a limited financial read window |
| T9 | Owner takes over an account used at another restaurant | Malicious owner | High | D-33 rule. Only the platform admin can manage shared accounts |
| T10 | Secret key leak | Operator error | Severe | Never in frontend/repo. Secret scanning. Rotation runbook |
| T11 | XSS via menu text or notes | Malicious owner/staff | High | React escaping, no raw HTML, strict CSP, no SVG uploads |
| T12 | Credential stuffing on login | External | Medium | Supabase rate limits, generic errors, no public sign-up, admin MFA |
| T13 | Public menu scraping / enumeration | External | Low | Only public data exposed. Random 7-char codes (~3.4 × 10¹⁰ space). Unknown code = generic page |
| T14 | Suspended restaurant keeps operating | Tenant | Medium | Restaurant status checked inside every RLS helper |
| T15 | Platform admin snooping on tenant finances | Insider | Medium (trust) | No RLS access to tenant financial tables (D-16). Dashboard break-glass is manual and documented |
| T16 | Data loss (free tier, operator mistake) | Accident | Severe | Nightly encrypted backups, quarterly restore drills, no-delete triggers, Pro upgrade path |
| T17 | Malicious file upload | Owner | Low | MIME allow-list, size limits, client re-encode, public bucket holds only images |

## 14. Privacy and data protection

| Data | Purpose | Visible to | Retention |
|---|---|---|---|
| Staff name, phone, short address, photo | Login, attribution, contact | Owner (full). Co-workers see name + photo only. Admin sees owners only | While the account exists. Deactivated accounts are kept for attribution. Photo removable on request |
| Owner name/phone, restaurant address | Account management, bills | Admin, restaurant members (address on bills) | Account lifetime + financial retention |
| Customer name/phone on dues (optional) | Collecting dues | Owner. Waiter (same/previous day) | With the due record. Can be cleared after settlement on owner request (phase 2 feature) |
| Financial records | Sales, accountability | Owner. Waiters limited window | Indefinite (business records) |

Practices: collect the minimum, never use phone numbers for marketing, no third-party trackers, PII-scrubbed error reporting, data export for a restaurant on request (operator-run SQL export). Track Bangladesh's evolving personal data protection legislation before scaling commercially and update this section and the terms of service accordingly.

## 15. Backup and recovery

| Item | Target |
|---|---|
| Backup | Nightly `pg_dump --format=custom` of `public`, `app`, `auth` (users), storage object list. Encrypted (age/GPG) and uploaded off-site. Retained 30 daily + 12 monthly |
| Images | Weekly sync of `menu-images` to off-site storage |
| RPO / RTO (free tier) | 24 h / 4 h. With Supabase Pro + PITR: minutes / 1–2 h |
| Restore drill | Quarterly, into the staging project. Checklist in `scripts/backup-restore.md` |

## 16. Incident playbooks

| Incident | Immediate steps |
|---|---|
| Staff phone lost | Owner: Staff → Deactivate (sessions revoked). Later: reset password and reactivate |
| Suspected waiter fraud | Owner: Corrections report + bill detail timelines. Change the approval PIN. Deactivate if needed. All evidence is immutable |
| Owner forgot password / PIN | Password: admin reset (W-13). PIN: owner sets a new PIN in settings (requires a logged-in owner session) |
| Secret key leaked | Rotate the key in the dashboard, redeploy Edge Functions, review Auth/API logs and audit_logs for the exposure window |
| Possible tenant data exposure | Freeze deploys, reproduce with pgTAP, hotfix the policy, review logs, notify affected restaurants |
| Accidental restaurant suspension | Admin restores. No data impact |
| Database corruption / loss | Restore the latest backup into a new project, repoint the env, verify with smoke tests, communicate the data gap |

## 17. Security test plan (pgTAP + Playwright)

1. RLS enabled on every `public` table (`select relname from pg_class where relrowsecurity = false …` returns none).
2. For each table: user of restaurant A cannot select/insert/update rows of restaurant B.
3. For each role × each RPC: allowed roles succeed, others get `FORBIDDEN`.
4. Suspended restaurant → all member reads return 0 rows and RPCs fail with `RESTAURANT_INACTIVE`.
5. Deactivated membership → same.
6. `anon` can call only `get_public_menu`. Every table select is denied.
7. Waiter cannot read payments older than the previous business day.
8. Direct `insert`/`update`/`delete` on financial tables fails for `authenticated`.
9. `delete` on history tables fails even for the table owner (trigger).
10. Served correction without a grant → `APPROVAL_REQUIRED`. With another waiter's grant → `APPROVAL_INVALID`. Grant reuse → `APPROVAL_INVALID`.
11. PIN lockout after 5 failures persists across calls.
12. Idempotent replay returns an identical response. Key reused by another user → `IDEMPOTENCY_KEY_REUSED`.
13. Concurrent `place_order` on the same available table → one open session (parallel connections test).
14. Concurrent `settle_bill` with different keys → the second gets `BILL_NOT_OPEN`.
15. E2E: built JS bundle contains no secret key pattern (CI grep).
