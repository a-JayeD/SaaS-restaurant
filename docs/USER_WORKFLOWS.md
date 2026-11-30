# User Workflows

> Step-by-step flows for every role, with the lifecycles they drive. Each step names the screen ([SCREEN_MAP.md](SCREEN_MAP.md)) and the server call ([API_AND_REALTIME_DESIGN.md](API_AND_REALTIME_DESIGN.md)).
> Tap counts assume the happy path.

---

## 0. Lifecycle overview

### 0.1 Order lifecycle

```mermaid
stateDiagram-v2
  [*] --> new: Waiter confirms order (place_order)
  new --> preparing: Chef taps Start Preparing
  preparing --> ready: Chef taps Ready
  ready --> picked_up: Any waiter taps Picked Up
  preparing --> new: Chef undo within 15 s
  ready --> preparing: Chef undo within 15 s, not picked up
  new --> cancelled: All items reduced to 0 (reason)
  preparing --> cancelled: All items reduced to 0 (kitchen alerted)
  ready --> cancelled: Served correction to 0 (approval)
  picked_up --> cancelled: Served correction to 0 (approval)
  picked_up --> [*]
  cancelled --> [*]
```

| Status | Bangla / English | Icon | Colour | Who moves it on |
|---|---|---|---|---|
| `new` | নতুন / New | bell | blue | Chef |
| `preparing` | রান্না হচ্ছে / Preparing | cooking pot / flame | amber | Chef |
| `ready` | তৈরি / Ready | check-circle | green | Any waiter |
| `picked_up` | নিয়ে গেছে / Picked up | hand-serving | slate | — (terminal) |
| `cancelled` | বাতিল / Cancelled | x-circle | grey, strikethrough | — (terminal) |

Billing is **independent** of kitchen status: an order may be billed in any non-cancelled status. Closing the session requires every order to be `picked_up` or `cancelled`.

### 0.2 Table session lifecycle

```mermaid
stateDiagram-v2
  [*] --> Available
  Available --> Occupied: First order confirmed (session opens atomically)
  state Occupied {
    [*] --> HasUnbilledOrders
    HasUnbilledOrders --> HasUnbilledOrders: Take More Order
    HasUnbilledOrders --> AwaitingSettlement: Make Bill covers all orders
    AwaitingSettlement --> HasUnbilledOrders: New order added / bill voided
    AwaitingSettlement --> ReadyToClose: Every bill settled and every order picked up
    ReadyToClose --> HasUnbilledOrders: Customer orders again
  }
  Occupied --> Available: TABLE IS EMPTY NOW (guards pass)
  note right of Occupied
    Close guards:
    no unbilled non-cancelled orders,
    no bill in status open,
    no order in new, preparing or ready.
    Documented dues may remain.
  end note
```

### 0.3 Bill and payment lifecycle

```mermaid
stateDiagram-v2
  [*] --> open: Bill generated (orders locked to bill)
  open --> void: Cancel bill, no valid payments, reason
  open --> paid: Settle, full amount received
  open --> partially_paid: Settle, part received + due record
  open --> due: Settle, nothing received + due record
  partially_paid --> paid: Remaining due collected
  due --> partially_paid: Part of due collected
  due --> paid: Full due collected
  partially_paid --> written_off: Owner writes off remainder
  due --> written_off: Owner writes off due
  paid --> open: Owner voids a payment, no due record
  partially_paid --> due: Owner voids the only payment
  void --> [*]
  paid --> [*]
  written_off --> [*]
```

Amounts always satisfy `due_amount = total_amount − paid_amount − written_off_amount` (DB constraint). Status is recomputed by the RPC from amounts after every money operation:

| Condition (after operation) | Status |
|---|---|
| bill voided | `void` |
| not yet settled (no settlement performed, or settlement undone by payment void without a due record) | `open` |
| `due_amount = 0` and `written_off_amount = 0` | `paid` |
| `due_amount = 0` and `written_off_amount > 0` | `written_off` |
| `due_amount > 0` and `paid_amount > 0` | `partially_paid` |
| `due_amount > 0` and `paid_amount = 0` | `due` |

