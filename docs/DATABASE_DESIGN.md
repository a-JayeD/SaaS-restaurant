# Database Design

> PostgreSQL (Supabase) schema for Restaurant OS: tables, constraints, indexes, triggers, helper functions and the transaction procedures that keep money correct.
> Diagrams: [DATABASE_ERD.md](DATABASE_ERD.md) · Access control: [SECURITY_MODEL.md](SECURITY_MODEL.md) · RPC signatures: [API_AND_REALTIME_DESIGN.md](API_AND_REALTIME_DESIGN.md)

---

## 1. Conventions

| Topic | Rule |
|---|---|
| Keys | `id uuid primary key default gen_random_uuid()`, except append-only logs (`bigint generated always as identity`) and 1:1 tables (PK = parent FK) |
| Tenancy | Every tenant table has `restaurant_id uuid not null`. Tenant parents declare `unique (id, restaurant_id)` and children reference `(parent_id, restaurant_id)` with a **composite FK** (D-41) |
| Timestamps | `timestamptz`, default `now()`. `created_at` on all, `updated_at` on mutable tables (trigger-maintained) |
| Actors | `*_by uuid references user_profiles(id)`: who did it. Never nullable for financial actions |
| Money | `numeric(12,2)`, `check (x >= 0)` unless noted. BDT |
| Quantities | `integer`, `check (1..99)` for ordered quantity |
| Business date | `business_date date not null` on orders, sessions, bills, payments, dues. Computed by `app.business_date()` at insert (D-13) |
| Soft deletion | `archived_at` / `is_active` / `status`. **No hard delete** on history tables (trigger + revoked grants, D-42) |
| Text limits | Enforced by `check (char_length(x) between a and b)` |
| Phones | E.164. Mobile: `^\+8801[3-9][0-9]{8}$`. Landline-capable contact: `^\+880[0-9]{6,11}$` |
| Naming | Tables plural snake_case. Enums singular. Indexes `ix_<table>_<cols>`, uniques `ux_…`, checks `ck_…` |
| JSON | Only for snapshots, presets, payloads and audit diffs. Never for data that is queried relationally |

## 2. Extensions and schemas

```sql
create extension if not exists pgcrypto;   -- gen_random_uuid(), crypt() for approval PIN
create extension if not exists pg_cron;    -- scheduled jobs (enable in Supabase dashboard)
create schema if not exists app;           -- NOT exposed through the Data API
grant usage on schema app to authenticated, anon;  -- needed so RLS policies can call app.* helpers
```

## 3. Enums

| Enum | Values |
|---|---|
| `restaurant_status` | `active`, `suspended`, `archived` |
| `membership_role` | `owner`, `waiter`, `chef` |
| `membership_status` | `active`, `inactive` |
| `table_session_status` | `open`, `closed` |
| `order_status` | `new`, `preparing`, `ready`, `picked_up`, `cancelled` |
| `adjustment_reason` | `not_consumed`, `wrong_entry`, `customer_cancelled`, `out_of_stock`, `quality_issue`, `other` |
| `adjustment_stage` | `before_kitchen` (order `new`), `in_kitchen` (`preparing`), `served` (`ready`/`picked_up`) |
| `approval_method` | `none`, `owner_pin` |
| `bill_source` | `table`, `direct` |
| `bill_status` | `open`, `paid`, `partially_paid`, `due`, `written_off`, `void` |
| `payment_kind` | `settlement`, `due_collection` |
| `payment_method` | `cash`, `bkash`, `nagad`, `rocket`, `card`, `bank`, `other` |
| `payment_status` | `valid`, `void` |
| `due_status` | `open`, `settled`, `written_off` |
| `notification_type` | `order_ready`, `order_changed`, `order_cancelled`, `served_correction`, `due_created`, `bill_voided` |
| `subscription_status` | `unpaid`, `partially_paid`, `paid`, `waived` |
| `ui_language` | `bn`, `en`, `bn_en` |
| `numeral_style` | `latin`, `bangla` |
| `served_correction_policy` | `owner_pin`, `reason_only` |

New enum values are added only via forward migrations (`alter type … add value`). Values are never removed.

## 4. Tables

Table groups:

1. Identity & tenancy: `restaurants`, `restaurant_settings`, `restaurant_secrets`, `user_profiles`, `platform_admins`, `restaurant_memberships`
2. Menu & floor: `menu_templates`, `menu_categories`, `menu_items`, `restaurant_tables`
3. Service: `table_sessions`, `orders`, `order_items`, `order_status_events`, `order_item_adjustments`, `approval_grants`
4. Money: `bills`, `bill_items`, `payments`, `due_records`, `direct_sales`
5. Platform & system: `subscription_records`, `system_settings`, `restaurant_counters`, `idempotency_keys`
6. Messaging & audit: `notifications`, `push_subscriptions`, `audit_logs`

---

### 4.1 Identity & tenancy

#### `restaurants`: the tenant (admin-managed legal/account record)

| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` | PK |
| name | text | no | | 2–120 chars |
| owner_name | text | no | | Contact person on record |
| owner_phone | text | no | | E.164 mobile |
| contact_phone | text | no | | E.164 (landline allowed) |
| address | text | no | | 5–300 chars |
| menu_code | text | no | `app.generate_menu_code()` | **Unique, immutable**. `^[a-hj-km-np-z2-9]{6,8}$` (no 0/1/l/o/i) (D-18) |
| monthly_fee | numeric(12,2) | no | 0 | ≥ 0 |
| account_created_on | date | no | today (Asia/Dhaka) | Editable for back-dating (FR-ADM-01) |
| status | restaurant_status | no | `'active'` | |
| status_reason | text | yes | | Required by RPC when not active |
| status_changed_at | timestamptz | yes | | |
| status_changed_by | uuid | yes | | FK `user_profiles` |
| timezone | text | no | `'Asia/Dhaka'` | Validated against `pg_timezone_names` by trigger |
| created_at / updated_at | timestamptz | no | `now()` | |
| created_by | uuid | yes | | FK `user_profiles` (platform admin) |

Constraints & indexes: `ux_restaurants_menu_code (menu_code)`, `ix_restaurants_status (status)`, `ix_restaurants_name_trgm` (optional `pg_trgm` for admin search).

#### `restaurant_settings`: owner-editable configuration and branding (1:1)

| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| restaurant_id | uuid | no | | PK, FK `restaurants` |
| display_name_bn / display_name_en | text | yes | | Public/menu display. Falls back to `restaurants.name` |
| tagline_bn / tagline_en | text | yes | | ≤ 120 |
| logo_path / cover_path | text | yes | | Storage paths in `menu-images` |
| menu_template_key | text | no | `'modern_cards'` | FK `menu_templates(key)` |
| default_ui_language | ui_language | no | `'bn_en'` | |
| numeral_style | numeral_style | no | `'latin'` | Restaurant default |
| business_day_start_hour | smallint | no | 4 | 0–23 |
| vat_percent | numeric(5,2) | no | 0 | 0–30 (D-15) |
| service_charge_percent | numeric(5,2) | no | 0 | 0–30 |
| served_correction_policy | served_correction_policy | no | `'owner_pin'` | (D-08) |
| kitchen_late_minutes | smallint | no | 15 | 5–120 |
| customization_presets | jsonb | no | seed list (§11) | Array of `{key, bn, en}`, ≤ 30 entries (D-32) |
| receipt_footer_bn / receipt_footer_en | text | yes | | ≤ 200 |
| show_unavailable_on_public_menu | boolean | no | true | |
| updated_at | timestamptz | no | `now()` | |
| updated_by | uuid | yes | | |

#### `restaurant_secrets`: never readable by any client role

| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| restaurant_id | uuid | no | | PK, FK `restaurants` |
| approval_pin_hash | text | yes | | `crypt(pin, gen_salt('bf', 10))`. Null = PIN not set |
| pin_set_at / pin_set_by | timestamptz / uuid | yes | | |
| pin_failed_attempts | smallint | no | 0 | Reset on success |
| pin_locked_until | timestamptz | yes | | Set for 10 min after 5 consecutive failures |

RLS enabled with **no policies**. Accessed only inside `SECURITY DEFINER` functions.

#### `user_profiles`: one row per person (1:1 with `auth.users`)

| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | no | | PK, FK `auth.users(id)` (no cascade, so history protects the user) |
| full_name | text | no | | 2–80 |
| phone | text | no | | **Unique**, E.164 mobile. Login identifier source (D-01) |
| avatar_path | text | yes | | `staff-avatars` path |
| ui_language | ui_language | yes | | Null → restaurant default |
| numeral_style | numeral_style | yes | | Null → restaurant default |
| theme | text | no | `'system'` | `system`/`light`/`dark` |
| lite_mode | text | no | `'auto'` | `auto`/`on`/`off` (D-20) |
| audio_assist | boolean | no | false | |
| must_change_password | boolean | no | false | (D-02) |
| is_active | boolean | no | true | Global kill switch (platform admin) |
| last_seen_at | timestamptz | yes | | Updated by `get_my_context` at most every 5 min |
| created_at / updated_at | timestamptz | no | `now()` | |
| created_by | uuid | yes | | |

Indexes: `ux_user_profiles_phone (phone)`.

#### `platform_admins`

| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| user_id | uuid | no | | PK, FK `user_profiles` |
| note | text | yes | | |
| created_at | timestamptz | no | `now()` | |
| created_by | uuid | yes | | Null for the bootstrap admin |

Writes only via migration/bootstrap script (service role). No client write policies.

#### `restaurant_memberships`: a person's role in a restaurant

| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | no | | PK |
| restaurant_id | uuid | no | | FK `restaurants` |
| user_id | uuid | no | | FK `user_profiles` |
| role | membership_role | no | | (D-37) |
| status | membership_status | no | `'active'` | |
| short_address | text | yes | | ≤ 120, restaurant-specific HR info |
| joined_on | date | no | today (restaurant tz) | |
| status_changed_at / status_changed_by / status_reason | | yes | | |
| created_at / updated_at / created_by | | | | |

Constraints & indexes: `ux_memberships_restaurant_user (restaurant_id, user_id)`, `ux_memberships_id_restaurant (id, restaurant_id)`, `ix_memberships_user_active (user_id) where status = 'active'` (used by every RLS check), `ix_memberships_restaurant_role (restaurant_id, role) where status = 'active'` (notification fan-out).

---

### 4.2 Menu & floor

#### `menu_templates`: registry of the 5 coded templates

| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| key | text | no | | PK: `classic`, `modern_cards`, `minimal`, `premium_dark`, `bengali_heritage` |
| name_bn / name_en | text | no | | |
| description_bn / description_en | text | yes | | |
| preview_image_path | text | yes | | Static asset path |
| is_active | boolean | no | true | |
| sort_order | smallint | no | 0 | |
| default_config | jsonb | no | `'{}'` | Template-level options (e.g. show images) |

Seeded by migration. Readable by all authenticated users. Rendering code lives in the frontend.

#### `menu_categories`

| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | no | | PK |
| restaurant_id | uuid | no | | FK |
| name_bn / name_en | text | yes | | `ck_menu_categories_name`: at least one non-empty |
| sort_order | integer | no | 0 | |
| is_visible | boolean | no | true | Hidden from waiter & public menu when false |
| archived_at / archived_by | timestamptz / uuid | yes | | Soft delete |
| created_at / updated_at / created_by | | | | |

Indexes: `ux_menu_categories_id_restaurant (id, restaurant_id)`, `ix_menu_categories_restaurant_sort (restaurant_id, sort_order) where archived_at is null`.

#### `menu_items`

| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | no | | PK |
| restaurant_id | uuid | no | | |
| category_id | uuid | no | | Composite FK `(category_id, restaurant_id) → menu_categories(id, restaurant_id)` |
| name_bn / name_en | text | yes | | At least one non-empty. ≤ 80 each |
| description_bn / description_en | text | yes | | ≤ 500. Rendered as plain text only |
| price | numeric(12,2) | no | | 0 ≤ price < 1,000,000 |
| image_path / image_thumb_path | text | yes | | 960 px / 320 px WebP |
| is_available | boolean | no | true | |
| sort_order | integer | no | 0 | |
| archived_at / archived_by | | yes | | |
| created_at / updated_at / created_by | | | | |

Indexes: `ux_menu_items_id_restaurant`, `ix_menu_items_category_sort (category_id, sort_order) where archived_at is null`, `ix_menu_items_restaurant (restaurant_id) where archived_at is null`.

#### `restaurant_tables`

| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | no | | PK |
| restaurant_id | uuid | no | | |
| label | text | no | | 1–20 chars (`04`, `VIP-1`) |
| sort_order | integer | no | 0 | |
| is_active | boolean | no | true | Cannot become false while a session is open (trigger) |
| created_at / updated_at / created_by | | | | |

Indexes: `ux_tables_id_restaurant`, `ux_tables_active_label (restaurant_id, lower(label)) where is_active`.

---

### 4.3 Service (sessions & orders)

#### `table_sessions`

| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | no | | PK |
| restaurant_id | uuid | no | | |
| table_id | uuid | no | | Composite FK → `restaurant_tables` |
| status | table_session_status | no | `'open'` | |
| opened_at | timestamptz | no | `now()` | |
| opened_by | uuid | no | | First order's waiter |
| closed_at / closed_by | | yes | | `ck`: `(status = 'closed') = (closed_at is not null)` |
| business_date | date | no | | Of `opened_at` |

Indexes: `ux_sessions_one_open_per_table (table_id) where status = 'open'` (**race backstop**), `ux_sessions_id_restaurant`, `ix_sessions_restaurant_open (restaurant_id) where status = 'open'`, `ix_sessions_restaurant_date (restaurant_id, business_date)`.

#### `orders`: one kitchen ticket

| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | no | | PK |
| restaurant_id | uuid | no | | |
| session_id | uuid | no | | Composite FK → `table_sessions` |
| table_id | uuid | no | | Composite FK → `restaurant_tables` (denormalized for kitchen) |
| order_no | integer | no | | Daily number per business date (D-28) |
| business_date | date | no | | |
| status | order_status | no | `'new'` | |
| note | text | yes | | ≤ 300 |
| subtotal | numeric(12,2) | no | 0 | Σ current `order_items.line_total` (trigger-maintained) |
| created_by | uuid | no | | **Order creator** (attribution) |
| created_at | timestamptz | no | `now()` | |
| preparing_at / preparing_by | | yes | | |
| ready_at / ready_by | | yes | | |
| picked_up_at / picked_up_by | | yes | | **Picker** (attribution) |
| cancelled_at | timestamptz | yes | | |
| last_status_change_at / last_status_change_by | | yes | | Used for the undo window |
| kitchen_changed_at | timestamptz | yes | | Last adjustment while `new`/`preparing` |
| bill_id | uuid | yes | | Composite FK → `bills`. Null = unbilled (D-07) |

Constraints & indexes:
- `ux_orders_daily_no (restaurant_id, business_date, order_no)`, `ux_orders_id_restaurant`
- `ix_orders_kitchen (restaurant_id, status, created_at) where status in ('new','preparing','ready')`
- `ix_orders_session (session_id)`, `ix_orders_unbilled (session_id) where bill_id is null and status <> 'cancelled'`
- `ix_orders_creator_date (restaurant_id, business_date, created_by)`
- `ck_orders_picked`: `status <> 'picked_up' or picked_up_by is not null`

#### `order_items`: price snapshot lines

| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | no | | PK |
| restaurant_id | uuid | no | | |
| order_id | uuid | no | | Composite FK → `orders` |
| menu_item_id | uuid | no | | Composite FK → `menu_items` (items are never hard-deleted) |
| item_name_bn / item_name_en | text | yes | | **Snapshot** at order time |
| unit_price | numeric(12,2) | no | | **Snapshot**, server-looked-up (never from client) |
| ordered_quantity | integer | no | | 1–99, immutable |
| quantity | integer | no | | Current effective quantity. `0 <= quantity <= ordered_quantity` |
| customizations | jsonb | no | `'[]'` | Snapshot `[{key, bn, en}]` |
| note | text | yes | | ≤ 140 |
| line_total | numeric(12,2) | | | `generated always as (unit_price * quantity) stored` |
| changed_at | timestamptz | yes | | Last adjustment (kitchen "Changed" badge) |
| sort_order | smallint | no | 0 | |
| created_at | timestamptz | no | `now()` | |

Immutable columns (trigger): `menu_item_id`, names, `unit_price`, `ordered_quantity`, `customizations`, `note`. Only `quantity` and `changed_at` may change, and only through `app.apply_adjustments`.

Indexes: `ux_order_items_id_restaurant`, `ix_order_items_order (order_id)`.

#### `order_status_events`: append-only kitchen timeline

| Column | Type | Null | Notes |
|---|---|---|---|
| id | bigint identity | no | PK |
| restaurant_id | uuid | no | |
| order_id | uuid | no | Composite FK → `orders` |
| from_status | order_status | yes | Null for creation |
| to_status | order_status | no | |
| actor_id | uuid | no | |
| is_undo | boolean | no | default false |
| created_at | timestamptz | no | |

Written by trigger on `orders` insert/status update. No updates/deletes. Index `(order_id, created_at)`.

#### `order_item_adjustments`: every quantity reduction

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK |
| restaurant_id | uuid | no | |
| order_id | uuid | no | Composite FK |
| order_item_id | uuid | no | Composite FK |
| previous_quantity | integer | no | |
| new_quantity | integer | no | `ck`: `new_quantity >= 0 and new_quantity < previous_quantity` (D-09) |
| reason | adjustment_reason | no | |
| reason_note | text | yes | `ck`: required (≥ 3 chars) when `reason = 'other'` |
| stage | adjustment_stage | no | Derived from order status at the time |
| order_status_at_time | order_status | no | |
| context | text | no | `order_edit` or `billing` |
| bill_id | uuid | yes | Set when made inside `create_bill` |
| approval_method | approval_method | no | `none` / `owner_pin` |
| approval_grant_id | uuid | yes | FK `approval_grants`. `ck`: required when `approval_method = 'owner_pin'` |
| adjusted_by | uuid | no | |
| created_at | timestamptz | no | |

Indexes: `(order_item_id, created_at)`, `(restaurant_id, created_at) where stage = 'served'` (corrections report).

#### `approval_grants`: single-use owner-PIN approvals (D-08)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK |
| restaurant_id | uuid | no | |
| purpose | text | no | `served_correction` |
| granted_to | uuid | no | The waiter who requested it |
| created_at | timestamptz | no | |
| expires_at | timestamptz | no | `created_at + 10 minutes` |
| used_at | timestamptz | yes | Set when consumed. Single use |
| used_for | text | yes | e.g. `create_bill:<bill_id>` |

No client policies. Purged after 1 day by cron.

---

### 4.4 Money

#### `bills`

| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | no | | PK |
| restaurant_id | uuid | no | | |
| bill_no | bigint | no | | Continuous per restaurant (D-28) |
| source | bill_source | no | | `table` or `direct` (D-35) |
| session_id | uuid | yes | | Composite FK → `table_sessions` |
| table_id | uuid | yes | | Composite FK → `restaurant_tables` |
| table_label_snapshot | text | yes | | (D-38) |
| header_snapshot | jsonb | no | | `{name, address, contact_phone, logo_path, footer_bn, footer_en}` |
| subtotal | numeric(12,2) | no | | Σ `bill_items.line_total` |
| vat_percent / vat_amount | numeric | no | 0 | Snapshot of the setting |
| service_charge_percent / service_charge_amount | numeric | no | 0 | |
| rounding_adjustment | numeric(12,2) | no | 0 | May be negative |
| total_amount | numeric(12,2) | no | | |
| paid_amount | numeric(12,2) | no | 0 | Σ valid payments |
| written_off_amount | numeric(12,2) | no | 0 | |
| due_amount | numeric(12,2) | no | | `ck_bills_balance`: `due_amount = total_amount - paid_amount - written_off_amount` and `due_amount >= 0` |
| status | bill_status | no | `'open'` | Recomputed by `app.recompute_bill_status` |
| business_date | date | no | | Of creation |
| created_by | uuid | no | | Bill generator |
| created_at / updated_at | timestamptz | no | | |
| settled_at / settled_by | | yes | | First settlement |
| voided_at / voided_by / void_reason | | yes | | `ck`: `(status = 'void') = (voided_at is not null)`. `ck`: void ⇒ `paid_amount = 0` |

Other checks: `ck_bills_source`: `(source = 'table') = (session_id is not null and table_id is not null)`.
Indexes: `ux_bills_no (restaurant_id, bill_no)`, `ux_bills_id_restaurant`, `ix_bills_restaurant_date (restaurant_id, business_date)`, `ix_bills_session (session_id)`, `ix_bills_open (restaurant_id) where status = 'open'`.
Immutable after insert (trigger): everything except `paid_amount`, `written_off_amount`, `due_amount`, `status`, `settled_*`, `voided_*`, `updated_at`.

#### `bill_items`: what was billed

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK |
| restaurant_id | uuid | no | |
| bill_id | uuid | no | Composite FK |
| order_id / order_item_id | uuid | yes | Composite FKs. Null for direct-sale lines |
| menu_item_id | uuid | yes | Null for "amount only" direct sales |
| item_name_bn / item_name_en | text | yes | Snapshot. Direct "amount only" puts the description here |
| unit_price | numeric(12,2) | no | |
| ordered_quantity | integer | no | Original quantity (for display `2 → 1`) |
| billed_quantity | integer | no | `0 <= billed_quantity <= ordered_quantity`. 0 = removed line, kept for transparency |
| line_total | numeric(12,2) | | Generated `unit_price * billed_quantity` |
| customizations | jsonb | no | Snapshot |
| sort_order | smallint | no | |

Unique: `ux_bill_items_bill_order_item (bill_id, order_item_id) where order_item_id is not null`. Fully immutable.

#### `payments`

| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | no | | PK |
| restaurant_id | uuid | no | | |
| bill_id | uuid | no | | Composite FK |
| kind | payment_kind | no | | `settlement` / `due_collection` |
| amount | numeric(12,2) | no | | `> 0`. Amount applied to the bill |
| method | payment_method | no | | |
| amount_tendered | numeric(12,2) | yes | | Cash given |
| change_given | numeric(12,2) | yes | | `ck`: `amount_tendered is null or change_given = amount_tendered - amount` and `amount_tendered >= amount` |
| reference | text | yes | | bKash/Nagad TrxID, ≤ 40 |
| remaining_due_after | numeric(12,2) | no | | Snapshot (FR-PAY-05) |
| status | payment_status | no | `'valid'` | |
| collected_by | uuid | no | | **Collector** (attribution) |
| collected_at | timestamptz | no | `now()` | |
| business_date | date | no | | Of `collected_at` |
| voided_at / voided_by / void_reason | | yes | | `ck`: `(status = 'void') = (voided_at is not null and void_reason is not null)` |

Indexes: `ix_payments_bill (bill_id)`, `ix_payments_collector_date (restaurant_id, business_date, collected_by) where status = 'valid'`, `ix_payments_restaurant_date (restaurant_id, business_date)`.
Immutable except void columns + status.

#### `due_records`

| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | no | | PK |
| restaurant_id | uuid | no | | |
| bill_id | uuid | no | | **Unique**. Composite FK. One due record per bill, ever |
| original_amount | numeric(12,2) | no | | `> 0` |
| outstanding_amount | numeric(12,2) | no | | `0 <= outstanding <= original` |
| reason | text | no | | 3–200 chars (FR-OWN-DUE-01) |
| note | text | yes | | |
| customer_name | text | yes | | ≤ 80 |
| customer_phone | text | yes | | E.164 mobile |
| status | due_status | no | `'open'` | |
| business_date | date | no | | Of creation |
| created_by / created_at | | no | | |
| settled_at | timestamptz | yes | | |
| written_off_at / written_off_by / write_off_reason | | yes | | `ck`: consistent with status |
| updated_at | timestamptz | no | | |

Indexes: `ux_due_records_bill (bill_id)`, `ix_due_records_open (restaurant_id, created_at) where status = 'open'`.

#### `direct_sales`

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK |
| restaurant_id | uuid | no | |
| bill_id | uuid | no | Unique, composite FK → `bills` (source must be `direct`, checked in RPC) |
| description | text | yes | ≤ 200 |
| customer_name | text | yes | ≤ 80 |
| sold_at | timestamptz | no | Default now, editable within the current business day |
| recorded_by | uuid | no | Owner |
| created_at | timestamptz | no | |

---

### 4.5 Platform & system

#### `subscription_records`: monthly fee ledger (manual)

| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | no | | PK |
| restaurant_id | uuid | no | | FK |
| period_month | date | no | | First day of month. `ck`: `extract(day from period_month) = 1` |
| amount_due | numeric(12,2) | no | | Snapshot of `monthly_fee` at generation |
| amount_paid | numeric(12,2) | no | 0 | `0 <= amount_paid <= amount_due` |
| status | subscription_status | no | `'unpaid'` | Derived on write (waived is manual) |
| paid_on | date | yes | | |
| method | payment_method | yes | | |
| note | text | yes | | |
| recorded_by | uuid | yes | | |
| created_at / updated_at | | | | |

Unique `(restaurant_id, period_month)`. Audited on every change.

#### `system_settings`: platform key/value

| Column | Type | Notes |
|---|---|---|
| key | text | PK: `support_phone`, `default_monthly_fee`, `maintenance_banner`, `min_app_version` |
| value | jsonb | |
| is_public | boolean | Default false. True = readable by all authenticated users (e.g. `support_phone`) |
| description | text | |
| updated_at / updated_by | | |

Authenticated users can read rows with `is_public = true`. Platform admins read and write all rows.

#### `restaurant_counters`: gapless numbering

| Column | Type | Notes |
|---|---|---|
| restaurant_id | uuid | |
| counter_key | text | `order_no` or `bill_no` |
| scope_date | date | Business date for `order_no`. `'1970-01-01'` for `bill_no` |
| value | bigint | Last issued |

PK `(restaurant_id, counter_key, scope_date)`. Incremented only by `app.next_counter()` inside the same transaction as the insert. A rollback also rolls back the number, so numbers are gapless.

#### `idempotency_keys`

| Column | Type | Notes |
|---|---|---|
| key | uuid | PK (client-generated v4) |
| user_id | uuid | Caller. Mismatch → `IDEMPOTENCY_KEY_REUSED` |
| operation | text | RPC name. Mismatch → `IDEMPOTENCY_KEY_REUSED` |
| restaurant_id | uuid | |
| response | jsonb | Stored result returned on replay |
| created_at | timestamptz | Purged after 7 days |

---

### 4.6 Messaging & audit

#### `notifications`: per-recipient fan-out (D-25)

| Column | Type | Null | Notes |
|---|---|---|---|
| id | uuid | no | PK |
| restaurant_id | uuid | no | |
| recipient_id | uuid | no | FK `user_profiles` |
| type | notification_type | no | |
| order_id / bill_id | uuid | yes | |
| payload | jsonb | no | Render data: `{order_no, table_label, items:[{name_bn,name_en,qty}], created_by_name, picked_up_by_name, amount}` |
| created_at | timestamptz | no | |
| read_at | timestamptz | yes | Recipient may update this column only |
| resolved_at | timestamptz | yes | Set by trigger when no longer actionable |

Indexes: `ix_notifications_inbox (recipient_id, created_at desc) where resolved_at is null`, `ix_notifications_order (order_id) where resolved_at is null`. Purged 30 days after read/resolve.

#### `push_subscriptions` (phase 8)

| Column | Type | Notes |
|---|---|---|
| id | uuid | PK |
| user_id | uuid | FK. The user manages their own rows |
| endpoint | text | Unique |
| p256dh / auth | text | Web Push keys |
| user_agent | text | |
| created_at / last_success_at | timestamptz | |
| failure_count | smallint | Row deleted after 410/404 or 5 failures |

#### `audit_logs`: append-only

| Column | Type | Null | Notes |
|---|---|---|---|
| id | bigint identity | no | PK |
| restaurant_id | uuid | yes | Null for platform-level actions |
| scope | text | no | `platform` (restaurant lifecycle, owner accounts, fees: visible to platform admin) or `tenant` (visible to the restaurant's owners) |
| actor_id | uuid | yes | Null for system/cron |
| action | text | no | Dotted verb, e.g. `restaurant.status_change`, `staff.password_reset`, `bill.void`, `payment.void`, `due.write_off`, `menu_item.price_change`, `settings.approval_pin_set` |
| entity_table / entity_id | text / uuid | yes | |
| old_data / new_data | jsonb | yes | **Changed columns only** (diff), never secrets |
| metadata | jsonb | yes | Reason, IP-less context, request id |
| created_at | timestamptz | no | |

Indexes: `(restaurant_id, created_at desc)`, `(entity_table, entity_id)`, `(action, created_at desc)`. `UPDATE` and `DELETE` are blocked by trigger for everyone.

## 5. Index strategy summary

| Access pattern | Index |
|---|---|
| Every RLS check (caller's active memberships) | `restaurant_memberships (user_id) where status='active'` + PK lookups on `restaurants` |
| Waiter table overview | `table_sessions (restaurant_id) where status='open'`, `orders (session_id)` |
| Kitchen board | `orders (restaurant_id, status, created_at) where status in (...)` |
| Unbilled orders / close guards | `orders (session_id) where bill_id is null and status <> 'cancelled'` |
| Dashboard & reports by day | `(restaurant_id, business_date)` on orders, bills, payments |
| Collections by collector | `payments (restaurant_id, business_date, collected_by) where status='valid'` |
| Open dues | `due_records (restaurant_id, created_at) where status='open'` |
| Notification inbox | `notifications (recipient_id, created_at desc) where resolved_at is null` |

All foreign key columns not covered by a composite index get their own index (Supabase linter `unindexed_foreign_keys` must be clean).

## 6. Audit strategy (lean by design)

Domain tables already form an audit trail: orders/items are immutable snapshots, `order_status_events` and `order_item_adjustments` are append-only, and payments/bills are voided rather than edited. `audit_logs` therefore records **only**:

1. **Privileged and corrective actions**, written explicitly by RPCs/Edge Functions: restaurant create/status change, owner/staff create, password resets, membership status/role changes, approval PIN set, bill void, payment void, due write-off, direct sale, served corrections (summary row), fee record changes.
2. **Configuration diffs**, written by a generic trigger with changed columns only, on `restaurants`, `restaurant_settings`, `restaurant_tables`, `menu_categories`, `menu_items` (only `price`, `is_available`, `archived_at`, names), `system_settings`, `platform_admins`.

This keeps audit volume small (§12) while making every financial decision traceable.

## 7. Triggers

| Trigger function | Tables / timing | Purpose |
|---|---|---|
| `app.tg_set_updated_at` | BEFORE UPDATE on mutable tables | `updated_at = now()` |
| `app.tg_prevent_delete` | BEFORE DELETE on restaurants, user_profiles, restaurant_memberships, restaurant_tables, menu_categories, menu_items, table_sessions, orders, order_items, order_status_events, order_item_adjustments, bills, bill_items, payments, due_records, direct_sales, subscription_records, audit_logs | Raise `HISTORY_IS_IMMUTABLE` (D-42) |
| `app.tg_prevent_update` | BEFORE UPDATE on order_status_events, order_item_adjustments, bill_items, audit_logs | Append-only |
| `app.tg_guard_immutable_columns` | BEFORE UPDATE on restaurants (`menu_code`), order_items (snapshot cols), bills (snapshot/total cols), payments (all but void cols) | Raise `IMMUTABLE_FIELD` |
| `app.tg_order_events` | AFTER INSERT / AFTER UPDATE OF status on orders | Insert `order_status_events` (actor = `last_status_change_by` or `created_by`, `is_undo` from a session GUC set by `revert_order_status`) |
| `app.tg_order_notifications` | AFTER UPDATE OF status on orders | → `ready`: insert `order_ready` notification for each active waiter. Leaving `ready`: set `resolved_at` on that order's open `order_ready` notifications |
| `app.tg_order_subtotal` | AFTER INSERT / UPDATE OF quantity on order_items | Recompute `orders.subtotal` |
| `app.tg_table_deactivate_guard` | BEFORE UPDATE OF is_active on restaurant_tables | Block deactivation with an open session (`TABLE_OCCUPIED`) |
| `app.tg_last_owner_guard` | BEFORE UPDATE OF status, role on restaurant_memberships | Block removing the last active owner (`LAST_OWNER`) |
| `app.tg_audit_config` | AFTER INSERT/UPDATE on configuration tables (§6.2) | Diff audit rows |
| `app.tg_validate_timezone` | BEFORE INSERT/UPDATE OF timezone on restaurants | Must exist in `pg_timezone_names` |

## 8. Helper functions (`app` schema)

All are `SECURITY DEFINER`, `SET search_path = ''`, fully qualified names, with `EXECUTE` granted only where policies need them.

| Function | Returns | Purpose |
|---|---|---|
| `app.is_platform_admin()` | boolean | Caller in `platform_admins` and profile active |
| `app.member_role(restaurant_id)` | membership_role | Caller's role if membership active, restaurant `active` and profile active. Else null |
| `app.has_role(restaurant_id, roles membership_role[])` | boolean | Policy helper |
| `app.require_role(restaurant_id, roles[])` | membership_role | RPC guard. Raises `RESTAURANT_INACTIVE` or `FORBIDDEN` |
| `app.shares_restaurant_with(user_id)` | boolean | Caller and user have active memberships in a common restaurant |
| `app.owns_all_memberships_of(user_id)` | boolean | D-33 rule for owner-initiated account changes |
| `app.business_date(restaurant_id, ts)` | date | (D-13) |
| `app.current_business_date(restaurant_id)` | date | `app.business_date(restaurant_id, now())` |
| `app.next_counter(restaurant_id, key, scope_date)` | bigint | `insert … on conflict do update set value = value + 1 returning value` |
| `app.idempotency_begin(key, operation, restaurant_id)` | jsonb | Returns stored response on replay, null on first call (§9.1) |
| `app.idempotency_finish(key, response)` | jsonb | Stores and returns response |
| `app.raise_error(code text, detail jsonb default null)` | void | `raise exception using message = code, detail = detail::text, errcode = 'P0001'` |
| `app.audit(action, restaurant_id, entity_table, entity_id, old, new, metadata)` | void | Insert audit row (actor = `auth.uid()`) |
| `app.generate_menu_code()` | text | 7 random chars from the unambiguous alphabet, retried on collision |
| `app.apply_adjustments(order rows, adjustments jsonb, grant_id, context, bill_id)` | void | Shared by `adjust_order_items` and `create_bill` (§9.3) |
| `app.consume_approval_grant(grant_id, restaurant_id)` | void | Validates owner/expiry/unused and marks used |
| `app.recompute_bill_status(bill_id)` | bill_status | Applies the status table in [USER_WORKFLOWS §0.3](USER_WORKFLOWS.md#03-bill-and-payment-lifecycle) |
| `app.compute_bill_totals(restaurant_id, subtotal)` | record | VAT, service charge, rounding, total (§10) |

## 9. Transaction procedures

### 9.0 Global lock order

To avoid deadlocks, every RPC acquires row locks in this order and locks multiple rows of the same table in ascending `id` order:

```
restaurant_tables → table_sessions → orders → order_items → bills → due_records → payments → restaurant_counters
```

`restaurant_secrets` is only locked by `verify_approval_pin`, which runs in its own transaction.

> **Order of the first steps.** For brevity the pseudo-code below lists `idempotency_begin` first. Real implementations first resolve the target row's `restaurant_id` (unlocked read) and call `app.require_role`, and only then call `idempotency_begin` (see the template in [SECURITY_MODEL.md §6.1](SECURITY_MODEL.md#61-rpc-function-template)). This way an unauthorized caller can never replay or probe another user's key.

### 9.1 Idempotency pattern (every mutating RPC)

```sql
-- inside app.idempotency_begin(p_key, p_operation, p_restaurant_id)
insert into public.idempotency_keys (key, user_id, operation, restaurant_id)
values (p_key, auth.uid(), p_operation, p_restaurant_id)
on conflict (key) do nothing;
if not found then
  -- duplicate: a concurrent first call blocks us on the unique index until it commits
  select * into v_row from public.idempotency_keys where key = p_key;
  if v_row.user_id <> auth.uid() or v_row.operation <> p_operation then
    perform app.raise_error('IDEMPOTENCY_KEY_REUSED');
  end if;
  return v_row.response;          -- replay the original result
