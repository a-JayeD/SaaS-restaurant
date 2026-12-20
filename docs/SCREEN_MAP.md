# Screen Map

> Every screen in v1: route, role, purpose, primary action, data source and realtime needs. Flows: [USER_WORKFLOWS.md](USER_WORKFLOWS.md) · Components: [UI_UX_DESIGN_SYSTEM.md](UI_UX_DESIGN_SYSTEM.md).
> Screen IDs (`S-…`) are referenced in tickets and tests.

---

## 1. Global navigation

```mermaid
flowchart TD
  QR["Customer scans QR"] --> PUB["S-PUB-01 Public menu /m/:menuCode"]

  START["App open"] --> LOGIN["S-AUTH-01 Login /login"]
  LOGIN --> CTX{"get_my_context"}
  CTX -->|"inactive / suspended"| BLOCK["S-AUTH-04 Blocked /blocked"]
  CTX -->|"must change password"| CHPW["S-AUTH-03 Change password /change-password"]
  CHPW --> CTX
  CTX -->|"2+ workspaces"| WS["S-AUTH-02 Workspace picker /workspace"]
  CTX -->|"platform admin"| ADM["S-ADM-01 Admin dashboard /admin"]
  CTX -->|"owner"| OWN["S-OWN-01 Owner dashboard /owner"]
  CTX -->|"waiter"| WTR["S-WTR-01 Tables /waiter"]
  CTX -->|"chef"| KIT["S-KIT-01 Kitchen board /kitchen"]
  WS --> ADM
  WS --> OWN
  WS --> WTR
  WS --> KIT
```

### Bottom navigation per role

| Role | Items (left → right) |
|---|---|
| Platform Admin | ড্যাশবোর্ড / Dashboard · রেস্টুরেন্ট / Restaurants · ফি / Fees · সেটিংস / Settings |
| Owner | হোম / Home · বিক্রি / Sales · টেবিল / Tables · মেনু / Menu · সেটিংস / Settings |
| Waiter | টেবিল / Tables · তৈরি / Ready (badge) · অর্ডার / Orders · সেটিংস / Settings |
| Chef | No bottom nav. Single full-screen board with a settings sheet |

The header of every main screen holds the language choice (বাং · EN · both).

Sub-screens in a task flow hide the bottom nav and show a `BottomActionBar` instead.

## 2. Public & authentication

| ID | Screen | Route | Purpose | Primary action | Data | Realtime |
|---|---|---|---|---|---|---|
| S-PUB-01 | Public menu | `/m/:menuCode` | Customer browses menu in the selected template | — (browse) | `rpc get_public_menu` (anon) | — |
| S-PUB-02 | Menu unavailable | `/m/:menuCode` (state) | Unknown code or suspended/archived restaurant | — | same | — |
| S-PUB-03 | Template preview | `/m/:menuCode?template=key` | Preview any template with a ribbon | — | same | — |
| S-AUTH-01 | Login | `/login` | Phone + password login. Language toggle. Install prompt | **প্রবেশ করুন / Log in** | Supabase Auth | — |
| S-AUTH-01a | Forgot password (sheet) | — | Explains who resets passwords. Shows support phone | Call support (owners) | `system_settings.support_phone` | — |
| S-AUTH-02 | Workspace picker | `/workspace` | Choose restaurant (or Platform Console) | Tap a workspace card | `get_my_context` | — |
| S-AUTH-03 | Change password | `/change-password` | Forced or voluntary password change | **সংরক্ষণ / Save** | `auth.updateUser`, `rpc clear_must_change_password` | — |
| S-AUTH-04 | Blocked / no access | `/blocked` | Profile/membership inactive or restaurant suspended | **লগআউট / Log out** | `get_my_context` | — |

## 3. Platform admin

