# Role & Permission Matrix

> Authoritative list of who can do what. The database enforces every row of this matrix through RLS, function checks or Edge Function checks. Hiding UI is never the only control. Enforcement details: [SECURITY_MODEL.md](SECURITY_MODEL.md).

---

## 1. Role hierarchy

```mermaid
flowchart TD
  PA["Platform Admin<br/>platform scope, no tenant financial access"]
  subgraph T["Restaurant (tenant)"]
    OW["Owner<br/>full control of own restaurant"]
    WA["Waiter<br/>orders, pickup, billing, payment, close table"]
    CH["Chef<br/>kitchen tickets only"]
  end
  CU["Customer<br/>anonymous, no account"]

  PA -->|"creates restaurant and first owner,<br/>suspends / restores / archives,<br/>resets owner password, fee records"| OW
  OW -->|"creates, edits, deactivates,<br/>resets password"| WA
  OW -->|"creates, edits, deactivates,<br/>resets password"| CH
  WA -->|"orders flow to"| CH
  CH -->|"ready alerts flow to"| WA
  CU -.->|"views public menu via QR"| T
```

**Key properties**

- **Platform scope vs tenant scope.** Platform admin is stored in `platform_admins`, not as a restaurant membership. A platform admin does **not** automatically get owner powers inside restaurants (D-16).
- **One role per restaurant per user** (D-37). A person can be a waiter in Restaurant A and an owner of Restaurant B. Permissions are always evaluated for the active workspace.
- **Effective access requires all of:** user profile active, membership active, restaurant `active`. Any of these off → no tenant access (immediately, via RLS).
- **Customer** never authenticates. Access is limited to the `get_public_menu` function.

Legend: ✅ allowed · ❌ not allowed · ◐ allowed with a condition (see note) · 👁 read-only

## 2. Platform administration

| Capability | Platform Admin | Owner | Waiter | Chef | Customer |
|---|:-:|:-:|:-:|:-:|:-:|
| Create restaurant (+ first owner account) | ✅ | ❌ | ❌ | ❌ | ❌ |
| Edit restaurant legal info (name, owner name/phone, contact, address, monthly fee, creation date) | ✅ | ❌ ¹ | ❌ | ❌ | ❌ |
| Suspend / archive / restore restaurant | ✅ | ❌ | ❌ | ❌ | ❌ |
| View all restaurants + account status aggregates | ✅ | ❌ | ❌ | ❌ | ❌ |
| View own restaurant info | ✅ | 👁 | 👁 ² | 👁 ² | ◐ ³ |
| Manage monthly fee records | ✅ | ❌ | ❌ | ❌ | ❌ |
| View own restaurant fee status | ✅ | ◐ ⁴ | ❌ | ❌ | ❌ |
| Reset owner password | ✅ | ❌ | ❌ | ❌ | ❌ |
| Add an additional owner / change owner phone | ✅ | ❌ | ❌ | ❌ | ❌ |
| Platform settings (support phone, default fee, banner) | ✅ | ❌ | ❌ | ❌ | ❌ |
| Read tenant orders / bills / payments / dues | ❌ ⁵ | ✅ | ◐ | ◐ | ❌ |

1. Owners edit branding (logo, cover, tagline, display names) and settings only (D-43).
2. Name, logo, address are needed for headers and bills.
3. Only the public subset (display name, tagline, logo, address, contact) through the public menu.
4. Later phase: owner sees "fee paid / due" banner. Not required for v1.
5. By design (D-16). Admin sees aggregate counts and last-activity timestamps only.

## 3. Staff management

| Capability | Platform Admin | Owner | Waiter | Chef |
|---|:-:|:-:|:-:|:-:|
| Create waiter / chef | ❌ ⁶ | ✅ | ❌ | ❌ |
| Edit employee name, short address, photo, role (waiter ↔ chef) | ❌ | ✅ | ❌ | ❌ |
| Change employee phone (login identifier) | ✅ | ◐ ⁷ | ❌ | ❌ |
| Deactivate / reactivate employee | ❌ | ✅ | ❌ | ❌ |
| Reset employee password | ✅ | ◐ ⁷ | ❌ | ❌ |
| Deactivate / demote the last active owner | ❌ | ❌ | ❌ | ❌ |
| View staff list with phone numbers | ❌ | ✅ | ❌ | ❌ |
| View co-worker names and photos (directory) | ❌ | ✅ | ✅ | ✅ |
| Change own password | ✅ | ✅ | ✅ | ✅ |
| Change own language / numerals / audio / theme | ✅ | ✅ | ✅ | ✅ |