end if;
return null;                      -- first call: proceed
```

If the first call fails, its transaction rolls back including the key row, so a retry executes normally. The client generates the key when the user **starts** an action (opens the review/payment screen) and reuses it for every retry of that action.

### 9.2 `place_order`

```
idempotency_begin
require_role(restaurant, {waiter})
lock restaurant_tables row FOR UPDATE; must be active          → TABLE_INACTIVE
select open session for table FOR UPDATE
  if none: insert table_sessions(status open, opened_by = caller, business_date)
validate items payload: 1..50 lines, qty 1..99
select menu_items where id = any(ids) and restaurant_id = r
  each must exist, not archived, category visible+not archived  → ITEM_NOT_FOUND
  each must be is_available                                     → ITEM_UNAVAILABLE {ids}
validate customization keys ⊂ restaurant presets (labels snapshotted from settings)
order_no := next_counter(r, 'order_no', business_date)
insert orders(status new, created_by = caller, last_status_change_by = caller)
insert order_items with snapshots (unit_price from menu_items, never payload)
-- triggers: order_status_events(null→new), orders.subtotal
idempotency_finish({order_id, order_no, session_id, table_label})
```

### 9.3 Adjustments (`app.apply_adjustments`, used by `adjust_order_items` and `create_bill`)

```
for each adjustment {order_item_id, new_quantity, reason, note} (sorted by order id, item id):
  order + item already locked by caller (FOR UPDATE)
  order.bill_id must be null                                    → ORDER_ALREADY_BILLED
  order.status <> cancelled                                     → ORDER_CANCELLED
  0 <= new_quantity < item.quantity                             → ADJUSTMENT_INVALID
  reason present; note when reason = other                      → ADJUSTMENT_REASON_REQUIRED
  stage := case order.status when new → before_kitchen
                             when preparing → in_kitchen
                             else served end
  if stage = served:
     policy := restaurant_settings.served_correction_policy
     if policy = owner_pin:
        grant required                                          → APPROVAL_REQUIRED
        consume_approval_grant(grant, r)   (granted_to = caller, unexpired, unused)
                                                                → APPROVAL_INVALID
  insert order_item_adjustments(previous = item.quantity, new, stage, approval...)
  update order_items set quantity = new, changed_at = now()
  if stage in (before_kitchen, in_kitchen): orders.kitchen_changed_at = now()