### 0.4 Due lifecycle

```mermaid
stateDiagram-v2
  [*] --> open: Created at settlement (reason required)
  open --> open: Partial collection (owner)
  open --> settled: Outstanding reaches 0 by collection
  open --> written_off: Owner writes off (reason)
  settled --> open: A collection payment is voided
  settled --> [*]
  written_off --> [*]
```

---

## 1. Authentication

### W-01 Login and routing (all users)

1. User opens the app (installed PWA or URL) → **Login** screen (`/login`).
2. Types mobile number in the `+880` field (numeric keypad). It is formatted live as `1712-345678`.
3. Types password (show/hide eye button, "123" keypad toggle).
4. Taps **প্রবেশ করুন / Log in** (56 px).
5. Client normalizes the phone to `+8801712345678`, derives the identifier `8801712345678@<auth-domain>` and calls `supabase.auth.signInWithPassword`.
6. On failure: shake animation + "ফোন নম্বর বা পাসওয়ার্ড ভুল / Phone or password is wrong". Never reveal which part is wrong.
7. On success: `rpc get_my_context` → profile, platform-admin flag, memberships.
8. Routing per [SECURITY_MODEL.md §2](SECURITY_MODEL.md#2-authentication-workflow): blocked → Blocked screen; must change → Change Password; 0 workspaces → No-access screen; 1 → open it; 2+ → Workspace Picker (last used preselected).
9. Role landing: admin `/admin`, owner `/owner`, waiter `/waiter`, chef `/kitchen`.

**Taps:** 1 (plus typing). Returning users stay logged in and land directly on their screen.

### W-02 Workspace switch (multi-restaurant users)

1. More → **ওয়ার্কস্পেস বদলান / Switch workspace**.
2. Picker shows restaurant cards (logo, name, role badge) and "Platform Console" if admin.
3. Tap card → clears cache, reconnects realtime, routes to role landing.

### W-03 Change password (self)

1. More → **পাসওয়ার্ড বদলান / Change password** (or forced after login).
2. New password + confirm (min 6 characters). `supabase.auth.updateUser({ password })`.
3. `rpc clear_must_change_password` → back to landing. A success toast is spoken if audio is on.

---

## 2. Platform admin

### W-10 Create restaurant

1. `/admin/restaurants` → **+ নতুন রেস্টুরেন্ট / New Restaurant**.
2. Form: restaurant name, owner name, owner phone, restaurant contact number, location/address, initial owner password (with "generate" helper), monthly fee (default from system settings), account creation date (default today), status (default active).
3. **Create** → Edge Function `admin-create-restaurant`:
   1. Validate input. Normalize phones.
   2. Look up the owner phone in `user_profiles`. If found → **link** (no password change, UI warns "existing user, they keep their password"). If not → create Auth user (synthetic identifier, `email_confirm: true`) + profile.
   3. Call DB function `admin_provision_restaurant(...)` in one transaction: `restaurants` (random immutable `menu_code`), `restaurant_settings` (defaults), `restaurant_secrets` row, owner `restaurant_memberships`, current-month `subscription_records`, audit `restaurant.create`.
   4. If step 3 fails and the Auth user was newly created → delete that Auth user (compensation).
4. Success screen: restaurant summary + owner phone + temporary password (shown **once**, copy button) + public menu link.
5. Admin hands credentials to the owner by phone or in person.

### W-11 Suspend / archive / restore

1. Restaurant detail → **Status** section → Suspend / Archive / Restore.
2. Confirm dialog with mandatory reason (chips: Fee unpaid, Owner request, Closed business, Other).
3. `rpc admin_set_restaurant_status(restaurant_id, status, reason)` → audit `restaurant.status_change`.
4. Effect: all staff of that restaurant lose data access instantly (RLS). Their apps show the "Account suspended" screen on the next request or focus. The public menu shows "temporarily unavailable". Restore reverses this.

### W-12 Monthly fee records

1. `pg_cron` on the 1st of each month at 00:10 Asia/Dhaka creates `subscription_records` (unpaid, `amount_due = restaurants.monthly_fee`) for active restaurants. The **Generate this month** button runs the same function idempotently.
2. Admin opens `/admin/fees` (month view) or the restaurant → Fees tab.
3. **Record payment**: amount, paid date, method, note → status recalculated (unpaid / partially_paid / paid). **Waive** with note.
4. Suspended restaurants still accrue records only if the admin chooses "generate for suspended" (default: skip).

### W-13 Reset owner password

1. Restaurant detail → Owners → **Reset password**.
2. Confirm dialog explains: "Old password stops working, all devices logged out."
3. Edge Function `admin-reset-owner-password`: generates an 8-character temporary password (or uses admin-typed), updates the Auth user, sets `must_change_password = true`, revokes all sessions of that user and writes an audit entry.
4. Temporary password shown once. Admin calls the owner.

---

## 3. Owner

### W-20 First-run setup checklist

Shown on the owner dashboard until completed (each item links to its screen):

1. ☐ টেবিল যোগ করুন / Add tables
2. ☐ মেনু ক্যাটাগরি / Add menu categories
3. ☐ খাবার যোগ করুন / Add items (at least 3)
4. ☐ স্টাফ যোগ করুন / Add a waiter and a chef
5. ☐ মেনু ডিজাইন বাছুন / Choose menu template
6. ☐ অনুমোদন পিন সেট করুন / Set approval PIN
7. ☐ QR প্রিন্ট করুন / Print QR

### W-21 Add employee

1. Staff → **+ নতুন স্টাফ / Add staff**.
2. Role (two big tiles: 🧑‍🍳 শেফ / Chef, 🛎 ওয়েটার / Waiter), name, phone, short address, optional photo (camera/gallery → compressed), password (or **সহজ পাসওয়ার্ড বানান / Make easy password** → 6 random digits).
3. **Save** → Edge Function `staff-create`:
   - If the phone is new → create Auth user + profile + membership.
   - If the phone exists and is already a member here → `PHONE_ALREADY_MEMBER`.
   - If the phone exists elsewhere → link a new membership and keep the existing password (UI shows "this person already has an account and will log in with their existing password").
4. Success sheet: name, phone, password (once) with **Share** (Web Share API: WhatsApp/IMO/SMS) and **Copy**.

### W-22 Deactivate / reactivate / reset password employee

- **Deactivate:** Staff detail → **নিষ্ক্রিয় করুন / Deactivate** → reason (optional) → `rpc set_membership_status`. Access stops instantly. Historical attribution remains. Blocked if it would leave no active owner.
- **Reactivate:** same button toggled.
- **Reset password:** Staff detail → **পাসওয়ার্ড রিসেট / Reset password** → Edge Function `staff-reset-password` (D-33 check) → new password shown once. Optional "must change" checkbox (default off for staff).

### W-23 Menu management

1. Menu → categories list (drag handle **and** ▲▼ buttons for accessibility) → **+ ক্যাটাগরি / Category** (name bn/en).
2. Category → items → **+ খাবার / Item**: photo (camera/gallery, crop 4:3), Bangla name, English name, price (numeric keypad), category, descriptions (optional), availability.
3. Save → direct insert/update via PostgREST (RLS owner-only). Image upload goes to `menu-images` first (two variants), then the item row is saved with paths.
4. Availability switch on each row: one tap. Realtime updates waiter menus.
5. Archive: item ⋯ → **আর্কাইভ / Archive** → confirm. Restore from **Archived** filter.

### W-24 Choose template and QR

1. Menu → **মেনু ডিজাইন / Menu design** → gallery of 5 template cards (thumbnail + name).
2. Tap → full-screen live preview with the restaurant's own data (`/m/<code>?template=<key>` in an iframe) → **এটি ব্যবহার করুন / Use this design** → `restaurant_settings.menu_template_key` updated.
3. More → **QR কোড** → QR + link → **Download PNG**, **Print card (A6)**, **Share link**, **Open menu**.

### W-25 Dashboard drill-down

1. Owner dashboard cards (business day): Sales ৳, Collected ৳, Dues ৳ (all open), Orders N, Occupied X/Y.
2. Tap **Sales** or **Collected** → **Sales detail** (`/owner/sales`): date filter + tabs:
   - **টাকা গ্রহণকারী / By collector** (default): rows per employee with collected amount, payment count, method breakdown.
   - **অর্ডার গ্রহণকারী / By order creator**: orders count and gross value per employee.
   - **সব বিল / All bills**: list (bill no, table/direct, time, total, status chip).
3. Tap a collector → **Collector detail**: their payments (time, bill no, table, method, amount) → tap → **Bill detail**.
4. **Bill detail**: header snapshot, table, session open/close times, orders (number, creator, picker, status times), lines (original qty → billed qty), adjustments (before → after, reason, by, time, approval), totals, payments (amount, method, collector, time, voided?), due record, event timeline.
5. Tap **Dues** card → open dues list → due detail → **Collect** / **Write off**.
6. Tap **Occupied** → table overview (read-only session details, close forgotten table).

### W-26 Direct (manual) sale

1. Dashboard quick action **সরাসরি বিক্রি / Direct Sale**.
2. Toggle: **মেনু থেকে / From menu** (search + steppers) or **শুধু টাকা / Amount only** (keypad + short description).
3. Optional customer name. Sold-at time defaults to now (editable within today).
4. Payment section (same component as waiter settlement): Full / Partial / Due, methods, due reason.
5. **Save** → `rpc record_direct_sale` (creates bill `source=direct`, lines, payments, due, header) → receipt.

### W-27 Collect a due / write off

1. Dues list → due (customer, bill no, date, outstanding, reason).
2. **টাকা গ্রহণ / Collect** → amount (default outstanding), method → `rpc collect_due_payment` → receipt for the collection. Bill status recalculated.
3. **মওকুফ / Write off** → reason required → confirm → `rpc write_off_due`. Audited and appears in the corrections report.

### W-28 Collect payment for an open bill at the counter

1. Dashboard → **পেমেন্ট বাকি বিল / Bills awaiting payment** (or table session → bill).
2. Same settlement screen as waiter (W-36). The owner is recorded as collector.

### W-29 Void a payment (entry mistake)

1. Bill detail → payment row ⋯ → **বাতিল / Void payment** → reason required → confirm.
2. `rpc void_payment` → payment status `void`, bill amounts recomputed. If the bill has a due record its outstanding increases (re-opened if it was settled). Otherwise the bill returns to `open` so it can be settled correctly. Audited and notified in the corrections report.

---

## 4. Waiter

### W-30 First order on an available table (3 taps + item taps)

1. **Tables** (`/waiter`) → tap a green **খালি / Available** table.
2. **Menu** opens for that table: category chips → tap **+** on items (each tap +1, haptic tick).
3. Optional: tap the item name → **customization sheet**: preset chips (ঝাল বেশি / Extra spicy, চিজ বেশি / Extra cheese, লবণ কম / Less salt, পেঁয়াজ ছাড়া / No onion…), short note, quantity → **যোগ করুন / Add**. A different customization creates a separate line.
4. Cart bar: "৩টি আইটেম · ৳ ৮৫০ — **দেখুন / Review**".
5. **Review**: lines, steppers, remove, order note, big table label → **✓ অর্ডার নিশ্চিত / Confirm Order**.
6. `rpc place_order(restaurant_id, table_id, items, note, idempotency_key)`:
   - locks the table row; finds or **opens** the session;
   - validates items (active, available, belong to restaurant); snapshots names + prices;
   - assigns the daily order number; inserts order + items; status event `new`.
7. **Success** screen (check animation ≤ 400 ms): "অর্ডার #102 রান্নাঘরে পাঠানো হয়েছে / Order #102 sent to kitchen" with **আরও অর্ডার / Take More Order** · **বিল তৈরি / Make Bill** · **টেবিলে ফিরুন / Back to tables**.
8. Table turns red **ব্যস্ত / Occupied** on every device (realtime).

**Error branches**

- `ITEM_UNAVAILABLE`: sheet lists the unavailable items with **সরিয়ে দিন / Remove them** → back to review.
- Network failure → "ইন্টারনেট নেই / No internet" with **আবার চেষ্টা / Try again**. The same idempotency key is reused, so a duplicate order is impossible.

### W-31 Take more order / continue another waiter's table

1. From the success screen **or** Tables → tap a red table → **Session** screen: orders list (each: number, creator, status badge, items), bills, elapsed time.
2. **+ আরও অর্ডার / Take More Order** → Menu → Review → Confirm → new order (`place_order` with the open session). Attributed to *this* waiter.
3. Any waiter can do this on any open session.

### W-32 Adjust an order before billing (customer changed their mind)

1. Session → order card → **পরিবর্তন / Change** → line list with − steppers (only decrease) and **সরান / Remove**.
2. Reason chips (required): কাস্টমার বাতিল / Customer cancelled, ভুল এন্ট্রি / Wrong entry, শেষ হয়ে গেছে / Out of stock, অন্য / Other (+ note).
3. If the order status is `ready`/`picked_up` and the policy is `owner_pin` → **PinPad** "মালিকের পিন / Owner PIN" → `rpc verify_approval_pin` → grant (single use, 10 min).
4. **সংরক্ষণ / Save** → `rpc adjust_order_items(order_id, adjustments, approval_grant_id, idempotency_key)`.
5. Kitchen: if `new`/`preparing`, the ticket updates live with strikethrough + **পরিবর্তন / Changed** + sound. If all lines are 0 → order `cancelled` → ticket fades out with **বাতিল / Cancelled**.

### W-33 Ready order pickup (any waiter)

1. Ready alert: sound + vibration + top banner "অর্ডার #101 তৈরি · টেবিল 04" (+ Web Push in phase 8).
2. Tap banner → **Ready** screen: cards with order number, table, items, "অর্ডার নিয়েছেন / Ordered by: Rahim", minutes since ready.
3. Tap **✋ নিয়ে গেছি / Picked Up** (64 px) → `rpc mark_order_picked_up(order_id)`.
4. Success: card slides out. Other waiters' cards disappear with toast "করিম নিয়ে গেছেন / Picked up by Karim".
5. Race: if two waiters tap simultaneously, one succeeds and the other sees `ORDER_ALREADY_PICKED_UP` rendered as the same friendly toast, not an error.

### W-34 Make bill with adjustments (the water bottle case)

1. Session → **🧾 বিল তৈরি / Make Bill**.
2. **Select orders**: unbilled orders as cards, all checked. Uncheck to split (bill some orders now, others later).
3. Each line shows qty, unit price and line total. Tap a line → **adjust sheet**:
   - Quantity stepper (down only), e.g. Water × 2 → 1.
   - Reason chips (required): **খাওয়া হয়নি / Not consumed** (default highlight for served items), ভুল এন্ট্রি / Wrong entry, কাস্টমার বাতিল / Customer cancelled, শেষ হয়ে গেছে / Out of stock, মান খারাপ / Quality issue, অন্য / Other (+note).
   - The sheet shows the stage badge: `রান্নার আগে / Before kitchen`, `রান্না চলছে / In kitchen` (kitchen will be alerted) or `পরিবেশিত / Served`.
   - **Served + policy `owner_pin`:** a PinPad appears: "মালিকের অনুমোদন দরকার / Owner approval needed". Owner types PIN → `rpc verify_approval_pin` → ✓ "অনুমোদিত / Approved". Wrong PIN → shake + attempts left. After 5 failures → locked 10 min.
4. Running total updates locally (preview). Adjusted lines show `2 → 1` and removed lines show strikethrough.
5. **বিল তৈরি / Generate Bill** → `rpc create_bill(session_id, order_ids, adjustments, approval_grant_id, idempotency_key)`:
   - locks session, orders (id order); verifies orders unbilled, in session, not cancelled;
   - applies adjustments (rules + approval), writes `order_item_adjustments`, alerts kitchen if `preparing`;
   - computes subtotal, VAT, service charge, rounding, total; snapshots header + table label;
   - inserts bill + bill items (including zero-quantity lines marked removed); sets `orders.bill_id`;
   - notifies owners for served corrections.
6. **Bill** screen: printable bill preview → **৳ টাকা গ্রহণ / Receive Payment** (primary), **বাতিল / Cancel bill** (secondary, confirm + reason), **প্রিন্ট / Print**.

### W-35 Cancel (void) an open bill

1. Bill screen → **বাতিল / Cancel bill** → reason chips (ভুল বিল / Wrong bill, আরও অর্ডার আছে / More orders coming, অন্য / Other).
2. `rpc void_bill` (only when no valid payments) → orders return to unbilled. Adjustments remain (they describe consumption, not the bill). Owners are notified.

### W-36 Payment (settlement)

1. Bill → **৳ টাকা গ্রহণ / Receive Payment** → **Payment** screen. Large total due at top.
2. Three option cards:
   - **✅ সম্পূর্ণ পরিশোধ / Fully Paid**
     - Method chips (নগদ / Cash default, bKash, Nagad, Rocket, Card, Bank, Other).
     - Cash: optional **কত টাকা দিয়েছেন? / Amount given** keypad → **ফেরত দিন / Give change: ৳150** in huge digits.
     - Mobile banking: optional TrxID field.
     - **দুইভাবে / Split** link → adds a second line (e.g. ৳500 Cash + ৳350 bKash). Lines must sum to the total for "Fully Paid".
   - **◐ আংশিক / Partially Paid**
     - Amount received (keypad) + method. Shows "বাকি থাকবে / Will remain due: ৳X".
     - Due reason chips (required): পরিচিত কাস্টমার / Regular customer, পরে দেবেন / Will pay later, টাকা কম / Short of cash, অন্য / Other (+note). Optional customer name and phone.
   - **⏳ বাকি / Due**
     - No amount. Due reason (required) + optional customer name/phone.
3. **নিশ্চিত করুন / Confirm** → `rpc settle_bill(bill_id, payments[], due, idempotency_key)`:
   - locks bill; checks `open`; validates Σ payments ≤ total, due info present iff balance remains;
   - inserts payments (collector = caller, `remaining_due_after` snapshots), due record if needed;
   - updates bill amounts + status; notifies owners if a due was created.
4. **Receipt** screen: bill + payments + stamp **পরিশোধিত / PAID**, **আংশিক / PARTIAL** or **বাকি / DUE** + actions: **প্রিন্ট / Print**, **টেবিলে ফিরুন / Back to table**, and, if the close guards pass, a big **টেবিল খালি / TABLE IS EMPTY NOW**.

### W-37 Close the table

1. Receipt or Session screen → **🟢 টেবিল খালি / TABLE IS EMPTY NOW**.
2. If guards fail, the button stays visible but disabled-looking with the reason and a shortcut:
   - "২টি অর্ডারের বিল হয়নি / 2 orders not billed" → **বিল তৈরি / Make Bill**
   - "বিলের টাকা নেওয়া হয়নি / Bill not settled" → **টাকা গ্রহণ / Receive Payment**
   - "অর্ডার #104 এখনও রান্নাঘরে / Order #104 still in kitchen" → **দেখুন / View**
3. Confirm dialog: "টেবিল 04 খালি করবেন? / Mark Table 04 as empty?" **হ্যাঁ, খালি / Yes, empty** · **না / No**.
4. `rpc close_table_session(session_id, idempotency_key)` → session `closed`. Table turns green everywhere with a soft colour transition.

---

## 5. Chef

### W-40 Kitchen board

1. Chef logs in once on the kitchen device → `/kitchen` (dark theme, wake lock on, sound unlocked by the first tap, "শব্দ চালু / Sound on" indicator).
2. New order arrives (realtime) → ticket animates in at the end of **নতুন / New** (oldest first) + chime + vibration + optional voice "নতুন অর্ডার, টেবিল চার".
3. Ticket: `#101` and **টেবিল 04** large, elapsed `৩ মি`, lines `Burger × 2` with customization chips (yellow, high contrast), order note.
4. Tap **🔥 রান্না শুরু / Start Preparing** (64 px) → `rpc start_order_preparation` (optimistic move to **রান্না হচ্ছে / Preparing**) → snackbar **ফিরিয়ে নিন / Undo** (15 s).
5. Tap **✅ তৈরি / Ready** → `rpc mark_order_ready` → ticket moves to the "pickup waiting" strip → waiters notified → snackbar Undo (15 s).
6. Changes from waiters: changed lines get strikethrough + **পরিবর্তন / Changed** badge + "changed" sound. Cancelled orders show a **বাতিল / Cancelled** overlay for 5 s, then disappear.
7. Picked-up orders leave the strip with a subtle fade.

### W-41 Kitchen undo

1. Within 15 s of a status change, tap **ফিরিয়ে নিন / Undo** → `rpc revert_order_status(order_id)`.
2. Allowed only if the same user made the last transition < 15 s ago and the order is not picked up. Ready alerts are resolved for waiters.

---

## 6. Customer

### W-50 View menu by QR

1. Customer scans the table-card QR → `https://<domain>/m/k7p2qx`.
2. `menu.html` loads (tiny bundle) → one call `rpc get_public_menu('k7p2qx')` → template chunk loads → renders.
3. Header (logo, name, tagline, address, tap-to-call) → sticky category chips → items (image, names, price, description). Unavailable items are greyed with **এখন নেই / Not available** (if the owner enabled showing them).
4. Tap item → bottom sheet with large image and full description.
5. Language toggle **বাংলা | EN**.
6. Suspended/archived/unknown code → friendly page "মেনু এখন পাওয়া যাচ্ছে না / Menu not available right now" (no details leaked).

---

## 7. Concurrency scenarios (expected behaviour)

| Scenario | Outcome |
|---|---|
| Two waiters confirm first orders on the same available table at the same moment | Both orders land in **one** session. Table row lock + unique open-session index |
| Waiter double-taps Confirm Order | One order. The second call returns the same response (idempotency key) |
| Two waiters press Make Bill for the same orders | The first succeeds. The second gets `ORDER_ALREADY_BILLED` → screen refreshes to the existing bill |
| Network drops after Confirm Payment is sent | The retry with the same key returns the original settlement result. No duplicate payment |
| Chef marks Ready while a waiter reduces an item | Row lock serializes them. If the adjustment lands after Ready it becomes a served correction and needs approval (`APPROVAL_REQUIRED` is returned, UI asks for PIN) |
| Waiter closes the table while another waiter is placing an order | Lock order table → session. One wins. If the close won, the order opens a new session. If the order won, close fails with `SESSION_HAS_UNBILLED_ORDERS` |
| Owner deactivates a waiter mid-shift | The waiter's next request returns no rows / `FORBIDDEN`. The app shows the blocked screen. Their past actions stay attributed |
| Restaurant suspended during service | All staff blocked at the next request. Data is preserved. Restore resumes exactly where they left off (open sessions stay open) |