6. Admin manages owners only. Staff belong to the owner's domain.
7. Only if **every** membership of that user is in a restaurant this owner owns (D-33). Otherwise it is refused with `CANNOT_MANAGE_SHARED_ACCOUNT` and only the platform admin can do it.

## 4. Menu, templates and QR

| Capability | Owner | Waiter | Chef | Customer |
|---|:-:|:-:|:-:|:-:|
| Create / edit / reorder / archive categories | ✅ | ❌ | ❌ | ❌ |
| Create / edit / archive items, set prices, upload images | ✅ | ❌ | ❌ | ❌ |
| Toggle item availability | ✅ | ❌ | ❌ ⁸ | ❌ |
| View active menu (with availability) | ✅ | ✅ | ✅ | ✅ (public) |
| View archived items | ✅ | ❌ | ❌ | ❌ |
| Select menu template / preview templates | ✅ | ❌ | ❌ | ◐ ⁹ |
| Manage customization presets | ✅ | 👁 | 👁 | ❌ |
| Generate / download QR, copy menu link | ✅ | ❌ | ❌ | ❌ |

8. A candidate for v1.1 ("chef marks item finished"). Not in v1 scope.
9. Anyone can open `?template=<key>` previews of a public menu. This is harmless and shows the same public data.

## 5. Tables and sessions

| Capability | Owner | Waiter | Chef |
|---|:-:|:-:|:-:|
| Add / rename / reorder tables | ✅ | ❌ | ❌ |
| Deactivate / reactivate table (not while occupied) | ✅ | ❌ | ❌ |
| View live table overview | ✅ | ✅ | ❌ ¹⁰ |
| Open session (implicitly via first order) | ❌ ¹¹ | ✅ | ❌ |
| View session details (orders, bills, payments) | ✅ | ✅ | ❌ |
| Close session ("টেবিল খালি / TABLE IS EMPTY NOW") | ◐ ¹² | ◐ ¹² | ❌ |

10. Chef sees table labels on tickets only.
11. Owners do not place orders (brief). Walk-in/counter sales use Direct Sale.
12. Only when the close guards pass: no unbilled orders, no open bills, nothing still in the kitchen (D-23).

## 6. Orders and kitchen