after loop, per affected order:
  if all items quantity = 0 → orders.status = cancelled, cancelled_at = now()
       notify chefs (order_cancelled) if previous status in (new, preparing)
  elif any in_kitchen/before_kitchen change → notify chefs (order_changed)
  if any served change → notify owners (served_correction) + audit summary
```

One grant may cover all served adjustments within the same request. It is consumed once.

### 9.4 `create_bill`

```
idempotency_begin
lock table_sessions row FOR UPDATE; status open                → SESSION_NOT_OPEN
require_role(session.restaurant_id, {waiter})
lock orders where id = any(p_order_ids) order by id FOR UPDATE
  all belong to session                                         → ORDERS_NOT_IN_SESSION
  all bill_id is null                                           → ORDER_ALREADY_BILLED
  none cancelled                                                → ORDER_CANCELLED
  at least one order                                            → BILL_EMPTY
lock their order_items FOR UPDATE
apply_adjustments(..., context = billing)
if every selected order is now cancelled                        → BILL_EMPTY
bill_no := next_counter(r, 'bill_no', '1970-01-01')
insert bills(source table, header_snapshot, table_label_snapshot, status open,
             paid 0, written_off 0, provisional totals)
insert bill_items from order_items of non-cancelled selected orders
  (ordered_quantity, billed_quantity = quantity, snapshots)
