# Database ERD

> Entity-relationship diagrams for the schema in [DATABASE_DESIGN.md](DATABASE_DESIGN.md). One overview diagram (relationships only) plus five domain diagrams with key columns. Composite tenant FKs `(x_id, restaurant_id)` are drawn as single relationships for readability.

---

## 1. Overview (relationships only)

```mermaid
erDiagram
  restaurants ||--|| restaurant_settings : configures
  restaurants ||--|| restaurant_secrets : protects
  menu_templates ||--o{ restaurant_settings : "selected by"
  restaurants ||--o{ restaurant_memberships : employs
  user_profiles ||--o{ restaurant_memberships : holds
  user_profiles ||--o| platform_admins : "may be"
  restaurants ||--o{ restaurant_tables : has
  restaurants ||--o{ menu_categories : has
  menu_categories ||--o{ menu_items : contains
  restaurant_tables ||--o{ table_sessions : hosts
  table_sessions ||--o{ orders : groups
  orders ||--|{ order_items : contains
  menu_items ||--o{ order_items : "snapshotted into"
  orders ||--o{ order_status_events : logs
  order_items ||--o{ order_item_adjustments : "reduced by"
  approval_grants |o--o{ order_item_adjustments : authorizes
  table_sessions |o--o{ bills : "billed in"
  bills |o--o{ orders : covers
  bills ||--|{ bill_items : lists
  order_items |o--o{ bill_items : "billed as"
  bills ||--o{ payments : "paid by"
  bills ||--o| due_records : "may leave"
  bills ||--o| direct_sales : "header of"
  restaurants ||--o{ subscription_records : "fee ledger"
  restaurants ||--o{ restaurant_counters : numbers
  restaurants ||--o{ notifications : emits
  user_profiles ||--o{ notifications : receives
  user_profiles ||--o{ push_subscriptions : registers
  restaurants |o--o{ audit_logs : records
```

## 2. Identity & tenancy

```mermaid
erDiagram
  restaurants {
    uuid id PK
    text name
    text owner_name
    text owner_phone
    text contact_phone
    text address
    text menu_code UK "immutable, used in QR"
    numeric monthly_fee
    date account_created_on
    restaurant_status status "active, suspended, archived"
    text timezone "Asia/Dhaka"
    timestamptz created_at
  }
  restaurant_settings {
    uuid restaurant_id PK "FK restaurants"
    text display_name_bn
    text display_name_en
    text menu_template_key FK
    ui_language default_ui_language
    smallint business_day_start_hour "default 4"
    numeric vat_percent
    numeric service_charge_percent
    served_correction_policy served_correction_policy
    jsonb customization_presets
    boolean show_unavailable_on_public_menu
  }
  restaurant_secrets {
    uuid restaurant_id PK "FK restaurants"
    text approval_pin_hash "bcrypt, never readable"
    smallint pin_failed_attempts
    timestamptz pin_locked_until
  }
  user_profiles {
    uuid id PK "FK auth.users"
    text full_name
    text phone UK "E.164"
    text avatar_path
    ui_language ui_language
    boolean must_change_password
    boolean is_active
  }
  platform_admins {
    uuid user_id PK "FK user_profiles"
    timestamptz created_at
  }
  restaurant_memberships {
    uuid id PK
    uuid restaurant_id FK
    uuid user_id FK
    membership_role role "owner, waiter, chef"
    membership_status status "active, inactive"
    text short_address
    date joined_on
  }
  menu_templates {
    text key PK
    text name_bn
    text name_en
    boolean is_active
  }

  restaurants ||--|| restaurant_settings : configures
  restaurants ||--|| restaurant_secrets : protects
  menu_templates ||--o{ restaurant_settings : "selected by"
  restaurants ||--o{ restaurant_memberships : employs
  user_profiles ||--o{ restaurant_memberships : holds
  user_profiles ||--o| platform_admins : "may be"
```

## 3. Menu & floor