| Capability | Owner | Waiter | Chef |
|---|:-:|:-:|:-:|
| Create order for a table | ❌ | ✅ | ❌ |
| Take more order on any open session (including another waiter's table) | ❌ | ✅ | ❌ |
| View all active orders | ✅ | ✅ | ✅ |
| Reduce / remove items on order in `new` (with reason) | ❌ | ✅ | ❌ |
| Reduce / remove items on order in `preparing` (with reason, kitchen notified) | ❌ | ✅ | ❌ |
| Served correction on `ready` / `picked_up` order | ◐ authorizes via PIN ¹³ | ◐ ¹³ | ❌ |
| Start preparing (New → Preparing) | ❌ | ❌ | ✅ |
| Mark ready (Preparing → Ready) | ❌ | ❌ | ✅ |
| Undo own kitchen status change within 15 s | ❌ | ❌ | ✅ |
| Mark picked up (any ready order, by any waiter) | ❌ | ✅ | ❌ |
| Receive ready notifications | ❌ | ✅ | ❌ |
| Receive changed / cancelled ticket alerts | ❌ | ❌ | ✅ |

13. The waiter performs the correction. With policy `owner_pin` (default), the waiter's request must carry a valid **approval grant**. The grant is obtained when the owner (or a trusted person the owner shared the PIN with) types the approval PIN on the waiter's device. With policy `reason_only`, a reason suffices. Owners do not edit orders themselves, because they have no ordering UI (brief). If a mistake is found after billing, the bill is voided (if unpaid) and the waiter re-bills.

## 7. Billing, payments and dues

| Capability | Owner | Waiter | Chef |
|---|:-:|:-:|:-:|
| Create bill from unbilled orders (with adjustments) | ❌ | ✅ | ❌ |
| View bill / print receipt | ✅ | ◐ ¹⁴ | ❌ |
| Cancel (void) an open bill with no valid payments | ✅ | ✅ | ❌ |
| Settle bill: full / partial / due / split methods | ✅ ¹⁵ | ✅ | ❌ |
| Record due with reason | ✅ | ✅ | ❌ |
| Collect a due later | ✅ | ❌ (D-44) | ❌ |
| Write off a due (reason) | ✅ | ❌ | ❌ |
| Void a payment (reason) | ✅ | ❌ | ❌ |
| Record direct (manual) sale | ✅ | ❌ | ❌ |
| Set / change approval PIN | ✅ | ❌ | ❌ |
| Change served-correction policy | ✅ | ❌ | ❌ |

14. Waiters can read bills and payments for the **current and previous business day** (D-34). This covers receipts and table history and nothing older.
15. Payment collection on existing bills at the cash counter (D-24). The owner is recorded as collector.

## 8. Reports and audit

| Capability | Platform Admin | Owner | Waiter | Chef |
|---|:-:|:-:|:-:|:-:|
| Dashboard KPIs (sales, collected, dues, orders, occupied) | ❌ | ✅ | ❌ | ❌ |
| Sales drill-down to bill details | ❌ | ✅ | ❌ | ❌ |
| Collections by collector | ❌ | ✅ | ❌ | ❌ |
| Orders by creator | ❌ | ✅ | ❌ | ❌ |
| Corrections report | ❌ | ✅ | ❌ | ❌ |
| Own activity today (my orders / my collections) | ❌ | ✅ | ◐ ¹⁶ | ❌ |
| Restaurant audit log | ◐ ¹⁷ | ✅ (own restaurant) | ❌ | ❌ |
| Platform audit log (restaurant lifecycle, owner resets) | ✅ | ❌ | ❌ | ❌ |

16. v1.1 candidate: "আমার আজকের হিসাব / My today" for waiters (own collections only). Supported by RLS (own rows) but no UI in v1.
17. Platform-scoped entries only (`restaurant.*`, `owner.*`, `fee.*` actions), not tenant operational entries.

## 9. Notifications matrix

| Event | Recipients | Channel | Auto-resolves when |
|---|---|---|---|
| Order placed | Chefs (via kitchen board realtime, not a notification row) | Realtime + chime + optional voice | Order leaves `new` |
| Order changed while `new`/`preparing` | All active chefs | Notification + kitchen ticket badge + sound | Order becomes `ready` |
| Order cancelled (all items removed) | All active chefs | Notification + ticket overlay | Immediately after display (5 s) |
| Order ready | All active waiters | Notification + sound + vibration (+ Web Push phase 8) | Any waiter picks it up, or chef undoes |
| Served correction made | All active owners | Notification | Read |
| Due created | All active owners | Notification | Read |
| Bill voided | All active owners | Notification | Read |

## 10. Enforcement map

| Rule type | Enforced by |
|---|---|
| Tenant isolation | RLS on every table via `app.has_role(restaurant_id, …)` + composite FKs |
| Role-specific writes to financial/operational state | `SECURITY DEFINER` RPC checks `app.require_role(...)`. No table write grants |
| Owner-only configuration writes | RLS `insert/update` policies with `app.has_role(restaurant_id, '{owner}')` |
| Platform admin operations | RLS policies with `app.is_platform_admin()` + admin RPCs + Edge Functions |
| Account operations | Edge Functions (caller role check + D-33 rule) |
| Historical immutability | Triggers (`prevent_delete`, immutable-column guards) + revoked `DELETE` |
| Waiter financial read window | RLS predicate on `business_date >= app.current_business_date(restaurant_id) - 1` |