subtotal := Σ line_total; compute_bill_totals → update bill totals, due_amount = total
update adjustments set bill_id = new bill (billing context rows of this call)
update orders set bill_id = new bill
idempotency_finish({bill_id, bill_no, total_amount})
```

A zero-total bill (everything removed except cancelled orders) is not created. Cancelled orders need no bill to close a session.

### 9.5 `settle_bill`

```
idempotency_begin
lock bills row FOR UPDATE
require_role(bill.restaurant_id, {waiter, owner})
waiter only: bill.source = table and session open and bill.business_date >= current_business_date - 1
bill.status = open                                              → BILL_NOT_OPEN
payments payload: 0..4 lines, each amount > 0, valid method,
  tendered >= amount when present
paid := Σ amounts; paid <= bill.due_amount                      → PAYMENT_EXCEEDS_DUE
remaining := bill.due_amount - paid
if remaining > 0: due payload with reason (3..200)              → DUE_REASON_REQUIRED
if remaining = 0 and due payload present                        → DUE_NOT_ALLOWED
running := bill.due_amount
for each line: running -= amount
  insert payments(kind settlement, collected_by = caller, remaining_due_after = running,
                  change_given = tendered - amount, business_date)
if remaining > 0: insert due_records(original = remaining, outstanding = remaining, reason…)
                  notify owners (due_created)