```mermaid
erDiagram
  restaurants {
    uuid id PK
    text name
  }
  menu_categories {
    uuid id PK
    uuid restaurant_id FK
    text name_bn
    text name_en
    int sort_order
    boolean is_visible
    timestamptz archived_at
  }
  menu_items {
    uuid id PK
    uuid restaurant_id FK
    uuid category_id FK
    text name_bn
    text name_en
    text description_bn
    text description_en
    numeric price
    text image_path
    text image_thumb_path
    boolean is_available
    timestamptz archived_at
  }
  restaurant_tables {
    uuid id PK
    uuid restaurant_id FK
    text label "unique among active"
    int sort_order
    boolean is_active
  }

  restaurants ||--o{ menu_categories : has
  menu_categories ||--o{ menu_items : contains
  restaurants ||--o{ restaurant_tables : has
```

## 4. Service: sessions, orders, kitchen, adjustments

```mermaid
erDiagram
  restaurant_tables {
    uuid id PK
    text label
  }
  table_sessions {
    uuid id PK
    uuid restaurant_id FK
    uuid table_id FK "one open per table"
    table_session_status status "open, closed"
    timestamptz opened_at
    uuid opened_by FK
    timestamptz closed_at
    uuid closed_by FK
    date business_date
  }
  orders {
    uuid id PK
    uuid restaurant_id FK
    uuid session_id FK
    uuid table_id FK
    int order_no "daily per business date"
    date business_date
    order_status status "new, preparing, ready, picked_up, cancelled"
    numeric subtotal
    uuid created_by FK "order creator"
    uuid picked_up_by FK "picker"
    timestamptz ready_at
    uuid bill_id FK "null = unbilled"
  }
  order_items {
    uuid id PK
    uuid order_id FK
    uuid menu_item_id FK
    text item_name_bn "snapshot"
    text item_name_en "snapshot"
    numeric unit_price "snapshot"
    int ordered_quantity "immutable"
    int quantity "current"
    jsonb customizations
    numeric line_total "generated"
  }
  order_status_events {
    bigint id PK
    uuid order_id FK
    order_status from_status
    order_status to_status
    uuid actor_id FK
    boolean is_undo
    timestamptz created_at
  }
  order_item_adjustments {
    uuid id PK
    uuid order_item_id FK
    int previous_quantity
    int new_quantity
    adjustment_reason reason
    adjustment_stage stage "before_kitchen, in_kitchen, served"
    approval_method approval_method
    uuid approval_grant_id FK
    uuid adjusted_by FK
    uuid bill_id FK
    timestamptz created_at
  }
  approval_grants {
    uuid id PK
    uuid restaurant_id FK
    uuid granted_to FK
    timestamptz expires_at "10 minutes"
    timestamptz used_at "single use"
  }
  menu_items {
    uuid id PK
    numeric price
  }

  restaurant_tables ||--o{ table_sessions : hosts
  table_sessions ||--o{ orders : groups
  orders ||--|{ order_items : contains
  menu_items ||--o{ order_items : "snapshotted into"
  orders ||--o{ order_status_events : logs
  order_items ||--o{ order_item_adjustments : "reduced by"
  approval_grants |o--o{ order_item_adjustments : authorizes
```

## 5. Money: bills, payments, dues, direct sales