| ID | Screen | Route | Purpose | Primary action | Data | Realtime |
|---|---|---|---|---|---|---|
| S-ADM-01 | Dashboard | `/admin` | Counts by status, this month's fees collected/outstanding, recent restaurants | + New restaurant | `rpc admin_platform_summary` | — |
| S-ADM-02 | Restaurants list | `/admin/restaurants` | Search, filter (status, fee status) | + New restaurant | `rpc admin_list_restaurants` | — |
| S-ADM-03 | Create restaurant | `/admin/restaurants/new` | All creation fields (FR-ADM-01) | **তৈরি করুন / Create** | Edge `admin-create-restaurant` | — |
| S-ADM-03a | Created (success) | — | Shows owner credentials once + menu link | Copy credentials | — | — |
| S-ADM-04 | Restaurant detail | `/admin/restaurants/:id` | Tabs: Info · Owners · Fees · Status · Activity | Contextual per tab | `restaurants`, `rpc admin_restaurant_status`, `subscription_records`, platform `audit_logs` | — |
| S-ADM-05 | Edit restaurant | `/admin/restaurants/:id/edit` | Edit legal info (menu code read-only) | **সংরক্ষণ / Save** | `restaurants` update (RLS admin) | — |
| S-ADM-06 | Change status (dialog) | — | Suspend / Archive / Restore with reason | Confirm | `rpc admin_set_restaurant_status` | — |
| S-ADM-07 | Reset owner password (dialog) | — | Temporary password, revoke sessions | Confirm | Edge `admin-reset-owner-password` | — |
| S-ADM-08 | Fees month view | `/admin/fees` | All restaurants for a month: due/paid/status | Record payment | `subscription_records` | — |
| S-ADM-09 | Record fee payment (sheet) | — | Amount, date, method, note / waive | **সংরক্ষণ / Save** | `subscription_records` update | — |
| S-ADM-10 | Settings | `/admin/settings` | Support phone, default fee, banner; account (change password, install app, log out) | **সংরক্ষণ / Save** | `system_settings` | — |
| S-ADM-11 | ~~More~~ | `/admin/more` → `/admin/settings` | Removed (D-67) | — | — | — |

## 4. Owner