update bills set paid_amount += paid, due_amount = remaining,
                 settled_at = now(), settled_by = caller
recompute_bill_status
idempotency_finish({bill_id, status, paid_amount, due_amount, payment_ids})
```

### 9.6 `collect_due_payment` (owner)

```
idempotency_begin
read due_records row (no lock) to find bill_id and restaurant_id
require_role(r, {owner})
lock bills row FOR UPDATE, then due_records row FOR UPDATE      (global lock order)
due.status = open                                               → DUE_NOT_OPEN
0 < amount <= outstanding                                       → PAYMENT_EXCEEDS_DUE
insert payments(kind due_collection, remaining_due_after = outstanding - amount)
due.outstanding -= amount; if 0 → status settled, settled_at
bill.paid_amount += amount; bill.due_amount -= amount; recompute_bill_status
```

### 9.7 `void_payment` (owner)

```
idempotency_begin
read payments row (no lock) to find bill_id and restaurant_id
require_role(r, {owner}); reason required
lock bills row FOR UPDATE → due_records row (if any) FOR UPDATE → payments row FOR UPDATE
payment.status = valid                                          → PAYMENT_ALREADY_VOID
payment.status = void, voided_*
bill.paid_amount -= amount; bill.due_amount += amount
if due record exists: outstanding += amount; status open (clears settled_at)
else: bill.status forced to open (settled_* cleared) so it can be settled again
recompute_bill_status; audit payment.void
```

### 9.8 `void_bill`

```
lock bills row FOR UPDATE; status open                          → BILL_NOT_OPEN
require_role(r, {waiter, owner}); reason required
bill.paid_amount = 0                                            → BILL_HAS_PAYMENTS
bill.status = void, voided_*; update orders set bill_id = null where bill_id = bill
notify owners (bill_voided); audit bill.void
```

### 9.9 `close_table_session`

```
idempotency_begin
lock restaurant_tables row FOR UPDATE, then table_sessions row FOR UPDATE; status open
require_role(r, {waiter, owner})
exists order (bill_id null, status <> cancelled)                → SESSION_HAS_UNBILLED_ORDERS {count}
exists bill (session, status open)                              → SESSION_HAS_OPEN_BILLS {bill_nos}
exists order status in (new, preparing, ready)                  → SESSION_HAS_KITCHEN_ORDERS {order_nos}
session.status = closed, closed_at, closed_by
```

### 9.10 Kitchen transitions

```
start_order_preparation(order):  update orders set status = 'preparing', preparing_at/by, last_status_change_*
                                  where id = $1 and status = 'new' returning *
                                  0 rows → ORDER_STATUS_CONFLICT {current_status}
