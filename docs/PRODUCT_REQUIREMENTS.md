# Product Requirements

> Restaurant OS: installable PWA for restaurants in Bangladesh
> Status: v1 implemented (Prompt 2) · Owner: Platform operator · Last updated: 2026-11-30 · Implementation status: [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md)

---

## 1. Vision

A restaurant's whole day (taking orders, cooking, serving, billing, collecting money) runs from ordinary Android phones. The system is simple enough for a waiter who reads Bangla slowly and polished enough that an owner is proud to show customers the digital menu.

**Product principles**

1. **Fast in a rush.** Every frequent action takes three taps or fewer and needs almost no typing.
2. **Understandable without reading.** Every important action has an icon, a Bangla label, an English helper label and, where possible, a vibration.
3. **Money is sacred.** Totals are always server-computed, every change is attributed, nothing is silently deleted, and double taps never double-charge.
4. **Beautiful but never in the way.** It is premium and glassy, yet still smooth on a ৳12,000 phone in a dim kitchen.
5. **Small and reliable over big and fragile.** Each feature must earn its place.

## 2. Goals and non-goals

### Goals (v1)

- G1. Platform admin can onboard a restaurant in under 5 minutes.
- G2. Owner can set up tables, menu and staff on their own phone in under 30 minutes.
- G3. Waiter goes from table to confirmed order in under 30 seconds for a 3-item order.
- G4. Kitchen sees a new order within 2 seconds (p95) of confirmation.
- G5. Owner sees today's sales, cash collected, dues and who collected what, with drill-down to any bill.
- G6. Customer opens the restaurant's menu from a QR code in under 3 seconds on 4G with no install.
- G7. Multi-tenant from day one, so adding the next restaurant is configuration rather than code.

### Non-goals (v1)

- Customer ordering or online payment from the public menu.
- Payment gateway integration (bKash/Nagad API). Methods are *recorded*, not processed.
- Inventory, recipes, purchasing, accounting ledgers, payroll, attendance.
- Thermal/Bluetooth printer drivers. Browser print and on-screen receipts only.
- Offline order taking. The app shell works offline, but writes require connectivity.
- Discounts, coupons, loyalty, reservations, delivery-platform integration.
- Online subscription billing for restaurants. Fee records are kept manually by the admin.