| ID | Screen | Route | Purpose | Primary action | Data | Realtime |
|---|---|---|---|---|---|---|
| S-OWN-01 | Dashboard | `/owner` | KPI cards (sales, collected, dues, orders, occupied), bills awaiting payment, recent corrections, setup checklist, quick actions | — | `rpc report_daily_summary`, open bills, corrections count | bills, payments, table_sessions, orders → throttled refetch (5 s) |
| S-OWN-02 | Sales detail | `/owner/sales?from&to&tab` | Tabs: By collector · By order creator · All bills. Method breakdown | Date filter | `rpc report_collections_by_collector`, `report_orders_by_creator`, `report_bills` | payments (today only) |
| S-OWN-03 | Collector detail | `/owner/sales/collector/:userId` | Payments by one collector | — | `rpc report_bills(collector)` | — |
| S-OWN-04 | Creator detail | `/owner/sales/creator/:userId` | Orders by one creator | — | `rpc report_orders_by_creator(detail)` | — |
| S-OWN-05 | Bill detail | `/owner/bills/:billId` | Full bill (FR-OWN-RPT-05) with timeline. Void payment action | Print / Void payment (⋯) | `rpc get_bill_detail` | payments, bills (this bill) |
| S-OWN-06 | Bills awaiting payment | `/owner/bills/open` | Open bills across tables | Tap → settle | `bills` where open | bills |
| S-OWN-07 | Settle bill | `/owner/bills/:billId/pay` | Shared settlement component (owner as collector) | **নিশ্চিত করুন / Confirm** | `rpc settle_bill` | — |
| S-OWN-08 | Dues list | `/owner/dues` | Open dues (customer, bill, age, outstanding), filter settled/written off | Tap → due detail | `due_records` | — |
| S-OWN-09 | Due detail | `/owner/dues/:dueId` | Due info + bill link + collections history | **টাকা গ্রহণ / Collect** · Write off (danger) | `due_records`, `payments` | — |
| S-OWN-10 | ~~Direct sale~~ | — | Removed (D-68) | — | — | — |
| S-OWN-11 | Receipt | `/owner/receipts/:billId` | Receipt after collection | Print | `rpc get_bill_detail` | — |
| S-OWN-12 | Tables overview | `/owner/tables` | Live table grid (read-only ops) + Manage toggle | Manage tables | `rpc get_table_overview` | table_sessions, orders |
| S-OWN-13 | Session view | `/owner/tables/:tableId` | Orders, bills, payments of the open session. Close forgotten table | টেবিল খালি / Table empty (guarded) | session, orders, bills | orders, bills (session) |
| S-OWN-14 | Manage tables | `/owner/tables/manage` | Add, rename, reorder, deactivate | + Table | `restaurant_tables` | — |
| S-OWN-15 | Menu | `/owner/menu` | Categories with item counts. Reorder | + Category | `menu_categories`, `menu_items` | — |
| S-OWN-16 | Category items | `/owner/menu/categories/:id` | Items with availability switches | + Item | `menu_items` | — |
| S-OWN-17 | Item form | `/owner/menu/items/new`, `/owner/menu/items/:id` | Photo, names, descriptions, price, category, availability, archive | **সংরক্ষণ / Save** | `menu_items`, Storage | — |
| S-OWN-18 | Archived items | `/owner/menu/archived` | Restore items/categories | Restore | `menu_items` archived | — |
| S-OWN-19 | Menu design | `/owner/menu/templates` | 5 template cards with thumbnails | Tap → preview | `menu_templates`, settings | — |
| S-OWN-20 | Template preview | `/owner/menu/templates/:key` | Live iframe of `/m/:code?template=key` | **এটি ব্যবহার করুন / Use this design** | settings update | — |
| S-OWN-21 | QR code | `/owner/qr` | QR + link, download PNG, A6 print card, share | **ডাউনলোড / Download** | `restaurants.menu_code` | — |
| S-OWN-22 | Staff list | `/owner/staff` | Staff with role/status badges | + Staff | memberships + profiles | — |
| S-OWN-23 | Add staff | `/owner/staff/new` | Role tiles, name, phone, address, photo, password | **সংরক্ষণ / Save** | Edge `staff-create` | — |
| S-OWN-23a | Staff created (success) | — | Credentials once + Share | Share | — | — |
| S-OWN-24 | Staff detail | `/owner/staff/:membershipId` | Edit, reset password, deactivate/reactivate | **সংরক্ষণ / Save** | memberships, Edge `staff-update-identity`, `staff-reset-password`, `rpc set_membership_status` | — |
| S-OWN-25 | Corrections | `/owner/corrections?from&to` | Adjustments (served highlighted), voided bills/payments, write-offs | — | `rpc report_corrections` | — |
| S-OWN-26 | Settings | `/owner/settings` | কাস্টমাইজ অপশন, branding, PIN, business day, VAT/SC, late threshold, public menu options, receipt footer; account (change password, install app, log out). Staff, QR and corrections are tiles on Home | **সংরক্ষণ / Save** | `restaurant_settings` | — |
| S-OWN-27 | Approval PIN | `/owner/settings/pin` | Set/change PIN. Choose policy (owner_pin / reason_only) | **সংরক্ষণ / Save** | `rpc set_approval_pin`, settings | — |
| S-OWN-28 | কাস্টমাইজ অপশন / Customize options | `/owner/settings/presets` | Add/edit/reorder the quick options waiters pick from (bn/en) | **সংরক্ষণ / Save** | settings JSON | — |
| S-OWN-29 | Branding | `/owner/settings/branding` | Logo, cover, display names, tagline | **সংরক্ষণ / Save** | settings + Storage | — |
| S-OWN-30 | ~~More~~ | `/owner/more` → `/owner/settings` | Removed (D-67) | — | — | — |
| S-OWN-31 | Food library | `/owner/menu/library` | 78 ready dishes by group, with photo and search. Tap a dish, type the price, change the text if needed | **মেনুতে যোগ করুন / Add to menu** | `menu_items`, `menu_categories` | — |

## 5. Waiter