mark_order_ready(order):          same pattern, 'preparing' → 'ready'
mark_order_picked_up(order):      'ready' → 'picked_up', picked_up_by = caller
                                  0 rows and status = picked_up → ORDER_ALREADY_PICKED_UP {picked_up_by_name}
                                  (same caller retry → returns success)
revert_order_status(order):       lock order; last_status_change_by = caller and
                                  now() - last_status_change_at <= 15 s and status in (preparing, ready)
                                  → previous status; event is_undo = true    else UNDO_WINDOW_EXPIRED
```

Each function checks `require_role(order.restaurant_id, {chef})` or `{waiter}` respectively.

### 9.11 `verify_approval_pin`

```
lock restaurant_secrets row FOR UPDATE
require_role(r, {waiter})
pin not set                                  → return {ok:false, reason:'PIN_NOT_SET'}
pin_locked_until > now()                     → return {ok:false, reason:'LOCKED', locked_until}
if crypt(p_pin, hash) = hash:
   failed_attempts = 0
   insert approval_grants(granted_to = caller, expires_at = now() + 10 min)
   return {ok:true, grant_id, expires_at}
else:
   failed_attempts += 1; if >= 5 → pin_locked_until = now() + 10 min, failed_attempts = 0
   return {ok:false, reason:'WRONG_PIN', attempts_left}