```mermaid
erDiagram
  table_sessions {
    uuid id PK
    table_session_status status
  }
  orders {
    uuid id PK
    uuid bill_id FK
  }
  order_items {
    uuid id PK
    int quantity
  }
  bills {
    uuid id PK
    uuid restaurant_id FK
    bigint bill_no "continuous per restaurant"
    bill_source source "table, direct"
    uuid session_id FK "null for direct"
    text table_label_snapshot
    jsonb header_snapshot
    numeric subtotal
    numeric vat_amount
    numeric service_charge_amount
    numeric rounding_adjustment
    numeric total_amount
    numeric paid_amount
    numeric written_off_amount
    numeric due_amount "total minus paid minus written off"
    bill_status status "open, paid, partially_paid, due, written_off, void"
    date business_date
    uuid created_by FK
    text void_reason
  }
  bill_items {
    uuid id PK
    uuid bill_id FK
    uuid order_item_id FK "null for direct"
    text item_name_bn
    text item_name_en
    numeric unit_price
    int ordered_quantity
    int billed_quantity "0 means removed"
    numeric line_total "generated"
  }
  payments {
    uuid id PK
    uuid bill_id FK
    payment_kind kind "settlement, due_collection"
    numeric amount
    payment_method method
    numeric amount_tendered
    numeric change_given
    text reference
    numeric remaining_due_after
    payment_status status "valid, void"
    uuid collected_by FK "collector"
    timestamptz collected_at
    date business_date
  }
  due_records {
    uuid id PK
    uuid bill_id FK "unique"
    numeric original_amount
    numeric outstanding_amount
    text reason "required"
    text customer_name
    text customer_phone
    due_status status "open, settled, written_off"
    text write_off_reason
  }
  direct_sales {
    uuid id PK
    uuid bill_id FK "unique"
    text description
    text customer_name
    timestamptz sold_at
    uuid recorded_by FK
  }

  table_sessions |o--o{ bills : "billed in"
  bills |o--o{ orders : covers
  bills ||--|{ bill_items : lists
  order_items |o--o{ bill_items : "billed as"
  bills ||--o{ payments : "paid by"
  bills ||--o| due_records : "may leave"
  bills ||--o| direct_sales : "header of"
```

## 6. Platform, system, messaging & audit

```mermaid
erDiagram
  restaurants {
    uuid id PK
    restaurant_status status
  }
  user_profiles {
    uuid id PK
    text full_name
  }
  subscription_records {
    uuid id PK
    uuid restaurant_id FK
    date period_month "first of month"
    numeric amount_due
    numeric amount_paid
    subscription_status status "unpaid, partially_paid, paid, waived"
    date paid_on
    payment_method method
  }
  system_settings {
    text key PK
    jsonb value
    boolean is_public
  }
  restaurant_counters {
    uuid restaurant_id PK
    text counter_key PK "order_no, bill_no"
    date scope_date PK
    bigint value
  }
  idempotency_keys {
    uuid key PK
    uuid user_id FK
    text operation
    jsonb response
    timestamptz created_at "purged after 7 days"
  }
  notifications {
    uuid id PK
    uuid restaurant_id FK
    uuid recipient_id FK
    notification_type type
    uuid order_id FK
    jsonb payload
    timestamptz read_at
    timestamptz resolved_at
  }
  push_subscriptions {
    uuid id PK
    uuid user_id FK
    text endpoint UK
    text p256dh
    text auth
  }
  audit_logs {
    bigint id PK
    uuid restaurant_id FK "null for platform actions"
    uuid actor_id FK
    text action
    text entity_table
    uuid entity_id
    jsonb old_data "diff only"
    jsonb new_data "diff only"
    jsonb metadata
    timestamptz created_at
  }

  restaurants ||--o{ subscription_records : "fee ledger"
  restaurants ||--o{ restaurant_counters : numbers
  restaurants ||--o{ notifications : emits
  user_profiles ||--o{ notifications : receives
  user_profiles ||--o{ push_subscriptions : registers
  user_profiles ||--o{ idempotency_keys : sends
  restaurants |o--o{ audit_logs : records
  user_profiles |o--o{ audit_logs : performs
```

## 7. Attribution map

The brief requires three separate attributions. This is where each lives:

| Attribution | Column | Used by |
|---|---|---|
| Who created the order | `orders.created_by` | Orders-by-creator report, kitchen ticket, ready notification "Ordered by" |
| Who picked up the ready order | `orders.picked_up_by` | Bill detail timeline, ready alert resolution toast |
| Who collected the money | `payments.collected_by` | Collections-by-collector report (primary sales attribution) |
| Who generated the bill | `bills.created_by` | Bill detail |
| Who adjusted an item | `order_item_adjustments.adjusted_by` (+ `approval_method`) | Corrections report, bill detail |
| Who closed the table | `table_sessions.closed_by` | Session history |
