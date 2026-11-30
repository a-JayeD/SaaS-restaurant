# API & Realtime Design

> The contract between the PWA and Supabase: data access rules, the RPC catalog, Edge Functions, error codes, realtime subscriptions and the notification pipeline.
> Business rules behind each call: [DATABASE_DESIGN.md §9](DATABASE_DESIGN.md#9-transaction-procedures). Security: [SECURITY_MODEL.md](SECURITY_MODEL.md).

---

## 1. API surfaces

| Surface | Endpoint | Used for | Auth |
|---|---|---|---|
| **PostgREST tables** | `GET/POST/PATCH /rest/v1/<table>` | Reads (all roles, RLS-filtered). Owner configuration writes (menu, tables, settings, memberships columns). Admin restaurant edits / fee records / system settings | User JWT |
| **PostgREST RPC** | `POST /rest/v1/rpc/<function>` | Every state change involving orders, sessions, bills, payments, dues, kitchen. Aggregated reads (overview, reports, context) | User JWT (`get_public_menu`: anon) |
| **Edge Functions** | `POST /functions/v1/<name>` | Account administration needing the Auth admin API | User JWT (+ role check inside) |
| **Realtime** | `wss://<project>.supabase.co/realtime/v1` | Change notifications (invalidation signals) | User JWT (RLS applied) |
| **Storage** | `/storage/v1/object/...` | Image upload (owner), public menu images, signed avatar URLs | User JWT / public |

## 2. Conventions

| Topic | Convention |
|---|---|
| Function names | `verb_noun` in `public` schema (`place_order`, `settle_bill`). Admin functions prefixed `admin_`. Reports prefixed `report_` |
| Parameters | Prefixed `p_` (`p_bill_id`). JSON arrays/objects as `jsonb` |
| Idempotency | Every mutating RPC except kitchen transitions and `mark_order_picked_up` (naturally idempotent by conditional update) takes `p_idempotency_key uuid`. The client creates it when the user **starts** the action and reuses it for retries (D-27) |
| Returns | `jsonb` objects with snake_case keys. Money as JSON numbers with ≤ 2 decimals |
| Timestamps | ISO-8601 UTC. The client formats in the restaurant time zone |
| Business date | `YYYY-MM-DD` strings in report params/results |
| Pagination | Reports and lists: keyset pagination `p_limit` (≤ 100) + `p_cursor` (opaque, last `created_at,id`) |
| Errors | `raise exception using message = '<CODE>', detail = '<json>'`. HTTP status via PostgREST `PTxxx` SQLSTATE where meaningful (403, 404, 409), otherwise 400. The client switches on `message` only |
| Versioning | Additive changes only. Breaking changes get a new function name (`settle_bill_v2`) and the old one is removed after all clients update (`min_app_version`) |

### 2.1 Client RPC wrapper

```ts
// src/lib/rpc.ts (shape)
export async function rpc<T>(fn: RpcName, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw toAppError(error);          // maps error.message → AppError{code, detail}
  return data as T;
}

// src/modules/payments/mutations.ts (shape)
export function useSettleBill(restaurantId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (i: SettleInput) => rpc<SettleResult>('settle_bill', {
      p_bill_id: i.billId, p_payments: i.payments, p_due: i.due ?? null,
      p_idempotency_key: i.idempotencyKey,     // created when the payment screen opened
    }),
    retry: (n, e) => isNetworkError(e) && n < 3, // safe: same key → same result
    onSuccess: (r) => qc.invalidateQueries({ queryKey: ['r', restaurantId] }),
  });
}
```

## 3. Error catalog

The client maps codes to bilingual messages in `src/i18n/messages/errors.ts` and offers the listed action.

| Code | HTTP | বাংলা | English | Client action |
|---|---|---|---|---|
| `AUTH_REQUIRED` | 401 | আবার লগইন করুন | Please log in again | Go to login |
| `FORBIDDEN` | 403 | এই কাজের অনুমতি নেই | You don't have permission | Refresh context |
| `RESTAURANT_INACTIVE` | 403 | রেস্টুরেন্ট অ্যাকাউন্ট বন্ধ আছে | Restaurant account is inactive | Blocked screen |
| `VALIDATION_FAILED` | 400 | তথ্য ঠিক নেই | Some information is invalid | Highlight fields (detail lists fields) |
| `PHONE_INVALID` | 400 | সঠিক মোবাইল নম্বর দিন | Enter a valid mobile number | Focus phone |
| `PHONE_ALREADY_MEMBER` | 409 | এই নম্বর আগেই এই রেস্টুরেন্টে আছে | This number is already on your staff | Open that staff |
| `CANNOT_MANAGE_SHARED_ACCOUNT` | 403 | এই অ্যাকাউন্ট অন্য রেস্টুরেন্টেও আছে, সাপোর্টে যোগাযোগ করুন | This account is shared with another restaurant. Contact support | Show support phone |
| `LAST_OWNER` | 409 | অন্তত একজন মালিক সক্রিয় থাকতে হবে | At least one owner must stay active | — |
| `TABLE_INACTIVE` | 409 | টেবিলটি বন্ধ | This table is inactive | Back to tables |
| `TABLE_OCCUPIED` | 409 | টেবিলে এখন কাস্টমার আছে | Table is occupied | — |
| `TABLE_LABEL_TAKEN` | 409 | এই নামে টেবিল আছে | A table with this name exists | Focus label |
| `ITEM_NOT_FOUND` | 409 | কিছু আইটেম মেনুতে নেই | Some items are no longer on the menu | Remove them (detail: ids) |
| `ITEM_UNAVAILABLE` | 409 | কিছু আইটেম এখন নেই | Some items are unavailable now | **সরিয়ে দিন / Remove them** |
| `INVALID_QUANTITY` | 400 | পরিমাণ ঠিক নেই | Invalid quantity | — |
| `ORDER_NOT_FOUND` | 404 | অর্ডার পাওয়া যায়নি | Order not found | Refresh |
| `ORDER_STATUS_CONFLICT` | 409 | অর্ডারের অবস্থা বদলে গেছে | Order status already changed | Refresh board |
| `ORDER_ALREADY_PICKED_UP` | 409 | {name} নিয়ে গেছেন | Already picked up by {name} | Friendly toast, remove card |
| `ORDER_ALREADY_BILLED` | 409 | এই অর্ডারের বিল হয়ে গেছে | This order is already billed | Open the bill |
| `ORDER_CANCELLED` | 409 | অর্ডারটি বাতিল | Order is cancelled | Refresh |
| `ORDERS_NOT_IN_SESSION` | 409 | অর্ডারগুলো এই টেবিলের নয় | Orders don't belong to this table | Refresh |
| `SESSION_NOT_OPEN` | 409 | টেবিল সেশন বন্ধ | Table session is closed | Back to tables |
| `SESSION_HAS_UNBILLED_ORDERS` | 409 | {n}টি অর্ডারের বিল হয়নি | {n} orders not billed | **বিল তৈরি / Make Bill** |
| `SESSION_HAS_OPEN_BILLS` | 409 | বিলের টাকা নেওয়া হয়নি | A bill is not settled | **টাকা গ্রহণ / Receive Payment** |
| `SESSION_HAS_KITCHEN_ORDERS` | 409 | অর্ডার এখনও রান্নাঘরে | Orders still in the kitchen | View orders |
| `BILL_NOT_FOUND` | 404 | বিল পাওয়া যায়নি | Bill not found | Refresh |
| `BILL_EMPTY` | 400 | বিলে কোনো আইটেম নেই | Bill has no items | — |
| `BILL_NOT_OPEN` | 409 | বিলের টাকা আগেই নেওয়া হয়েছে | Bill already settled | Open receipt |
| `BILL_HAS_PAYMENTS` | 409 | টাকা নেওয়া বিল বাতিল করা যাবে না | A bill with payments can't be cancelled | Ask owner |
| `PAYMENT_EXCEEDS_DUE` | 400 | বাকির চেয়ে বেশি টাকা | Amount is more than what is due | Fix amount |
| `DUE_REASON_REQUIRED` | 400 | বাকির কারণ লিখুন | Please give a reason for the due | Focus reason |
| `DUE_NOT_ALLOWED` | 400 | কোনো বাকি নেই | Nothing remains due | — |
| `DUE_NOT_OPEN` | 409 | এই বাকি আর খোলা নেই | This due is already closed | Refresh |
| `PAYMENT_ALREADY_VOID` | 409 | পেমেন্ট আগেই বাতিল | Payment already voided | Refresh |
| `ADJUSTMENT_INVALID` | 400 | শুধু পরিমাণ কমানো যাবে | Quantity can only be reduced | — |
| `ADJUSTMENT_REASON_REQUIRED` | 400 | কারণ বাছাই করুন | Choose a reason | Focus chips |
| `APPROVAL_REQUIRED` | 403 | মালিকের অনুমোদন দরকার | Owner approval needed | Open PinPad |
| `APPROVAL_INVALID` | 403 | অনুমোদনের মেয়াদ শেষ, আবার পিন দিন | Approval expired, enter PIN again | Open PinPad |
| `UNDO_WINDOW_EXPIRED` | 409 | এখন আর ফেরানো যাবে না | Too late to undo | — |
| `IDEMPOTENCY_KEY_REUSED` | 409 | আবার চেষ্টা করুন | Please try again | New key, retry |
| `HISTORY_IS_IMMUTABLE` / `IMMUTABLE_FIELD` | 409 | এই তথ্য বদলানো যায় না | This record can't be changed | — |
| (network) | — | ইন্টারনেট নেই | No internet | **আবার চেষ্টা / Try again** (same key) |

## 4. RPC catalog

Legend: **O** owner · **W** waiter · **C** chef · **A** platform admin · **∅** anon · **SR** service role only.

### 4.1 Context and shared reads

| Function | Callers | Params | Returns |
|---|---|---|---|
| `get_my_context()` | any authenticated | — | `{profile:{id, full_name, phone, ui_language, numeral_style, theme, lite_mode, audio_assist, must_change_password, is_active}, is_platform_admin, workspaces:[{restaurant_id, name, logo_path, role, restaurant_status, membership_status, settings:{default_ui_language, numeral_style, business_day_start_hour}}], system:{support_phone, maintenance_banner, min_app_version}}` (includes inactive memberships flagged, to explain blocked states) |
| `clear_must_change_password()` | any | — | `void` |
| `get_member_directory(p_restaurant_id)` | O W C | | `[{user_id, full_name, avatar_path, role, status}]` (no phones) |
| `get_table_overview(p_restaurant_id)` | O W | | `[{table_id, label, sort_order, session:null \| {id, opened_at, opened_by, orders:{new, preparing, ready, picked_up}, unbilled_orders, open_bills, has_due}}]` |
| `get_session_detail(p_session_id)` | O W | | `{session, table, orders:[{…, items, adjustments}], bills:[…], close_guard:{can_close, blockers:[{code, count, refs}]}}` |
| `get_bill_detail(p_bill_id)` | O, W (D-34 window) | | `{bill, items, orders:[{order_no, created_by, picked_up_by, status_times}], adjustments, payments, due, timeline}` |

### 4.2 Public

| Function | Callers | Params | Returns |
|---|---|---|---|
| `get_public_menu(p_menu_code text)` | ∅ and authenticated | | Public menu JSON (§9) or `{"status":"unavailable"}` (same shape for unknown/suspended codes) |

### 4.3 Waiter operations

| Function | Callers | Params | Returns | Key errors |
|---|---|---|---|---|
| `place_order` | W | `p_restaurant_id uuid, p_table_id uuid, p_items jsonb, p_note text, p_idempotency_key uuid`. `p_items = [{menu_item_id, quantity, customization_keys:[text], note}]` (1–50 lines) | `{order_id, order_no, session_id, table_label, status:'new'}` | TABLE_INACTIVE, ITEM_NOT_FOUND, ITEM_UNAVAILABLE, INVALID_QUANTITY |
| `adjust_order_items` | W | `p_order_id uuid, p_adjustments jsonb, p_approval_grant_id uuid null, p_idempotency_key uuid`. `p_adjustments = [{order_item_id, new_quantity, reason, note}]` | `{order_id, order_status, cancelled:boolean, adjustments:[ids]}` | ORDER_ALREADY_BILLED, ADJUSTMENT_INVALID, ADJUSTMENT_REASON_REQUIRED, APPROVAL_REQUIRED, APPROVAL_INVALID |
| `verify_approval_pin` | W | `p_restaurant_id uuid, p_pin text` | `{ok:true, grant_id, expires_at}` or `{ok:false, reason:'WRONG_PIN'\|'LOCKED'\|'PIN_NOT_SET', attempts_left, locked_until}` | FORBIDDEN |
| `mark_order_picked_up` | W | `p_order_id uuid` | `{order_id, picked_up_by, picked_up_at}` (same caller retry = success) | ORDER_ALREADY_PICKED_UP{name}, ORDER_STATUS_CONFLICT |
| `create_bill` | W | `p_session_id uuid, p_order_ids uuid[], p_adjustments jsonb, p_approval_grant_id uuid null, p_idempotency_key uuid` | `{bill_id, bill_no, total_amount}` | SESSION_NOT_OPEN, ORDERS_NOT_IN_SESSION, ORDER_ALREADY_BILLED, BILL_EMPTY, adjustment errors |
| `void_bill` | W O | `p_bill_id uuid, p_reason text, p_idempotency_key uuid` | `{bill_id, status:'void'}` | BILL_NOT_OPEN, BILL_HAS_PAYMENTS |
| `settle_bill` | W O | `p_bill_id uuid, p_payments jsonb, p_due jsonb null, p_idempotency_key uuid`. `p_payments = [{amount, method, amount_tendered?, reference?}]` (0–4). `p_due = {reason, note?, customer_name?, customer_phone?}` | `{bill_id, status, paid_amount, due_amount, payment_ids:[…], due_id}` | BILL_NOT_OPEN, PAYMENT_EXCEEDS_DUE, DUE_REASON_REQUIRED, DUE_NOT_ALLOWED |
| `close_table_session` | W O | `p_session_id uuid, p_idempotency_key uuid` | `{session_id, closed_at}` | SESSION_HAS_UNBILLED_ORDERS{count}, SESSION_HAS_OPEN_BILLS{bill_nos}, SESSION_HAS_KITCHEN_ORDERS{order_nos} |

### 4.4 Kitchen operations

| Function | Callers | Params | Returns | Key errors |
|---|---|---|---|---|
| `start_order_preparation` | C | `p_order_id uuid` | `{order_id, status:'preparing'}` | ORDER_STATUS_CONFLICT{current} |
| `mark_order_ready` | C | `p_order_id uuid` | `{order_id, status:'ready'}` | ORDER_STATUS_CONFLICT |
| `revert_order_status` | C | `p_order_id uuid` | `{order_id, status}` | UNDO_WINDOW_EXPIRED |

### 4.5 Owner operations

| Function | Callers | Params | Returns |
|---|---|---|---|
| `collect_due_payment` | O | `p_due_id uuid, p_amount numeric, p_method payment_method, p_reference text, p_idempotency_key uuid` | `{payment_id, due_status, outstanding_amount, bill_status}` |
| `write_off_due` | O | `p_due_id uuid, p_reason text, p_idempotency_key uuid` | `{due_id, status:'written_off', bill_status}` |
| `void_payment` | O | `p_payment_id uuid, p_reason text, p_idempotency_key uuid` | `{payment_id, bill_status, due_amount}` |
| `record_direct_sale` | O | `p_restaurant_id uuid, p_lines jsonb, p_description text, p_customer_name text, p_sold_at timestamptz, p_payments jsonb, p_due jsonb, p_idempotency_key uuid`. Lines: `[{menu_item_id, quantity}]` **or** `[{amount, description}]` | `{bill_id, bill_no, status}` |
| `set_approval_pin` | O | `p_restaurant_id uuid, p_pin text` | `void` |
| `set_membership_status` | O | `p_membership_id uuid, p_status membership_status, p_reason text` | `{membership_id, status}` (revokes sessions when deactivating) |

Direct PostgREST writes (owner, RLS-guarded): `menu_categories`, `menu_items`, `restaurant_tables` (insert/update), `restaurant_settings` (update), `restaurant_memberships` (`short_address`, `role` columns).

### 4.6 Owner reports

| Function | Params | Returns |
|---|---|---|
| `report_daily_summary` | `p_restaurant_id, p_business_date date` | `{billed_sales, table_sales, direct_sales, collected, collected_by_method:{cash,bkash,…}, due_collections, new_dues, outstanding_dues, orders, cancelled_orders, occupied_tables, total_tables, open_bills}` |
| `report_collections_by_collector` | `p_restaurant_id, p_from date, p_to date` | `[{user_id, full_name, role, payments, collected, by_method:{…}}]` |
| `report_orders_by_creator` | `p_restaurant_id, p_from, p_to, p_user_id uuid null` | Summary `[{user_id, orders, gross_value}]` or a detail list for one user |
| `report_bills` | `p_restaurant_id, p_from, p_to, p_collector_id uuid null, p_status bill_status null, p_source bill_source null, p_limit int, p_cursor text` | `{rows:[{bill_id, bill_no, source, table_label, created_at, total_amount, paid_amount, due_amount, status, collectors:[…]}], next_cursor}` |
| `report_corrections` | `p_restaurant_id, p_from, p_to` | `{adjustments:[…served first], voided_bills:[…], voided_payments:[…], write_offs:[…]}` |

### 4.7 Platform admin

| Function | Params | Returns |
|---|---|---|
| `admin_platform_summary()` | — | `{restaurants:{active, suspended, archived}, fees_this_month:{due, paid, outstanding}, recent:[…]}` |
| `admin_list_restaurants` | `p_search text, p_status restaurant_status null, p_fee_status subscription_status null, p_limit, p_offset` | `[{id, name, owner_name, owner_phone, status, menu_code, monthly_fee, current_fee_status, staff_count, last_activity_at}]` |
| `admin_restaurant_status` | `p_restaurant_id` | `{staff:{owners, waiters, chefs, inactive}, tables, menu_items, last_activity_at, open_sessions, created_at}` (aggregates only, D-16) |
| `admin_set_restaurant_status` | `p_restaurant_id, p_status, p_reason` | `{id, status}` |
| `admin_generate_subscription_records` | `p_period_month date, p_include_suspended boolean default false` | `{created}` (idempotent via unique key) |
| `admin_record_subscription_payment` | `p_record_id, p_amount_paid numeric, p_paid_on date, p_method payment_method, p_note text, p_waive boolean default false` | `{id, status}` |

Direct PostgREST writes (admin, RLS-guarded): `restaurants` (update, except `menu_code`), `system_settings`.

### 4.8 Service-role-only functions (called by Edge Functions)

| Function | Purpose |
|---|---|
| `admin_provision_restaurant(p_actor, p_restaurant jsonb, p_owner_user_id)` | Insert restaurant, settings, secrets, owner membership, first fee record, audit (one transaction) |
| `link_or_create_membership(p_actor, p_restaurant_id, p_user_id, p_role, p_short_address)` | Staff membership with duplicate check |
| `can_manage_account(p_caller, p_restaurant_id, p_target)` | Platform admin, or active owner of the restaurant **and** `owns_all_memberships_of(target)` |
| `finish_password_reset(p_actor, p_target, p_restaurant_id, p_must_change)` | Set flag, revoke sessions, audit |
| `apply_identity_update(p_actor, p_target, p_full_name, p_phone, p_avatar_path)` | Update profile, audit |
| `app.revoke_user_sessions(p_user_id)` | Delete `auth.sessions` rows for the user |

### 4.9 Implementation additions (Prompt 2)

| Function | Callers | Purpose |
|---|---|---|
| `get_open_session_for_table(p_table_id)` | O W | Table label + open session id |
| `get_kitchen_board(p_restaurant_id)` | C O | Tickets (new, preparing, ready < 30 min, recently cancelled) without prices, `server_now`, late threshold |
| `get_active_orders(p_restaurant_id)` | O W | Orders of open sessions + ready orders, with creator/picker names |
| `get_approval_pin_status(p_restaurant_id)` | O | `{is_set, set_at, locked_until}` (never the hash) |
| `report_sales_summary(p_restaurant_id, p_from, p_to)` | O | Range version of `report_daily_summary` (which wraps it) |
| `report_payments(…, p_collector_id, p_limit, p_cursor)` | O | Collector drill-down |
| `report_dues(p_restaurant_id, p_status, p_search)` | O | Dues list |
| `report_recent_activity(p_restaurant_id, p_limit)` | O | Dashboard feed |
| `export_restaurant_data(p_restaurant_id, p_from, p_to)` | O | JSON export (D-59) |
| `admin_set_user_active(p_user_id, p_active, p_reason)` | A | Global account kill switch; revokes sessions |
| `admin_list_fees(p_period_month)` | A | Fee ledger month view |
| `lookup_phone_identity`, `edge_caller_context` | SR | Edge Function helpers (D-55) |

Changes: `collect_due_payment` also accepts waiters while the session is open (D-45) and takes optional `p_amount_tendered`;
`report_bills` adds `p_table_id` and `p_creator_id`; `get_public_menu` returns `logo_path`/`cover_path` and image paths (D-51);
`link_or_create_membership` accepts role `owner` when the actor is a platform admin (D-56).

## 5. Direct table reads (PostgREST)

Reads that don't need aggregation use plain selects (RLS applies). Examples:

| Screen | Query |
|---|---|
| Waiter menu picker | `menu_categories?select=id,name_bn,name_en,sort_order&restaurant_id=eq.{rid}&archived_at=is.null&is_visible=eq.true&order=sort_order` + `menu_items?select=id,category_id,name_bn,name_en,price,image_thumb_path,is_available,sort_order&restaurant_id=eq.{rid}&archived_at=is.null` (cached 5 min, refetch on focus) |
| Kitchen board | `orders?select=id,order_no,table_id,status,note,created_by,created_at,preparing_at,ready_at,kitchen_changed_at,order_items(id,item_name_bn,item_name_en,ordered_quantity,quantity,customizations,note,changed_at)&restaurant_id=eq.{rid}&or=(status.in.(new,preparing),and(status.eq.ready,ready_at.gt.{now-30m}))&order=created_at` |
| Notifications inbox | `notifications?recipient_id=eq.{uid}&resolved_at=is.null&order=created_at.desc&limit=50` |
| Mark read | `PATCH notifications?id=in.(…)` body `{read_at: now}` |
| Owner staff list | `restaurant_memberships?select=id,role,status,short_address,user:user_profiles(id,full_name,phone,avatar_path)&restaurant_id=eq.{rid}` |
| Open dues | `due_records?restaurant_id=eq.{rid}&status=eq.open&order=created_at.desc` |

Names of co-workers on tickets, orders and reports come from the cached member directory (`get_member_directory`), joined client-side by user id.

## 6. Edge Functions

All accept and return JSON. Errors: `{error: {code, message}}` with the HTTP status from the catalog.

| Function | Request | Response (2xx) | Caller check |
|---|---|---|---|
| `admin-create-restaurant` | `{restaurant:{name, ownerName, ownerPhone, contactPhone, address, monthlyFee, accountCreatedOn, status}, ownerPassword}` | `201 {restaurantId, menuCode, owner:{userId, phone, linkedExisting}, temporaryPassword?}` | Platform admin (aal2 when MFA enabled) |
| `admin-reset-owner-password` | `{restaurantId, userId, password?}` | `{temporaryPassword}` | Platform admin. Target must be an owner of the restaurant |
| `staff-create` | `{restaurantId, role:'waiter'\|'chef', fullName, phone, shortAddress?, password}` | `201 {membershipId, userId, linkedExisting}` | Active owner of the restaurant |
| `staff-update-identity` | `{restaurantId, userId, fullName?, phone?, avatarPath?}` | `{userId, phone}` | `can_manage_account` |
| `staff-reset-password` | `{restaurantId, userId, password?, mustChange?}` | `{temporaryPassword}` | `can_manage_account` |
| `push-dispatch` (phase 8) | DB webhook `{type:'INSERT', record:<notification>}` + shared secret header | `204` | Webhook secret |

Flow detail for `staff-create`:

```mermaid
sequenceDiagram
  autonumber
  actor O as Owner (PWA)
  participant EF as Edge Function staff-create
  participant AU as Supabase Auth Admin API
  participant DB as Postgres

  O->>EF: POST staff-create (JWT, role, name, phone, password)
  EF->>EF: verify JWT, zod validate, normalize phone
  EF->>DB: check caller is active owner of restaurant
  EF->>DB: find user_profiles by phone
  alt phone not registered
    EF->>AU: createUser(identifier email, password, email_confirm true)
    AU-->>EF: user id
    EF->>DB: insert user_profiles
  else phone already registered
    EF->>EF: linkedExisting = true, password ignored
  end
  EF->>DB: link_or_create_membership (audit staff.create)
  alt DB step failed and user was newly created
    EF->>AU: deleteUser (compensation)
  end
  EF-->>O: 201 membershipId, userId, linkedExisting
```

Avatar flow: after creation, the owner's client uploads to `staff-avatars/{restaurant_id}/{user_id}/{sha8}.webp`, then calls `staff-update-identity` with `avatarPath`.

## 7. Realtime design

### 7.1 Principles (D-29)

1. Realtime events are **signals to refetch**, never the source of truth. Payloads are not applied to the cache directly, except for sounds/animations keyed by id.
2. One channel per device per workspace: `ws:{restaurant_id}` with multiple `postgres_changes` bindings.
3. Every binding has a filter (`restaurant_id=eq.{rid}` or `recipient_id=eq.{uid}`). RLS applies per subscriber.
4. Correctness never depends on delivery. Screens refetch on reconnect, focus, `online` and, as a safety net, poll every 20 s while visible on the kitchen board and the waiter ready list.

### 7.2 Publication

```sql
alter publication supabase_realtime add table
  public.orders, public.order_items, public.table_sessions,
  public.bills, public.payments, public.notifications;
```

### 7.3 Subscriptions by role

| Role | Table | Events | Filter | Invalidates query keys | Side effect |
|---|---|---|---|---|---|
| Waiter | `notifications` | INSERT, UPDATE | `recipient_id=eq.{uid}` | `['r',rid,'notifications']`, `['r',rid,'ready']` | INSERT `order_ready` → ready sound + vibration + banner. UPDATE `resolved_at` → remove card with toast "picked up by …" |
| Waiter | `table_sessions` | * | `restaurant_id=eq.{rid}` | `['r',rid,'tables']`, `['r',rid,'session',id]` | Table tile colour transition |
| Waiter | `orders` | * | `restaurant_id=eq.{rid}` | `['r',rid,'tables']`, `['r',rid,'session',session_id]`, `['r',rid,'orders']` | — |
| Waiter | `bills` | * | `restaurant_id=eq.{rid}` | `['r',rid,'session',session_id]`, `['r',rid,'bill',id]` | — |
| Chef | `orders` | * | `restaurant_id=eq.{rid}` | `['r',rid,'kitchen']` | INSERT → new-order chime + optional voice (dedupe by id) |
| Chef | `order_items` | UPDATE | `restaurant_id=eq.{rid}` | `['r',rid,'kitchen']` | — |
| Chef | `notifications` | INSERT | `recipient_id=eq.{uid}` | — | `order_changed` → changed ping. `order_cancelled` → ping + overlay |
| Owner | `bills`, `payments`, `orders`, `table_sessions` | * | `restaurant_id=eq.{rid}` | `['r',rid,'dashboard']` (throttled 5 s), `['r',rid,'tables']`, open bills | — |
| Owner | `notifications` | INSERT | `recipient_id=eq.{uid}` | `['r',rid,'notifications']` | Toast for served correction / due / void |

Invalidation is coalesced per key: at most one refetch every 2 s (5 s for the owner dashboard). Events for keys with no active observers are dropped.

### 7.4 Connection lifecycle

```mermaid
stateDiagram-v2
  [*] --> Connecting: workspace opened
  Connecting --> Subscribed: SUBSCRIBED
  Subscribed --> Degraded: CHANNEL_ERROR or TIMED_OUT or offline
  Degraded --> Connecting: supabase-js auto rejoin or online event
  Subscribed --> Subscribed: event received, invalidate keys
  Connecting --> Subscribed: SUBSCRIBED after reconnect, invalidate all workspace keys
  Subscribed --> [*]: workspace switch or logout, removeChannel
```

- Token refresh: supabase-js updates the realtime auth token on `TOKEN_REFRESHED`. Verify during implementation that the RLS-filtered subscription continues after refresh.
- Android background: the websocket may be suspended when the screen locks. On `visibilitychange → visible`, invalidate all and rejoin. Background alerting for waiters uses Web Push (phase 8).
- Kitchen device: wake lock keeps the page visible, so the socket stays alive.

### 7.5 Volume estimate (free-tier check)

A medium restaurant (200 orders/day, ~8 connected devices): ~800 order changes + ~600 item/session/bill/payment changes + ~1,000 notification rows/day. Postgres Changes messages are counted per delivered client, so that is roughly **8–11 k messages/day ≈ 250–350 k/month per restaurant**. A ~2 M/month free quota therefore supports about **5 active restaurants**. This is one more reason for the Pro upgrade trigger in [SYSTEM_ARCHITECTURE.md §9](SYSTEM_ARCHITECTURE.md#9-free-tier-constraints-and-upgrade-triggers). Broadcast-from-database (one message per change per channel topic) cuts this significantly at larger scale.

## 8. Notification workflow

```mermaid
sequenceDiagram
  autonumber
  actor WA as Waiter A
  participant DB as Postgres (RPC and triggers)
  participant RT as Supabase Realtime
  actor CH as Chef (kitchen screen)
  actor WB as Waiter B
  participant EF as Edge push-dispatch (phase 8)

  WA->>DB: place_order(table 04, items, idempotency key)
  DB->>DB: lock table, open session if needed, insert order and items, status event new
  DB-->>WA: order_id, order_no 101
  DB-->>RT: WAL change orders INSERT
  RT-->>CH: postgres_changes orders INSERT
  CH->>CH: refetch board, chime, optional Bangla voice
  CH->>DB: start_order_preparation(order 101)
  DB-->>RT: orders UPDATE preparing
  RT-->>WA: refetch table overview
  CH->>DB: mark_order_ready(order 101)
  DB->>DB: trigger inserts order_ready notification for every active waiter
  DB-->>RT: notifications INSERT, one per waiter
  RT-->>WA: ready alert with sound, vibration, banner
  RT-->>WB: ready alert with sound, vibration, banner
  DB-->>EF: database webhook on notifications INSERT
  EF-->>WB: Web Push if the screen is locked
  WB->>DB: mark_order_picked_up(order 101)
  DB->>DB: conditional update where status is ready, resolve all order_ready notifications
  DB-->>WB: ok, picked up by Waiter B
  DB-->>RT: orders UPDATE, notifications UPDATE resolved
  RT-->>WA: card removed, toast picked up by Waiter B
```

### 8.1 Notification types and payloads

| Type | Created by | Recipients | Payload | Resolved when |
|---|---|---|---|---|
| `order_ready` | Trigger on `orders.status → ready` | Active waiters | `{order_no, table_label, items:[{name_bn, name_en, qty}], created_by_name, ready_at}` | Order leaves `ready` (picked up / undo / cancelled) |
| `order_changed` | `app.apply_adjustments` (stage before/in kitchen) | Active chefs | `{order_no, table_label, changes:[{name, from, to}]}` | Order becomes `ready` |
| `order_cancelled` | `app.apply_adjustments` (all items 0) | Active chefs | `{order_no, table_label}` | Immediately (display only) |
| `served_correction` | `app.apply_adjustments` (stage served) | Active owners | `{order_no, table_label, changes, adjusted_by_name, approval_method, bill_no?}` | Read |
| `due_created` | `settle_bill`, `record_direct_sale` | Active owners | `{bill_no, amount, reason, customer_name, created_by_name}` | Read |
| `bill_voided` | `void_bill` | Active owners | `{bill_no, total_amount, reason, voided_by_name}` | Read |

Payloads hold only display data. Clients refetch for authoritative state when opened.

### 8.2 Web Push (phase 8)

1. After login on an installed PWA, the waiter is asked (once, with an explanation) to allow notifications. The client subscribes with the VAPID public key and inserts a `push_subscriptions` row.
2. A database webhook on `notifications` INSERT (types `order_ready`, `served_correction`, `due_created`) calls `push-dispatch` with a shared secret.
3. `push-dispatch` loads the recipient's subscriptions and sends a minimal encrypted payload `{title, body, url, tag: order_id}` with TTL 120 s and urgency `high`. Rows returning 404/410 are removed.
4. The service worker shows the notification (`tag` collapses duplicates) and opens or focuses `/waiter/ready` on click.
5. When the app becomes visible it closes stale notifications (`registration.getNotifications()` → close those whose order is no longer ready). No "silent" resolve pushes are sent, because browsers require a visible notification per push.

## 9. Public menu API

`GET /rest/v1/rpc/get_public_menu?p_menu_code=k7p2qx` with header `apikey: <publishable key>` (D-63: GET, because the function is `STABLE` and the service worker can cache GET responses but not POSTs; `POST` with body `{"p_menu_code":"k7p2qx"}` returns the same):

```json
{
  "status": "ok",
  "menu_version": "2026-11-29T09:58:12Z",
  "restaurant": {
    "name": "Demo Kitchen",
    "display_name_bn": "ডেমো কিচেন",
    "display_name_en": "Demo Kitchen",
    "tagline_bn": "ঘরের স্বাদ",
    "tagline_en": "Taste of home",
    "logo_url": "https://<project>.supabase.co/storage/v1/object/public/menu-images/<rid>/brand/logo-1a2b3c4d.webp",
    "cover_url": null,
    "address": "Road 10, Mirpur 1, Dhaka",
    "contact_phone": "+8801712345678"
  },
  "template": { "key": "modern_cards", "config": {} },
  "settings": { "show_unavailable": true, "default_language": "bn_en", "numeral_style": "latin" },
  "categories": [
    {
      "id": "…",
      "name_bn": "বার্গার",
      "name_en": "Burgers",
      "items": [
        {
          "id": "…",
          "name_bn": "চিকেন বার্গার",
          "name_en": "Chicken Burger",
          "description_bn": "ক্রিস্পি চিকেন, চিজ, সস",
          "description_en": "Crispy chicken, cheese, sauce",
          "price": 250,
          "image": { "thumb": "…-320.webp", "full": "…-960.webp" },
          "available": true
        }
      ]
    }
  ]
}
```

- Unknown, suspended or archived codes return `{"status":"unavailable"}` with HTTP 200 (no enumeration signal).
- Excludes archived/hidden categories and archived items. Unavailable items are included with `available:false` only if `show_unavailable` is true.
- The client caches the last response in `localStorage` keyed by code for instant repeat visits (stale-while-revalidate using `menu_version`).
- Optional later: a Cloudflare Pages Function `/api/menu/:code` that caches this response at the edge for 60 s.

## 10. Storage usage

| Action | Call |
|---|---|
| Upload menu image | Client resizes → `storage.from('menu-images').upload('{rid}/items/{item_id}/{sha8}-960.webp', blob, {cacheControl:'31536000', upsert:false, contentType:'image/webp'})` (and `-320`), then updates `menu_items.image_path` / `image_thumb_path` |
| Replace image | Upload the new pair → update row → remove the old pair (best effort) |
| Public image URL | `storage.from('menu-images').getPublicUrl(path)` |
| Avatar view | `storage.from('staff-avatars').createSignedUrl(path, 3600)`, cached per session |

## 11. Query key map (TanStack Query)

| Key | Source | Stale time |
|---|---|---|
| `['me']` | `get_my_context` | 5 min |
| `['r', rid, 'directory']` | `get_member_directory` | 10 min |
| `['r', rid, 'menu']` | categories + items | 5 min |
| `['r', rid, 'tables']` | `get_table_overview` | 0 (realtime-driven) |
| `['r', rid, 'session', sid]` | `get_session_detail` | 0 |
| `['r', rid, 'bill', bid]` | `get_bill_detail` | 30 s |
| `['r', rid, 'kitchen']` | kitchen select | 0 (+ 20 s poll) |
| `['r', rid, 'ready']` | notifications + ready orders | 0 (+ 20 s poll) |
| `['r', rid, 'notifications']` | inbox | 0 |
| `['r', rid, 'dashboard', date]` | `report_daily_summary` | 30 s |
| `['r', rid, 'report', name, params]` | report RPCs | 60 s |
| `['admin', …]` | admin RPCs | 60 s |