```

Returns a result instead of raising, so failure counters are **committed** (an exception would roll them back).

## 10. Calculations

**Business date**

```sql
create function app.business_date(p_restaurant_id uuid, p_ts timestamptz) returns date
language sql stable security definer set search_path = '' as $$
  select ((p_ts at time zone r.timezone) - make_interval(hours => s.business_day_start_hour))::date
  from public.restaurants r join public.restaurant_settings s on s.restaurant_id = r.id
  where r.id = p_restaurant_id;
$$;
```

**Bill totals** (`app.compute_bill_totals`)

```
subtotal              = Σ bill_items.line_total
vat_amount            = round(subtotal × vat_percent / 100, 2)
service_charge_amount = round(subtotal × service_charge_percent / 100, 2)
raw_total             = subtotal + vat_amount + service_charge_amount
total_amount          = round(raw_total, 0)           -- nearest taka
rounding_adjustment   = total_amount − raw_total
```

With the default 0 % settings all prices are whole taka, so `rounding_adjustment = 0`.

## 11. Seed and reference data

- `menu_templates`: 5 rows (`classic`, `modern_cards`, `minimal`, `premium_dark`, `bengali_heritage`) with Bangla/English names.
- `system_settings`: `support_phone`, `default_monthly_fee` (e.g. 1500), `maintenance_banner` (null), `min_app_version`.
- Default `customization_presets`:

```json
[
  {"key": "extra_spicy",  "bn": "ঝাল বেশি",     "en": "Extra spicy"},
  {"key": "less_spicy",   "bn": "ঝাল কম",       "en": "Less spicy"},
  {"key": "extra_cheese", "bn": "চিজ বেশি",     "en": "Extra cheese"},
  {"key": "less_salt",    "bn": "লবণ কম",       "en": "Less salt"},
  {"key": "no_onion",     "bn": "পেঁয়াজ ছাড়া",  "en": "No onion"},
  {"key": "less_oil",     "bn": "তেল কম",       "en": "Less oil"},
  {"key": "no_sugar",     "bn": "চিনি ছাড়া",    "en": "No sugar"},
  {"key": "parcel",       "bn": "পার্সেল",      "en": "Parcel"}
]
```

- `supabase/seed.sql` (**local/staging only**): demo restaurant "Demo Kitchen", 8 tables, 4 categories, 20 items, 1 owner, 2 waiters, 1 chef with known test passwords.

## 12. Reporting queries (reference)

```sql
-- Daily summary for owner dashboard (business date D)
select
  (select coalesce(sum(total_amount),0) from bills
     where restaurant_id = $r and business_date = $d and status <> 'void')            as billed_sales,
  (select coalesce(sum(amount),0) from payments
     where restaurant_id = $r and business_date = $d and status = 'valid')            as collected,
  (select coalesce(sum(outstanding_amount),0) from due_records
     where restaurant_id = $r and status = 'open')                                    as outstanding_dues,
  (select count(*) from orders
     where restaurant_id = $r and business_date = $d and status <> 'cancelled')       as orders,
  (select count(*) from table_sessions where restaurant_id = $r and status = 'open') as occupied_tables,
  (select count(*) from restaurant_tables where restaurant_id = $r and is_active)     as total_tables;

-- Collections by collector (primary attribution, FR-OWN-RPT-03)
select p.collected_by, count(*) as payments, sum(p.amount) as collected,
       sum(p.amount) filter (where p.method = 'cash')  as cash,
       sum(p.amount) filter (where p.method = 'bkash') as bkash,
       sum(p.amount) filter (where p.method = 'nagad') as nagad
from payments p
where p.restaurant_id = $r and p.business_date between $from and $to and p.status = 'valid'
group by p.collected_by order by collected desc;

-- Orders by creator (FR-OWN-RPT-04)
select o.created_by, count(*) as orders, sum(o.subtotal) as gross_value
from orders o
where o.restaurant_id = $r and o.business_date between $from and $to and o.status <> 'cancelled'
group by o.created_by order by orders desc;
```

These are wrapped in owner-only RPCs (`report_daily_summary`, `report_collections_by_collector`, `report_orders_by_creator`, `report_bills`, `get_bill_detail`, `report_corrections`).

## 13. Capacity estimate

Approximate on-disk size per order lifecycle including indexes, for a 3-item order that is billed and paid:

| Rows | Approx. bytes |
|---|---|
| orders (1) + order_items (3) | 1,200 |
| order_status_events (4) | 500 |
| bills (1) + bill_items (3) | 1,400 |
| payments (1) | 300 |
| notifications (≈ 5 waiters, purged after 30 days) | transient |
| indexes overhead | ~1,500 |
| **Total retained** | **≈ 5 KB / order** |

| Restaurant size | Orders/day | Growth/year |
|---|---|---|
| Small | 80 | ≈ 150 MB |
| Medium | 200 | ≈ 365 MB |
| Busy | 400 | ≈ 730 MB |

The 500 MB free database therefore fits a pilot of 1–3 restaurants for several months. Upgrade per [SYSTEM_ARCHITECTURE.md §9](SYSTEM_ARCHITECTURE.md#9-free-tier-constraints-and-upgrade-triggers).

## 13a. Implementation deltas (Prompt 2)

- `due_records.written_off_amount numeric(12,2)` added; `outstanding_amount` has no upper bound against `original_amount` (D-58).
- `bills` also checks `total_amount = subtotal + vat_amount + service_charge_amount + rounding_adjustment`; bills are inserted
  with final totals (computed before insert) so the immutability trigger never has to allow total updates.
- `order_item_adjustments.bill_id` FK is `DEFERRABLE INITIALLY DEFERRED`: `create_bill` generates the bill id, records the
  billing adjustments against it, then inserts the bill in the same transaction.
- `orders.subtotal` is maintained by statement-level triggers (one update per order per statement).
- Additional `app` helpers: `session_alive`, `user_is_platform_admin`, `user_is_active_owner`, `apply_settlement`
  (shared by `settle_bill` and `record_direct_sale`), `generate_subscription_records`, `run_daily_maintenance`, JSON builders.
- Session liveness: `app.member_role()` and `app.is_platform_admin()` require the JWT `session_id` to exist in `auth.sessions`
  (SECURITY_MODEL §3.3 hardening implemented).

## 14. Migration order

Matches the files in `supabase/migrations/` ([SYSTEM_ARCHITECTURE.md §11](SYSTEM_ARCHITECTURE.md#11-complete-folder-structure)): extensions & schemas → enums → identity/tenancy → menu/tables → sessions/orders → billing/payments (then add `orders.bill_id` FK) → platform/system/messaging/audit → RLS helpers → policies & grants → triggers → RPCs → storage → realtime publication → cron.