See [IMPLEMENTATION_ROADMAP.md](IMPLEMENTATION_ROADMAP.md#7-deferred-features-backlog) for the deferred backlog.

## 3. Users and personas

| Persona | Context | Needs | Design implications |
|---|---|---|---|
| **Platform Admin**: the operator/founder | Laptop or phone, technical | Onboard restaurants, suspend non-payers, keep fee records, reset owner passwords | Data-dense tables are fine, but keep them clean |
| **Owner**: *Kamal*, runs a 12-table restaurant in Mirpur | Sits at the cash counter, uses Facebook and bKash daily, mid-range Android | Know today's money, trust staff numbers, update menu prices quickly, collect due payments | Big numbers, drill-down, simple forms, money-first dashboard |
| **Waiter**: *Rubel*, 22, finished class 8 | Cheap Android (2–3 GB RAM), moving constantly, one hand busy, noisy room | Find the table, add items, send to kitchen, bill and collect money without mistakes | Large targets, icons + Bangla, minimal typing, sound/vibration feedback, consistent button placement |
| **Chef**: *Selim*, 38 | Phone or tablet mounted on the kitchen wall, wet or greasy hands, heat, poor light | See what to cook and for which table, press one button | Huge text, high contrast, dark theme, exactly one primary button per ticket, screen stays on |
| **Customer** | Any phone, scans QR at the table | See dishes, prices, photos and availability quickly | Lightweight page, lazy images, no login, no install |

## 4. Scope summary (v1)

| Area | In scope |
|---|---|
| Authentication | One login screen (phone + password), automatic role routing, workspace selection for multi-restaurant users, no public registration |
| Platform admin | Restaurants CRUD (soft), status (active/suspended/archived), monthly fee ledger, owner password reset, platform settings |
| Owner | Staff, menu (categories, items, images, bilingual text, availability), tables, 5 menu templates, QR, dashboard and reports, direct (manual) sales, dues, corrections, settings |
| Waiter | Table overview, ordering with customizations, multiple orders per table, ready-order pickup, billing with adjustments, payments (full/partial/due/split), receipt, close table |
| Chef | Kitchen board with two actions (Start Preparing, Ready) and an undo safety net |
| Customer | Public menu by QR in the chosen template |
| Cross-cutting | Bangla/English/both, optional audio assistance, realtime updates, PWA install, audit trail |

## 5. Functional requirements

Priority: **M** = must for v1, **S** = should for v1 (may slip to v1.1), **L** = later.

### 5.1 Authentication and access (AUTH)

| ID | Requirement | P |
|---|---|---|
| FR-AUTH-01 | One login screen for all authenticated users: Bangladeshi mobile number + password. No role selection. | M |
| FR-AUTH-02 | Accept `01XXXXXXXXX`, `+8801XXXXXXXXX` and `8801XXXXXXXXX`. Normalize to E.164 `+8801[3-9]XXXXXXXX`. Show the input with a fixed `+880` prefix and a numeric keypad. | M |
| FR-AUTH-03 | No public sign-up anywhere. Accounts are created only by the platform admin (owners) or owners (waiters/chefs). | M |
| FR-AUTH-04 | After login, resolve the user's permissions and redirect: Platform Admin → `/admin`, Owner → `/owner`, Waiter → `/waiter`, Chef → `/kitchen`. | M |
| FR-AUTH-05 | If the user has more than one active workspace (restaurant memberships, plus the Platform Console if admin), show a **workspace picker**. It lists restaurants rather than roles, and the last used workspace is preselected. | M |
| FR-AUTH-06 | Show a clear blocked screen when the profile is inactive, the membership is inactive or the restaurant is suspended/archived. Logout is the only action. | M |
| FR-AUTH-07 | Support a "must change password" flag on next login (set when an admin resets an owner password, optional for staff). | M |
| FR-AUTH-08 | "Forgot password?" opens an explanation sheet: staff ask their owner, owners contact platform support (phone from system settings). No self-service reset in v1. | M |
| FR-AUTH-09 | Sessions persist on the device until logout. Deactivation takes effect at the data layer immediately (RLS), even if a token is still valid. | M |
| FR-AUTH-10 | Login errors are generic ("ফোন নম্বর বা পাসওয়ার্ড ভুল / Phone or password is wrong") and rate limited. | M |

### 5.2 Platform admin (ADM)

| ID | Requirement | P |
|---|---|---|
| FR-ADM-01 | Create a restaurant with: restaurant name, owner name, owner phone, restaurant contact number, location/address, initial owner password, monthly fee, account creation date (defaults to today, editable for back-dating) and status (defaults to active). | M |
| FR-ADM-02 | Restaurant creation atomically creates the owner's login, profile, owner membership, default settings and an immutable public menu code. If the owner phone already belongs to an existing user, link that user as owner and do not change their password (the UI warns). | M |
| FR-ADM-03 | Edit restaurant information. The public menu code is immutable. | M |
| FR-ADM-04 | Change status: **active**, **suspended** (temporary block, e.g. unpaid fee) or **archived** (closed business, hidden from default lists). All are restorable to active. A reason is required. Financial data is never deleted. | M |
| FR-ADM-05 | List, search (name, phone, code) and filter (status, fee status) all restaurants. | M |
| FR-ADM-06 | Monthly fee ledger per restaurant: one record per month with amount due, amount paid, status (unpaid / partially paid / paid / waived), paid date, method and note. Records are auto-created on the 1st of each month for active restaurants, with a manual "generate" fallback. | M |
| FR-ADM-07 | Reset an owner's password: generate a temporary password, show it once, set must-change-password, revoke the user's existing sessions and write an audit entry. | M |
| FR-ADM-08 | View platform-level account status per restaurant: status, staff count, tables count, menu items count, last activity time, current-month fee status. **No access to individual orders, bills or payments** (D-16). | M |
| FR-ADM-09 | Manage platform settings: support phone number, default monthly fee and a maintenance banner message. | S |

### 5.3 Owner: staff (OWN-STAFF)

| ID | Requirement | P |
|---|---|---|
| FR-OWN-STAFF-01 | Add a waiter or chef: name, phone, short address, optional profile photo, role, password. Provide a "make an easy password" helper that generates 6 digits, shown once with copy/share. | M |
| FR-OWN-STAFF-02 | Edit employee details (name, phone, short address, photo, role). Phone change updates the login identifier. | M |
| FR-OWN-STAFF-03 | Deactivate or reactivate an employee. Deactivation blocks access immediately. Historical attribution stays intact. | M |
| FR-OWN-STAFF-04 | Reset an employee's password (temporary password shown once; optional "must change"). The owner may only reset passwords of users whose memberships are all in restaurants they own (D-33). | M |
| FR-OWN-STAFF-05 | An owner cannot deactivate or demote the last active owner of a restaurant. | M |

### 5.4 Owner: menu (OWN-MENU)

| ID | Requirement | P |
|---|---|---|
| FR-OWN-MENU-01 | Create, rename, reorder, hide and archive categories with Bangla and English names. At least one name is required. | M |
| FR-OWN-MENU-02 | Create and edit items: Bangla/English name, Bangla/English description, price (BDT), category, image, sort order. | M |
| FR-OWN-MENU-03 | Toggle availability with one tap (আছে / Available ↔ নেই / Unavailable). Unavailable items cannot be ordered and appear greyed on the public menu (configurable). | M |
| FR-OWN-MENU-04 | Archive and restore items. Archived items disappear from ordering and the public menu. Historical orders keep their snapshots. | M |
| FR-OWN-MENU-05 | Image upload from camera or gallery. The client crops to 4:3, compresses to WebP and generates 320 px and 960 px variants (D-31). | M |
| FR-OWN-MENU-06 | Price changes never alter historical orders or bills (price snapshots). | M |
| FR-OWN-MENU-07 | Select one of 5 templates and preview each with the restaurant's real data before applying. Changing templates never changes menu records. | M |
| FR-OWN-MENU-08 | Manage customization presets (e.g. ঝাল বেশি / Extra spicy, লবণ কম / Less salt). They are seeded with sensible defaults. | M |

### 5.5 Owner: tables (OWN-TBL)

| ID | Requirement | P |
|---|---|---|
| FR-OWN-TBL-01 | Add tables (label such as `04`, `VIP-1`), rename, reorder, deactivate and reactivate. Labels are unique among active tables. | M |
| FR-OWN-TBL-02 | A table with an open session cannot be deactivated. | M |
| FR-OWN-TBL-03 | Live table overview: Available (green, check icon, "খালি / Available") and Occupied (red, people icon, "ব্যস্ত / Occupied"), with elapsed time and order/bill summary. | M |
| FR-OWN-TBL-04 | View any active session read-only: orders (who created them, status), bills, payments. | M |
| FR-OWN-TBL-05 | Owner may close a forgotten session ("টেবিল খালি / TABLE IS EMPTY NOW") under the same rules as a waiter. | S |

### 5.6 Owner: sales, reports and money (OWN-RPT)

| ID | Requirement | P |
|---|---|---|
| FR-OWN-RPT-01 | Dashboard cards: today's billed sales, today's money collected, outstanding dues (all-time open), total orders today, occupied tables now (X of Y). "Today" = current business day (D-13). | M |
| FR-OWN-RPT-02 | Drill-down: Today's Sales → Detailed Sales → Payment Collector → Individual Bills → Full Bill Details. | M |
| FR-OWN-RPT-03 | Collection report attributes received money to the **employee who collected it**. | M |
| FR-OWN-RPT-04 | Separate report: orders created per employee (count, gross value of their orders). | M |
| FR-OWN-RPT-05 | Full bill details show: restaurant header, table, session times, each order with creator and picker, each item with original and billed quantity, every adjustment (before → after, reason, employee, time, approval), totals, every payment (amount, method, collector, time), due record, voids and a timeline. | M |
| FR-OWN-RPT-06 | Payment method breakdown (Cash / bKash / Nagad / Rocket / Card / Bank / Other) for cash-drawer reconciliation. | M |
| FR-OWN-RPT-07 | Date filters: Today, Yesterday, Last 7 days, This month, Custom range. | M |
| FR-OWN-RPT-08 | Corrections report: adjustments (especially served corrections), voided bills, voided payments, written-off dues. | M |
| FR-OWN-RPT-09 | Bills awaiting payment list. The owner may collect payment on existing bills at the cash counter (payment only, no ordering UI) (D-24). | M |

### 5.7 Owner: direct sales and dues (OWN-DS, OWN-DUE)

| ID | Requirement | P |
|---|---|---|
| FR-OWN-DS-01 | ~~Owner direct-sale form~~ Removed (D-68): owners do not take orders. | — |
| FR-OWN-DS-02 | Past direct sales still appear in all sales reports, marked "সরাসরি / Direct" (implemented as bills with `source = direct`, D-35). | M |
| FR-OWN-DUE-01 | Every due has a mandatory reason/note. Customer name and phone are optional. | M |
| FR-OWN-DUE-02 | Owner can view open dues, collect full or partial due payments later (attributed to the collector) and write off a due with a reason. | M |

### 5.8 Owner: QR and settings (OWN-QR, OWN-SET)

| ID | Requirement | P |
|---|---|---|
| FR-OWN-QR-01 | Show the restaurant QR code linking to `https://<domain>/m/<menu_code>`. Download as PNG and as a printable table card (A6). Share and copy the link. Regenerating never changes the URL. | M |
| FR-OWN-SET-01 | Restaurant settings: default UI language, numeral style, business-day start hour, optional VAT % and service charge % (default 0 and hidden), served-correction policy, approval PIN, customization presets, receipt footer, branding (logo, cover, tagline), show unavailable items on the public menu. | M |

### 5.9 Waiter (WTR)

| ID | Requirement | P |
|---|---|---|
| FR-WTR-01 | Home = table overview: grid of tables with status (colour + icon + text), elapsed time, order count, kitchen progress, ready badge. Filter: All / Available / Occupied. | M |
| FR-WTR-02 | Ready banner at top whenever any order is ready, with count. Tapping it opens the Ready screen. | M |
| FR-WTR-03 | Tapping an **available** table opens the menu directly for that table. Tapping an **occupied** table opens its session screen. | M |
| FR-WTR-04 | Menu screen: sticky category chips, item rows with image, Bangla/English name, price and large − / + steppers. Search is available. A sticky cart bar shows item count and total. | M |
| FR-WTR-05 | Per-line customization: preset chips plus a short custom note. The same item with different customizations becomes separate lines. | M |
| FR-WTR-06 | Review screen: change quantities, remove lines, add an order note, then one large Confirm button. | M |
| FR-WTR-07 | Confirming sends the order to the kitchen. The first order on an available table opens a session and marks the table occupied (D-03). | M |
| FR-WTR-08 | After confirmation, show success with two primary options: **আরও অর্ডার / Take More Order** and **বিল তৈরি / Make Bill**, plus "Back to tables". | M |
| FR-WTR-09 | A session can contain multiple independent orders by different waiters. Each order keeps its own number, creator, status and items. | M |
| FR-WTR-10 | Any active waiter can view and continue any open session: add orders, adjust (per rules), pick up, bill, collect payment, close. Every action is attributed to the actor. | M |
| FR-WTR-11 | Ready screen: cards with order number, table, items, original waiter, minutes since ready and a large **নিয়ে গেছি / Picked Up** button. Any waiter can pick up, and the actual picker is recorded. If another waiter picks it up first, the card disappears with a toast naming them. | M |
| FR-WTR-12 | Active orders screen: all non-picked-up orders across tables with status. | M |
| FR-WTR-13 | Adjust an order before billing (customer changed their mind), following the adjustment rules in §5.10. | M |

### 5.10 Billing and adjustments (BILL)

| ID | Requirement | P |
|---|---|---|
| FR-BILL-01 | "Make Bill" lists the session's unbilled orders, all preselected. The waiter can deselect orders (split by orders). | M |
| FR-BILL-02 | During bill review the waiter can **reduce** an item's quantity or remove it. A reason is required and chosen from quick chips: খাওয়া হয়নি / Not consumed, ভুল এন্ট্রি / Wrong entry, কাস্টমার বাতিল / Customer cancelled, শেষ হয়ে গেছে / Out of stock, মান খারাপ / Quality issue, অন্য / Other (note required). Increases are not adjustments: they are new orders (D-09). | M |
| FR-BILL-03 | Adjustment rules depend on the order's kitchen status at the time (D-08): **new** → allowed with reason; **preparing** → allowed with reason, and the kitchen ticket shows the change immediately with sound; **ready / picked up (served)** → *served correction*, which needs the owner approval PIN by default (policy `owner_pin`), or only a reason if the owner has set policy `reason_only`. | M |
| FR-BILL-04 | Every adjustment records order item, previous quantity, new quantity, reason, note, stage, employee, timestamp and approval method. Original order data is never changed. | M |
| FR-BILL-05 | If all items of an order are reduced to zero, the order becomes **cancelled** (excluded from kitchen and billing totals, retained in history). | M |
| FR-BILL-06 | Bill shows: restaurant info (snapshot), table, bill number, date/time, each line with name, quantity, unit price and line total, adjustment marks (e.g. `2 → 1`, strikethrough for removed lines), subtotal, optional VAT/service charge, total. | M |
| FR-BILL-07 | An order can be on at most one active bill. A session may have several bills. | M |
| FR-BILL-08 | Cancel bill (void): allowed only while the bill is still open (not yet settled) and has no valid payments. A reason is required. Orders return to unbilled. Settled bills are corrected by the owner (void payment, write off due). | M |
| FR-BILL-09 | Prices and totals are computed on the server from snapshots. Client-sent prices are ignored. | M |

### 5.11 Payment (PAY)

| ID | Requirement | P |
|---|---|---|
| FR-PAY-01 | Three clear options: **সম্পূর্ণ পরিশোধ / Fully Paid**, **আংশিক / Partially Paid**, **বাকি / Due**. | M |
| FR-PAY-02 | Methods: নগদ / Cash, bKash, Nagad, Rocket, কার্ড / Card, ব্যাংক / Bank, অন্য / Other. Optional transaction reference for mobile banking. | M |
| FR-PAY-03 | Split methods: one settlement may include multiple payment lines (e.g. ৳500 cash + ৳350 bKash). | M |
| FR-PAY-04 | Cash helper: enter the amount given and the change is calculated and shown in large digits. The recorded payment equals the amount applied to the bill, never more. | M |
| FR-PAY-05 | Each payment records: amount, method, collector, date/time, remaining due after the payment, business date. | M |
| FR-PAY-06 | If a balance remains, a due record is required: reason (quick chips + note) and optional customer name/phone. | M |
| FR-PAY-07 | Settlement is atomic and idempotent. Double taps or network retries never create duplicate payments. | M |
| FR-PAY-08 | After settlement, show the receipt (on screen, printable via browser print with 58/80 mm CSS). | M |
| FR-PAY-09 | Void payment (owner only, reason required) for entry mistakes. Bill amounts are recalculated. Never deleted. | M |

### 5.12 Table session close (SES)

| ID | Requirement | P |
|---|---|---|
| FR-SES-01 | Clear action **টেবিল খালি / TABLE IS EMPTY NOW** with a simple confirmation. | M |
| FR-SES-02 | Close is blocked (with a specific message and a shortcut to fix it) if: any non-cancelled order is unbilled; any bill is still open (unsettled); or any order is still new/preparing/ready (not picked up). | M |
| FR-SES-03 | Documented dues may remain after closing. | M |
| FR-SES-04 | On close, the table turns Available everywhere in realtime. | M |

### 5.13 Kitchen (KIT)

| ID | Requirement | P |
|---|---|---|
| FR-KIT-01 | Kitchen board shows separate tickets: order number, table label (large), elapsed time, item lines (`Burger × 2`), customizations as high-contrast chips, order note. | M |
| FR-KIT-02 | Exactly one primary button per ticket: New → **রান্না শুরু / Start Preparing**; Preparing → **তৈরি / Ready**. | M |
| FR-KIT-03 | Phone: tabs New / Preparing. Tablet landscape: two columns plus a thin "waiting for pickup" strip. | M |
| FR-KIT-04 | New ticket: it animates in, pulses and vibrates the device (no sound, D-66). | M |
| FR-KIT-05 | Adjusted lines show strikethrough and a "পরিবর্তন / Changed" badge. Cancelled tickets fade out with a "বাতিল / Cancelled" overlay. | M |
| FR-KIT-06 | Undo within 15 seconds of a status change (snackbar), only if the order is not yet picked up. | M |
| FR-KIT-07 | Late indicator: amber pulsing border and "দেরি / Late" after a configurable threshold (default 15 min). | S |
| FR-KIT-08 | Screen Wake Lock keeps the kitchen screen on. The theme defaults to dark high-contrast. | M |
| FR-KIT-09 | On Ready, all active waiters are notified with table, order details and the original waiter. | M |

### 5.14 Customer public menu (PUB)

| ID | Requirement | P |
|---|---|---|
| FR-PUB-01 | Opens from the QR URL in any mobile browser without login or install. | M |
| FR-PUB-02 | Shows restaurant identity (logo, name, tagline, address, tap-to-call), categories, items with names, images, prices, descriptions and availability, rendered in the selected template. | M |
| FR-PUB-03 | Language toggle বাংলা / English. Shows both names when both exist. | M |
| FR-PUB-04 | Suspended/archived restaurant → friendly "Menu temporarily unavailable" page. | M |
| FR-PUB-05 | Performance: JS ≤ 70 KB gzipped, one data request, lazy-loaded responsive WebP images, LCP < 2.5 s on 4G. | M |
| FR-PUB-06 | Every template can be previewed independently via `?template=<key>` (shows a "Preview" ribbon). | M |
| FR-PUB-07 | No ordering, cart or payment. | M |

### 5.15 Notifications (NOT)

| ID | Requirement | P |
|---|---|---|
| FR-NOT-01 | In-app realtime alerts with vibration (no sound, D-66): order ready (waiters), order changed/cancelled (kitchen), served correction / new due / bill voided (owner). | M |
| FR-NOT-02 | When an order is picked up, its ready alerts disappear for all other waiters. | M |
| FR-NOT-03 | Web Push for installed PWAs so waiters with locked screens still get "order ready". | S |
| FR-NOT-04 | On reconnect, screens refetch state. Correctness never depends on receiving every realtime event. | M |

### 5.16 Language, accessibility and UX (UX)

| ID | Requirement | P |
|---|---|---|
| FR-UX-01 | Language modes: Bangla, English, Bangla + English (default). Per-user preference falls back to the restaurant default. | M |
| FR-UX-02 | Every important action = icon + Bangla label + English helper label. No icon-only important actions. | M |
| FR-UX-03 | Touch targets ≥ 48 px. Main operational actions ≥ 56 px. Kitchen actions ≥ 64 px. | M |
| FR-UX-04 | Status is never communicated by colour alone (icon + text + shape). | M |
| FR-UX-05 | ~~Audio assistance~~ Removed (D-66). | — |
| FR-UX-06 | First-use guidance per role (3–4 coach steps, skippable, replayable from Help). | S |
| FR-UX-07 | Respect `prefers-reduced-motion` and `prefers-reduced-transparency`. Light theme only (D-65). | M |
| FR-UX-08 | Light and dark themes. The kitchen defaults to dark. | M |
| FR-UX-09 | Numerals: Latin digits everywhere (D-66). Money formatted `৳ 1,25,000` (lakh grouping). | M |

### 5.17 PWA (PWA)

| ID | Requirement | P |
|---|---|---|
| FR-PWA-01 | Installable (manifest, maskable icons, standalone display, theme colour). Custom install prompt on the login screen and the More screen. | M |
| FR-PWA-02 | Service worker caches the app shell, fonts and icons. Offline shows the last loaded data read-only with an offline banner. Writes show "ইন্টারনেট নেই / No internet" with retry. | M |
| FR-PWA-03 | New version available → non-blocking "আপডেট আছে / Update available" prompt. It never reloads during an active payment or order. | M |

## 6. Non-functional requirements

| ID | Category | Requirement |
|---|---|---|
| NFR-01 | Performance | Staff app initial JS ≤ 200 KB gzipped (route-split). Interaction feedback ≤ 100 ms. Screen transitions ≤ 250 ms. |
| NFR-02 | Performance | Kitchen receives a new order within 2 s (p95) on 4G. Waiter receives ready alerts within 2 s (p95). |
| NFR-03 | Performance | Smooth (≥ 50 fps) scrolling of the table grid and menu list on a 2 GB RAM Android device. |
| NFR-04 | Compatibility | Android 9+ Chrome/WebView ≥ 100, iOS Safari 16.4+, desktop Chrome/Edge/Firefox. Minimum viewport 360 × 640. |
| NFR-05 | Reliability | All money operations are atomic and idempotent and survive retries and concurrent users without duplicates or wrong totals. |
| NFR-06 | Reliability | Realtime is advisory: data is always refetched on reconnect and on window focus. |
| NFR-07 | Security | No secret key in browser code. RLS on every table. Tenant isolation verified by automated tests in CI. |
| NFR-08 | Security | Every financial correction and privileged action is auditable (who, what, when, before/after). |
| NFR-09 | Data | No hard deletes of financial or operational history. Soft deactivation everywhere. |
| NFR-10 | Data | Timestamps stored as UTC `timestamptz`. Displayed in the restaurant time zone (default Asia/Dhaka). Business date stored on financial rows. |
| NFR-11 | Accessibility | WCAG 2.2 AA contrast for text, including text on glass surfaces. Focus visible. Screen-reader labels with `lang` attributes. |
| NFR-12 | Operability | Runs on free tiers initially. Nightly encrypted off-site database backups. Documented restore procedure. |
| NFR-13 | Maintainability | TypeScript strict. Generated DB types. Database migrations in Git. pgTAP tests for RLS and RPCs. Playwright tests for core flows. |
| NFR-14 | Localization | All UI strings come from a message catalog with `bn` and `en`. No hard-coded user-facing text. |

## 7. Conflicts found in the brief and how they are resolved

| # | Conflict / ambiguity | Resolution | Decision |
|---|---|---|---|
| 1 | The waiter must reduce *consumed-less* items (the water bottle example), but *served* items need an "authorized correction". | Adjustment rules by kitchen stage. Served corrections need the owner approval PIN (default) or only a reason (owner's choice). They are always flagged and reported. | D-08 |
| 2 | "Phone number + password" login, but Supabase phone auth expects an SMS provider. | Synthetic email identifier derived from the phone. No SMS needed. | D-01 |
| 3 | "Owner must not get the waiter ordering interface", yet owners in Bangladesh usually sit at the cash counter. | Owner can collect payments on existing bills and dues and close forgotten sessions, but cannot create orders. Owner gets a separate direct-sale form. | D-24 |
| 4 | "Waiters can continue others' orders" vs "orders must remain independently identifiable". | Confirmed orders are never merged or appended. "Continue" means add a new order, adjust, pick up, bill or collect. Each action is attributed. | D-04 |
| 5 | When does a table become occupied? | At the first confirmed order (session opens atomically). | D-03 |
| 6 | Close session with dues allowed, but not with unbilled orders. | Close requires all orders billed, all bills settled and nothing still in the kitchen. Documented dues are allowed. | D-23 |
| 7 | "Never delete" vs "remove/archive items, deactivate employees/tables". | Soft deletion (archive/deactivate) everywhere. Hard delete is blocked by triggers on history tables. | D-42 |
| 8 | "One login, no role choice" vs multi-restaurant users. | Workspace picker lists *restaurants*. Role is derived and shown only as a badge. | D-36 |
| 9 | Liquid Glass aesthetic vs cheap Android GPUs. | Blur only on bars/sheets/dialogs. Cards use opaque "frost-look" surfaces. Lite mode is automatic. | D-20 |
| 10 | "Today's sales" for restaurants open past midnight. | Business day starting 04:00 (configurable), stored on rows. | D-13 |
| 11 | "Chef has only two actions" vs one-tap mistakes in a rush. | A 15-second undo snackbar. It is not a third primary button. | D-26 |
| 12 | "Notify all active waiters": the system cannot know who is on shift. | "Active" = active waiter membership. An "on duty" toggle is deferred. | D-25 |
| 13 | "Platform admin views all restaurants" vs tenant financial privacy. | Admin sees metadata and aggregate status, not bills/orders/payments. | D-16 |
| 14 | "Extra cheese" customization usually costs money. | Customizations are free instructions. Priced add-ons are modelled as normal menu items (e.g. an "Add-ons" category). | D-06 |
| 15 | "Secure process" for owner password reset with no SMS/email. | Admin-generated temporary password, shown once and handed over by phone/in person, with forced change, session revocation and an audit entry. | D-02 |

## 8. Assumptions

- A1. One restaurant = one location. Multi-branch groups are separate restaurants under the same owner user.
- A2. Each restaurant has at least one owner account. Managers are out of scope; an owner may share the approval PIN with a trusted senior staff member.
- A3. Staff have their own phones, or share a kitchen device logged in as a chef account.
- A4. Menu prices are whole taka. VAT/service charge are disabled by default.
- A5. The connection is normally available (mobile data or Wi-Fi). Short drops are handled by retry and refetch.
- A6. The platform operator buys a domain before onboarding the first paying restaurant (QR codes are printed with it).
- A7. Typical restaurant: 5–30 tables, 2–15 staff, 50–400 orders per day.

## 9. Decision log

| ID | Decision | Rationale | Alternatives considered |
|---|---|---|---|
| **D-01** | Login identity = Supabase Auth email/password with a **synthetic identifier** `<E164 digits>@<AUTH_IDENTIFIER_DOMAIN>` (e.g. `8801712345678@auth.example.com`). Users are created by trusted functions with `email_confirm: true`. Emails are never sent. The domain is a subdomain we control, with no MX record. Real phone numbers live in `user_profiles.phone` (unique). | Phone+password without any SMS provider or cost. Works on the free tier. Migrating to real phone auth later is possible via Supabase's custom SMS hook. | Supabase phone provider (needs SMS provider config and costs); custom auth (unsafe, more work). |
| **D-02** | No self-service password reset in v1. Owner resets staff. Admin resets owners. Temporary passwords are shown once, sessions revoked, must-change flag set (default on for owners, optional for staff). | No SMS/email channel. Matches how small restaurants operate. | SMS OTP (cost, gateway integration). |
| **D-03** | A table session opens automatically inside `place_order` for the first order on an available table. | Fewer taps. Occupied = has activity. | Explicit "Seat guests" step. |
| **D-04** | Confirmed orders are immutable except for quantity **reductions** via adjustments. "Take More Order" always creates a new order (new kitchen ticket). | Clean kitchen tickets, independent identification, simple attribution. | Appending lines to existing orders (confuses kitchen, attribution). |
| **D-05** | Kitchen status is per **order**, not per item. | The brief specifies two chef actions per order. Simplest kitchen UI. | Item-level status (more taps). |
| **D-06** | Customizations are free kitchen instructions (preset chips + note). Priced extras are regular menu items. | Keeps billing simple and correct. | Priced modifiers (schema + UI complexity). |
| **D-07** | Billing granularity = whole orders. An order is on at most one active bill. Multiple bills per session allowed. | Enables simple split-by-order and prevents double billing. | Item-level split bills (deferred). |
| **D-08** | Adjustment stage rules: `new` and `preparing` = reason required. `ready`/`picked_up` = **served correction**, needing approval per `restaurant_settings.served_correction_policy` (`owner_pin` default, or `reason_only`). PIN verification creates a single-use, 10-minute **approval grant**. | Satisfies both "waiter can correct" and "served items need authorization". The PIN fits counter-based owners. It also prevents the most common waiter fraud (collect full, record less). | Remote approval request to owner's phone (good v1.1 addition); always owner-only (too slow). |
| **D-09** | Adjustments can only reduce quantities (new ≥ 0, new < previous). | Increases belong to the kitchen flow as new orders. Fraud surface is smaller. | Free editing. |
| **D-10** | Bills are voided (with reason) only when no valid payments exist. Payments are voided by the owner only. Nothing is deleted. | Auditability. | Editing bills in place. |
| **D-11** | Payment methods are recorded only: cash, bKash, Nagad, Rocket, card, bank, other. Payment amount ≤ outstanding. Tendered/change stored for cash. | Matches Bangladesh practice without gateway integration. | Gateway integration (out of scope). |
| **D-12** | One atomic `settle_bill` call records all payment lines plus the optional due record. Later due collections use `collect_due_payment`. | One tap, one transaction, no half-settled states. | Separate payment and due calls. |
| **D-13** | Business date = `(timestamp at restaurant tz − business_day_start_hour)::date`. Default start 04:00. Stored on orders, bills, payments, dues. | Late-night sales count toward the correct day. Stable history even if the setting changes. | Calendar date (splits late nights). |
| **D-14** | Money = `numeric(12,2)` BDT. Displayed without decimals when whole. `Intl.NumberFormat('en-IN')` for lakh grouping. | Exactness. Local convention. | Integer paisa (fine too, but numeric is clearer in SQL). |
| **D-15** | Optional VAT % and service charge % (default 0, hidden when 0). When enabled, the total is rounded to the nearest taka and the rounding is stored. | Bill schema is future-proof without adding UI weight now. | No tax fields (migration pain later). |
| **D-16** | Platform admin has **no RLS access** to tenant orders, bills, payments or dues. They see metadata and aggregates via a dedicated function. Support break-glass happens outside the app (dashboard, audited manually). | Tenant trust. Commercial credibility. | Full admin read access. |
| **D-17** | Restaurant status: `active`, `suspended`, `archived`. Non-active blocks all staff access and the public menu. Data is preserved. | Clear operational meaning. "Restore" = back to active. | Single active flag. |
| **D-18** | Public URL `/m/<menu_code>`: 6–8 char random lowercase code, immutable. The QR encodes it. | Renaming never breaks printed QRs. | Name-based slug (breaks on rename). |
| **D-19** | v1 writes require connectivity. Idempotency keys make retries safe. App shell cached. | Avoids offline conflict resolution for money. | Offline queue (deferred). |
| **D-20** | `backdrop-filter` only on top bar, bottom nav, sheets, dialogs and toasts. Cards use high-opacity "frost-look" without blur. Lite mode (no blur, fewer shadows, shorter animations) auto-enables on `deviceMemory ≤ 2` or `hardwareConcurrency ≤ 4`, with a manual override. | Performance on low-end Android. Readability. | Glass everywhere. |
| **D-21** | Default language mode `bn_en`. Latin digits by default. | Matches common Bangladesh usage (prices, phone numbers, bKash). | Bangla digits default. |
| **D-22** | Every menu item goes to the kitchen ticket in v1. | Simplicity. | Kitchen-bypass items (deferred). |
| **D-23** | Close session guards: no unbilled non-cancelled orders, no open bills, no orders in `new`/`preparing`/`ready`. | Financial completeness and kitchen consistency. | Allow close with warnings. |
| **D-24** | Owner may settle open bills, collect dues and close sessions, but has no ordering UI. Owner has a separate direct-sale form. | Cash-counter reality while respecting the brief. | Owner has full waiter UI. |
| **D-25** | "Active waiters" = active waiter memberships. Notifications fan out per waiter. | Small numbers (≤ 15). Simple read tracking and RLS. | Role-targeted notifications with a read table. |
| **D-26** | Kitchen undo: reverting the last status change by the same user within 15 s if not picked up. Ready alerts are resolved on undo. | Prevents costly mis-taps without adding a third button. | No undo. |
| **D-27** | Every mutating RPC takes an `idempotency_key uuid` generated by the client when the user starts the action. The stored response is returned on retry. | Double taps, flaky networks. | Disable button only (insufficient). |
| **D-28** | Order numbers restart daily per business date (`#1`, `#2`…; displayed as `#101`-style 3-digit padding optional). Bill numbers are continuous per restaurant. | Short kitchen numbers. Gapless financial numbering. | Global sequences. |
| **D-29** | Realtime events are **invalidation signals**. Screens refetch through normal queries (throttled). Postgres Changes for v1, migrate to Broadcast-from-database if needed. | Correctness with simplicity. | Applying event payloads directly (fragile). |
| **D-30** | Free tier now. Nightly encrypted `pg_dump` via GitHub Actions to off-site storage. Upgrade to Supabase Pro before the database reaches about 300 MB, before the 3rd–5th paying restaurant, or when point-in-time recovery is needed (see [SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md#9-free-tier-constraints-and-upgrade-triggers)). | Free tier has no backups and pauses inactive projects. | Pro from day one ($25/month). |
| **D-31** | Images are compressed client-side to WebP (320 px and 960 px). The `menu-images` bucket is public with content-hashed names. The `staff-avatars` bucket is private with signed URLs. | Supabase image transforms are a paid feature. Egress budget. | Server-side transforms. |
| **D-32** | Customization presets stored as JSON in `restaurant_settings`. | Small list. No extra table needed. | Dedicated table. |
| **D-33** | Multi-restaurant users supported in the schema. An owner may reset a password or change the identity of a user only if all of that user's memberships are in restaurants the owner owns. Otherwise only the platform admin can. | Prevents cross-tenant account takeover. | Disallow multi-membership. |
| **D-34** | Waiters can read bills/payments only for the current and previous business day. Owners read all history. Chefs have no financial access. | Least privilege. Owners don't want waiters seeing total sales. | Unrestricted reads for members. |
| **D-35** | Direct sales are stored as `bills` with `source = 'direct'` plus a `direct_sales` header. | One pipeline for totals, payments, dues and reports. | Separate money tables. |
| **D-36** | Workspace picker shows restaurants (and "Platform Console" for admins). Last used workspace is remembered per device. | The brief requires no role selection. | Role picker. |
| **D-37** | One role per user per restaurant (`unique(restaurant_id, user_id)`). | Simple permissions. | Multi-role memberships. |
| **D-38** | Restaurant info snapshot (name, address, phone) stored on each bill. Table label snapshot stored on bills. | Reprinted historical bills stay accurate. | Join live data. |
| **D-39** | Public menu served by a single `get_public_menu(menu_code)` RPC callable by `anon`. There is no direct anon table access. | Smallest public attack surface. One request. | Anon RLS policies on menu tables. |
| **D-40** | Edge Functions only for operations needing the Auth admin API: create restaurant + owner, create staff, change staff phone, reset passwords, and (later) push dispatch. | Fewer moving parts. Postgres functions are transactional and faster. | All writes via Edge Functions. |
| **D-41** | Composite foreign keys `(child.parent_id, child.restaurant_id) → parent(id, restaurant_id)` for all tenant relationships. | The database itself prevents cross-tenant references, even from buggy code. | Single-column FKs only. |
| **D-42** | `BEFORE DELETE` triggers raise on history tables. `DELETE` is revoked from API roles. | Defense in depth for "never delete". | Policy-only protection. |
| **D-43** | Owners cannot edit legal restaurant info (name, owner, contact, address, fee, status). They edit branding and settings only. | The brief assigns restaurant info to the admin. | Owner edits all. |
| **D-44** | Dues are collected later by the owner only. Waiters settle bills of the current session. | Credit is the owner's relationship. Smaller fraud surface. | Waiters collect old dues. |
| **D-45** | *(Prompt 2)* Waiters may collect a due **while the bill's table session is still open** (`collect_due_payment`). After the table is closed, dues are owner-only. Amends D-44. | Prompt 2 requires preserving attribution when "multiple payments are made by different waiters" before the guest leaves. | Owner-only (D-44 as written). |
| **D-46** | *(Prompt 2)* npm (not pnpm) is the package manager; lockfile `package-lock.json`. | pnpm was not available in the build environment; npm is universal. | pnpm. |
| **D-47** | *(Prompt 2)* Database tests are Vitest integration suites (`tests/db`) running on a real PostgreSQL 17 (embedded binary) with a Supabase compatibility shim, or on any database via `TEST_DATABASE_URL`, instead of pgTAP files. | Runs without Docker and in CI; same assertions as the security test plan (RLS, roles, cross-tenant, replay, concurrency). | pgTAP via `supabase test db` (needs Docker). |
| **D-48** | *(Prompt 2)* The public menu is built in a separate Vite pass with Preact's React-compatible runtime (`vite.menu.config.ts`); the staff app keeps React 19. | React 19 alone is ~69 KB gz, above the 70 KB menu budget. Result: 12.7 KB gz including the largest template. | One build with React. |
| **D-49** | *(Prompt 2)* Earcons are synthesized with the Web Audio API instead of shipping `.mp3` files. | Zero download, nothing to cache, works offline. | Audio files in `public/sounds`. |
| **D-50** | *(Prompt 2)* Fewer dependencies than proposed: native `<dialog>` instead of Radix, plain controlled forms + shared validators instead of React Hook Form/Zod in the browser, CSS animations instead of Motion, hand-written validators in Edge Functions. | Smaller bundles, fewer moving parts, Deno/Node-portable Edge code. Native dialog provides focus trap, Esc and inert background. | Radix, RHF + Zod, Motion. |
| **D-51** | *(Prompt 2)* `get_public_menu` returns storage **paths**; the client builds public URLs. | Environment-agnostic (the database does not know the project URL). | URLs built in SQL. |
| **D-52** | *(Prompt 2)* Read RPCs (`get_kitchen_board`, `get_active_orders`, `get_session_detail`, `get_bill_detail`) return co-worker names server-side; the kitchen board omits prices. | One request per screen, no client-side directory join, chef screens never receive money values through these RPCs. | Direct selects + directory join. |
| **D-53** | *(Prompt 2)* Owner navigation: phones keep the 5-item bottom bar (Home, Sales, Tables, Menu, More); tablets/desktop show a side rail with all Prompt 2 sections (Home, Employees, Menu, Tables, Sales, Direct Sales, Settings, Dues, QR). Direct Sale is also a Home quick action. | Seven bottom-nav items do not fit a 360 px phone; every section stays one tap from More. | 7-item bottom bar. |
| **D-54** | *(Prompt 2)* `/menu/<code>` is an alias of `/m/<code>`. | Prompt 2 example URL; the immutable code (D-18) stays the key. | Name-based slug (rejected in D-18). |
| **D-55** | *(Prompt 2)* Edge Function logic lives in runtime-agnostic `supabase/functions/_shared/{core,handlers}.ts` with an injectable Supabase client; handlers use only RPCs (`edge_caller_context`, `lookup_phone_identity`, …) plus the Auth admin API. | The same handlers run on Supabase Edge (Deno), in the local stack and in integration tests against the real database. | Deno-only functions with direct table queries. |
| **D-56** | *(Prompt 2)* The platform admin adds additional owners through `staff-create` (role `owner`) and changes an owner's login phone through `staff-update-identity`. | "Owner account management" (Prompt 2 §B) without extra functions; the D-33 rule still governs owners. | Separate admin functions. |
| **D-57** | *(Prompt 2)* Daily maintenance (`app.run_daily_maintenance`, pg_cron 00:10 Asia/Dhaka) generates the current month's fee records idempotently and purges idempotency keys (7 d), notifications (30 d) and **unused** expired approval grants. Used grants are kept because adjustments reference them. | Idempotent daily run is more robust than a 1st-of-month-only job; referential integrity of the audit trail. | Monthly schedule; purging all grants. |
| **D-58** | *(Prompt 2)* `due_records.written_off_amount` added; `outstanding_amount` may exceed `original_amount` after a settlement payment is voided (the due grows by the voided amount). | Keeps `bill.due = total − paid − written_off` exact through every correction. | Cap at original (would break the balance). |
| **D-59** | *(Prompt 2)* Data export: owner RPC `export_restaurant_data` (JSON, optional date range) and CSV export of the bills list. | "Support data exports for future migration" without operator involvement. | Operator-run SQL only. |
| **D-60** | *(Prompt 2)* A Docker-free local stack (`npm run local:stack`: embedded PostgreSQL, real PostgREST, Supabase-compatible gateway emulating Auth/Storage/Functions) exists for development and E2E. It is never used in production. | Lets machines without Docker run the full app. | Docker-only local development. |
| **D-61** | *(Prompt 3)* Edge Functions keep the gateway `verify_jwt = true`. They are called only with user JWTs, which the gateway accepts under legacy HS256 and the new asymmetric signing keys; the functions additionally verify the caller in code (`auth.getUser`) and authorize in the database. The server key is read from Supabase's injected `SUPABASE_SECRET_KEYS` (fallback: legacy `SUPABASE_SERVICE_ROLE_KEY`). Deploys use `supabase functions deploy --use-api` (no Docker). | Defense in depth; Supabase's guidance for user-JWT-only functions; works on new-key projects without copying keys. | `verify_jwt = false` with in-code checks only (needed only for future cron/server callers using `sb_secret_` keys). |
| **D-62** | *(Prompt 3)* The first platform admin is created by a one-time, service-role-only database function `bootstrap_platform_admin(identifier, name, phone)` (migration 0020) that links an existing Auth user atomically and **refuses once any admin exists**. Two operator paths: dashboard "Add user" + one SQL call, or `npm run bootstrap:admin` reading a git-ignored `.env.bootstrap.local`. Additional admins are added deliberately via SQL by the database owner. | No public admin registration, no hard-coded credentials, no half-created admins, self-disabling. | Bootstrap script with client-side compensation only (could not delete protected profile rows). |
| **D-63** | *(Prompt 3)* The public menu is fetched with `GET /rest/v1/rpc/get_public_menu?p_menu_code=…` (the function is `STABLE`), so the service worker can cache it; the staff app registers the service worker on page load (including `/login`), the customer menu never registers it; all browser requests time out (30 s API, 120 s uploads) and map to a retryable `TIMEOUT` error. | The Cache API cannot store POST; staff install the app from the login page; stalled mobile connections must not hang money flows (retries are idempotent). | POST + NetworkFirst (never cached); SW only after login; no timeouts. |
| **D-64** | *(Prompt 3)* Backups are data-only logical dumps (`public` + `auth.users`/`auth.identities`), age-encrypted, nightly via GitHub Actions (artifact fallback when no S3 storage) plus weekly manual copies; restore = migrations first, then one transaction with `session_replication_role = replica` after removing migration-seeded rows. Production migrations are applied only by hand (`deploy-db` is manual-dispatch with a typed confirmation), staging first. | Supabase Free has no backups; the Supabase `postgres` role is not a superuser (`--disable-triggers` unavailable); schema is reproducible from git; migrations are irreversible. | Full custom-format dumps restored with `pg_restore --disable-triggers`; migrations on every push. |
| **D-65** | *(Dec 2026)* One light theme for every screen, the kitchen included. Emerald brand, near-white ground; status hues stay reserved (green free/ready, rose occupied/danger, amber cooking, blue new, violet due). Dark theme, theme switching and Lite mode are gone. Supersedes the theme parts of D-20. | The owner asked for it: better visibility outdoors, one look to learn. | Auto/dark themes. |
| **D-66** | *(Dec 2026)* Sound, voice assistance and the numerals setting are removed. Digits are always Latin. New tickets and ready orders alert by on-screen motion, badge and vibration. The columns `numeral_style`, `theme`, `lite_mode` and `audio_assist` stay in the database, unused. Supersedes D-49. | The owner asked for it; leaving the columns avoids a migration on a live database. | Dropping the columns. |
| **D-67** | *(Dec 2026)* "More" is replaced by **Settings** for every role. The account part holds change password, install app and log out; switching workspace shows only for accounts with more than one. The language choice (বাং · EN · both) sits in the header of every main screen. Old `/more` addresses redirect. Supersedes the "More" tab in D-53. | Fewer places to look. | Keeping "More". |
| **D-68** | *(Dec 2026)* The owner app has no way to create an order or a sale: the direct-sale screen is removed. Owners still collect on existing bills and dues. Past direct sales stay in reports; the RPC `record_direct_sale` stays but nothing calls it. Supersedes the direct-sale part of D-24. | The owner asked that owners cannot take orders. | Hiding only the shortcut. |
| **D-69** | *(Dec 2026)* Food library: 78 common dishes with photo and Bangla/English text ship with the app (`src/data/food-library.ts`, `public/food/`). An owner taps dishes, types prices and adds them; each becomes an ordinary `menu_items` row that can be edited. Library photos are stored as `library/<slug>-960.webp` and served from `/food/`. Photos are CC0, CC BY or CC BY-SA from Wikimedia Commons, credited in `/photo-credits.html`. | Menu setup in minutes without typing or photographing. No storage used per restaurant. | Copying photos into each restaurant's storage. |
| **D-70** | *(Dec 2026)* The five public menu designs are redrawn under their old keys: `modern_cards` Food App, `classic` Classic Bistro, `bengali_heritage` Nokshi Bangla, `premium_dark` Black & Gold, `minimal` Café. | Restaurants keep their chosen design and QR code; no migration. | New keys. |
| **D-71** | *(Dec 2026)* Screens change through View Transitions (directional slide with a short blur), started by `useNav()` in `src/lib/nav.ts`. Anything fixed to the bottom sits above the menu through `--nav-space`; a browser test presses on the last control and every action-bar button of each owner and waiter screen. `prefers-reduced-motion` turns motion off. | Asked-for smoothness; "Add food" had been hidden under the menu and could not be tapped. | Per-screen bottom padding. |

## 10. Open questions (defaults applied until answered)

| # | Question | Default used |
|---|---|---|
| Q1 | Do target restaurants need VAT/service charge on bills? | Supported, disabled (0%) |
| Q2 | Is "owner approval PIN for served corrections" acceptable as the default? | Yes, owner can switch to reason-only |
| Q3 | Should waiters be allowed to collect old dues? | No, owner only (D-44); waiters may collect while the table is still open (D-45) |
| Q4 | Product name and production domain? | Placeholder "Restaurant OS". Domain required before first QR print |
| Q5 | Will any pilot restaurant use a thermal printer? | Browser print only in v1 |
| Q6 | Should the admin be able to see aggregate revenue per restaurant (for pricing)? | No (D-16). Can be added as an opt-in aggregate later |

## 11. Glossary

| Term | Bangla | Meaning |
|---|---|---|
| Table session | টেবিল সেশন | Period from first order to "table is empty" on one table |
| Order | অর্ডার | One kitchen ticket. A session can have many |
| Adjustment | সংশোধন | Recorded reduction of an ordered item quantity |
| Served correction | পরিবেশিত সংশোধন | Adjustment on an order already ready/picked up. Needs approval per policy |
| Bill | বিল | Priced statement for one or more orders (or a direct sale) |
| Settlement | পরিশোধ | Recording payments (and a due, if any) against a bill |
| Due | বাকি | Unpaid balance with a documented reason |
| Collector | টাকা গ্রহণকারী | Employee who received a payment |
| Business day | ব্যবসার দিন | Reporting day starting at the configured hour (default 04:00) |
| Workspace | ওয়ার্কস্পেস | A restaurant (or the Platform Console) the user can work in |
| Approval PIN | অনুমোদন পিন | Owner's 4–6 digit PIN for authorizing served corrections |