| ID | Screen | Route | Purpose | Primary action | Data | Realtime |
|---|---|---|---|---|---|---|
| S-WTR-01 | Tables (home) | `/waiter` | Table grid, filters, ready banner | Tap table | `rpc get_table_overview` | table_sessions, orders, notifications |
| S-WTR-02 | Session | `/waiter/tables/:tableId` | Orders (all waiters), bills, elapsed time, close guards | **আরও অর্ডার / Take More Order** · **বিল তৈরি / Make Bill** · টেবিল খালি / Table empty | session, orders + items, bills | orders, order_items, bills (session) |
| S-WTR-03 | Menu picker | `/waiter/tables/:tableId/order` | Category chips, items, steppers, search, cart bar | **দেখুন / Review** | `menu_categories`, `menu_items` (cached) | menu_items availability (optional, via refetch on focus) |
| S-WTR-03a | Customization sheet | — | Preset chips + note + qty | **যোগ করুন / Add** | settings presets | — |
| S-WTR-04 | Order review | `/waiter/tables/:tableId/order/review` | Lines, qty, remove, note, big table label | **✓ অর্ডার নিশ্চিত / Confirm Order** | cart (local) → `rpc place_order` | — |
| S-WTR-05 | Order sent (success) | `/waiter/tables/:tableId/order/sent` | Order number + next actions | **আরও অর্ডার / Take More Order** · **বিল তৈরি / Make Bill** | — | — |
| S-WTR-06 | Edit order (adjust) | `/waiter/orders/:orderId/adjust` | Reduce/remove lines with reason. PIN if served | **সংরক্ষণ / Save** | `rpc adjust_order_items`, `verify_approval_pin` | orders (this order) |
| S-WTR-07 | Make bill: select & adjust | `/waiter/tables/:tableId/bill` | Select unbilled orders, adjust lines, preview total | **বিল তৈরি / Generate Bill** | session orders → `rpc create_bill` | orders (session) |
| S-WTR-07a | Adjust sheet | — | Down-only stepper, reason chips, stage badge, PinPad | **ঠিক আছে / Done** | `rpc verify_approval_pin` | — |
| S-WTR-08 | Bill | `/waiter/bills/:billId` | Bill preview | **৳ টাকা গ্রহণ / Receive Payment** · Cancel bill · Print | `bills`, `bill_items` | bills (this bill) |
| S-WTR-09 | Payment | `/waiter/bills/:billId/pay` | Fully paid / Partial / Due, methods, split, cash change helper, due reason | **নিশ্চিত করুন / Confirm** | `rpc settle_bill` | — |
| S-WTR-10 | Receipt | `/waiter/bills/:billId/receipt` | Receipt with status stamp | **টেবিল খালি / TABLE IS EMPTY NOW** (if guards pass) · Print · Back to table | bill + payments | — |
| S-WTR-11 | Table empty (dialog) | — | Simple confirmation | **হ্যাঁ, খালি / Yes, empty** | `rpc close_table_session` | — |
| S-WTR-12 | Ready orders | `/waiter/ready` | Ready cards from all tables | **✋ নিয়ে গেছি / Picked Up** | notifications + orders (ready) | notifications, orders |
| S-WTR-13 | Active orders | `/waiter/orders` | All non-picked-up orders across tables, grouped by status | Tap → session | orders | orders |
| S-WTR-14 | Settings | `/waiter/settings` | Who is logged in, change password, install app, log out (switch workspace if there is more than one) | — | — | — |

## 6. Kitchen

| ID | Screen | Route | Purpose | Primary action | Data | Realtime |
|---|---|---|---|---|---|---|
| S-KIT-01 | Kitchen board | `/kitchen` | Phone: tabs New / Preparing. Tablet: two columns + "waiting for pickup" strip | Per ticket: **🔥 রান্না শুরু / Start Preparing** or **✅ তৈরি / Ready** | orders (new, preparing, ready < 30 min) + items | orders, order_items, notifications (changed/cancelled) |
| S-KIT-02 | Kitchen account (sheet) | — | Change password, install app, log out | — | — | — |

## 7. Shared states (apply to every screen)

| State | Treatment |
|---|---|
| Loading | Skeleton after 300 ms. Button spinners for actions |
| Empty | EmptyState with illustration + one action (e.g. "এখনও কোনো টেবিল নেই / No tables yet" → + Table) |
| Offline | OfflineBanner. Writes show "ইন্টারনেট নেই / No internet" + **আবার চেষ্টা / Try again** (same idempotency key) |
| Error | Bilingual message from the error catalog + fix action. Never raw codes |
| Access lost mid-session | Redirect to S-AUTH-04 with the reason (deactivated / suspended) |
| Update available | Non-blocking chip in the TopBar. Deferred while in an order/bill/payment flow |

## 8. Screen count summary

| Area | Screens (incl. sheets/dialogs) |
|---|---|
| Public | 3 |
| Auth | 5 |
| Platform admin | 12 |
| Owner | 31 |
| Waiter | 16 |
| Kitchen | 2 |
| **Total** | **69** |
