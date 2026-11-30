-- 0006 · Money: bills, bill items, payments, dues, direct sales

create table public.bills (
  id                     uuid primary key default gen_random_uuid(),
  restaurant_id          uuid not null references public.restaurants (id),
  bill_no                bigint not null check (bill_no > 0),
  source                 public.bill_source not null,
  session_id             uuid,
  table_id               uuid,
  table_label_snapshot   text,
  header_snapshot        jsonb not null,
  subtotal               numeric(12,2) not null check (subtotal >= 0),
  vat_percent            numeric(5,2)  not null default 0 check (vat_percent >= 0),
  vat_amount             numeric(12,2) not null default 0 check (vat_amount >= 0),
  service_charge_percent numeric(5,2)  not null default 0 check (service_charge_percent >= 0),
  service_charge_amount  numeric(12,2) not null default 0 check (service_charge_amount >= 0),
  rounding_adjustment    numeric(12,2) not null default 0,
  total_amount           numeric(12,2) not null check (total_amount >= 0),
  paid_amount            numeric(12,2) not null default 0 check (paid_amount >= 0),
  written_off_amount     numeric(12,2) not null default 0 check (written_off_amount >= 0),
  due_amount             numeric(12,2) not null,
  status                 public.bill_status not null default 'open',
  business_date          date not null,
  created_by             uuid not null references public.user_profiles (id),
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  settled_at             timestamptz,
  settled_by             uuid references public.user_profiles (id),
  voided_at              timestamptz,
  voided_by              uuid references public.user_profiles (id),
  void_reason            text check (void_reason is null or char_length(void_reason) <= 200),
  constraint fk_bills_session foreign key (session_id, restaurant_id) references public.table_sessions (id, restaurant_id),
  constraint fk_bills_table foreign key (table_id, restaurant_id) references public.restaurant_tables (id, restaurant_id),
  constraint ck_bills_balance check (due_amount = total_amount - paid_amount - written_off_amount and due_amount >= 0),
  constraint ck_bills_void check ((status = 'void') = (voided_at is not null and voided_by is not null and void_reason is not null)),
  constraint ck_bills_void_unpaid check (status <> 'void' or paid_amount = 0),
  constraint ck_bills_source check ((source = 'table') = (session_id is not null and table_id is not null)),
  constraint ck_bills_totals check (total_amount = subtotal + vat_amount + service_charge_amount + rounding_adjustment)
);
create unique index ux_bills_no on public.bills (restaurant_id, bill_no);
create unique index ux_bills_id_restaurant on public.bills (id, restaurant_id);
create index ix_bills_restaurant_date on public.bills (restaurant_id, business_date);
create index ix_bills_restaurant_created on public.bills (restaurant_id, created_at desc, id desc);
create index ix_bills_session on public.bills (session_id);
create index ix_bills_session_restaurant on public.bills (session_id, restaurant_id);
create index ix_bills_table_restaurant on public.bills (table_id, restaurant_id);
create index ix_bills_open on public.bills (restaurant_id) where status = 'open';
create index ix_bills_created_by on public.bills (created_by);
create index ix_bills_settled_by on public.bills (settled_by);
create index ix_bills_voided_by on public.bills (voided_by);

-- An order belongs to at most one active bill (D-07). Voiding a bill clears orders.bill_id.
alter table public.orders
  add constraint fk_orders_bill foreign key (bill_id, restaurant_id) references public.bills (id, restaurant_id);
-- Adjustments made while generating a bill reference it; the bill row is inserted later in the same transaction.
alter table public.order_item_adjustments
  add constraint fk_adjustments_bill foreign key (bill_id, restaurant_id) references public.bills (id, restaurant_id)
  deferrable initially deferred;

create table public.bill_items (
  id               uuid primary key default gen_random_uuid(),
  restaurant_id    uuid not null,
  bill_id          uuid not null,
  order_id         uuid,
  order_item_id    uuid,
  menu_item_id     uuid,
  item_name_bn     text,
  item_name_en     text,
  unit_price       numeric(12,2) not null check (unit_price >= 0),
  ordered_quantity integer not null check (ordered_quantity >= 1),
  billed_quantity  integer not null,
  line_total       numeric(12,2) generated always as (unit_price * billed_quantity) stored,
  customizations   jsonb not null default '[]'::jsonb,
  note             text,
  sort_order       smallint not null default 0,
  constraint fk_bill_items_bill foreign key (bill_id, restaurant_id) references public.bills (id, restaurant_id),
  constraint fk_bill_items_order foreign key (order_id, restaurant_id) references public.orders (id, restaurant_id),
  constraint fk_bill_items_order_item foreign key (order_item_id, restaurant_id) references public.order_items (id, restaurant_id),
  constraint fk_bill_items_menu_item foreign key (menu_item_id, restaurant_id) references public.menu_items (id, restaurant_id),
  constraint ck_bill_items_quantity check (billed_quantity between 0 and ordered_quantity),
  constraint ck_bill_items_name check (coalesce(nullif(btrim(item_name_bn), ''), nullif(btrim(item_name_en), '')) is not null)
);
create unique index ux_bill_items_bill_order_item on public.bill_items (bill_id, order_item_id) where order_item_id is not null;
create index ix_bill_items_bill on public.bill_items (bill_id, restaurant_id);
create index ix_bill_items_order on public.bill_items (order_id, restaurant_id);
create index ix_bill_items_order_item on public.bill_items (order_item_id, restaurant_id);
create index ix_bill_items_menu_item on public.bill_items (menu_item_id, restaurant_id);

create table public.payments (
  id                  uuid primary key default gen_random_uuid(),
  restaurant_id       uuid not null,
  bill_id             uuid not null,
  kind                public.payment_kind not null,
  amount              numeric(12,2) not null check (amount > 0),
  method              public.payment_method not null,
  amount_tendered     numeric(12,2),
  change_given        numeric(12,2),
  reference           text check (reference is null or char_length(reference) <= 40),
  remaining_due_after numeric(12,2) not null check (remaining_due_after >= 0),
  status              public.payment_status not null default 'valid',
  collected_by        uuid not null references public.user_profiles (id),
  collected_at        timestamptz not null default now(),
  business_date       date not null,
  voided_at           timestamptz,
  voided_by           uuid references public.user_profiles (id),
  void_reason         text check (void_reason is null or char_length(void_reason) <= 200),
  constraint fk_payments_bill foreign key (bill_id, restaurant_id) references public.bills (id, restaurant_id),
  constraint ck_payments_change check (
    (amount_tendered is null and change_given is null)
    or (amount_tendered >= amount and change_given = amount_tendered - amount)
  ),
  constraint ck_payments_void check (
    (status = 'valid' and voided_at is null and voided_by is null)
    or (status = 'void' and voided_at is not null and voided_by is not null and void_reason is not null)
  )
);
create index ix_payments_bill on public.payments (bill_id);
create index ix_payments_bill_restaurant on public.payments (bill_id, restaurant_id);
create index ix_payments_collector_date on public.payments (restaurant_id, business_date, collected_by) where status = 'valid';
create index ix_payments_restaurant_date on public.payments (restaurant_id, business_date);
create index ix_payments_restaurant_collected on public.payments (restaurant_id, collected_at desc, id desc);
create index ix_payments_collected_by on public.payments (collected_by);
create index ix_payments_voided_by on public.payments (voided_by);

create table public.due_records (
  id                 uuid primary key default gen_random_uuid(),
  restaurant_id      uuid not null,
  bill_id            uuid not null,
  original_amount    numeric(12,2) not null check (original_amount > 0),
  outstanding_amount numeric(12,2) not null check (outstanding_amount >= 0),
  written_off_amount numeric(12,2) not null default 0 check (written_off_amount >= 0),
  reason             text not null check (char_length(btrim(reason)) between 3 and 200),
  note               text check (note is null or char_length(note) <= 300),
  customer_name      text check (customer_name is null or char_length(customer_name) <= 80),
  customer_phone     text check (customer_phone is null or customer_phone ~ '^\+8801[3-9][0-9]{8}$'),
  status             public.due_status not null default 'open',
  business_date      date not null,
  created_by         uuid not null references public.user_profiles (id),
  created_at         timestamptz not null default now(),
  settled_at         timestamptz,
  written_off_at     timestamptz,
  written_off_by     uuid references public.user_profiles (id),
  write_off_reason   text check (write_off_reason is null or char_length(write_off_reason) <= 200),
  updated_at         timestamptz not null default now(),
  constraint fk_due_records_bill foreign key (bill_id, restaurant_id) references public.bills (id, restaurant_id),
  constraint ck_due_records_status check (
    (status = 'open' and outstanding_amount > 0)
    or (status = 'settled' and outstanding_amount = 0 and settled_at is not null)
    or (status = 'written_off' and outstanding_amount = 0 and written_off_at is not null
        and written_off_by is not null and write_off_reason is not null)
  )
);
create unique index ux_due_records_bill on public.due_records (bill_id);
create index ix_due_records_bill_restaurant on public.due_records (bill_id, restaurant_id);
create index ix_due_records_open on public.due_records (restaurant_id, created_at) where status = 'open';
create index ix_due_records_restaurant_created on public.due_records (restaurant_id, created_at desc);
create index ix_due_records_created_by on public.due_records (created_by);
create index ix_due_records_written_off_by on public.due_records (written_off_by);

create table public.direct_sales (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null,
  bill_id       uuid not null,
  description   text check (description is null or char_length(description) <= 200),
  customer_name text check (customer_name is null or char_length(customer_name) <= 80),
  sold_at       timestamptz not null default now(),
  recorded_by   uuid not null references public.user_profiles (id),
  created_at    timestamptz not null default now(),
  constraint fk_direct_sales_bill foreign key (bill_id, restaurant_id) references public.bills (id, restaurant_id)
);
create unique index ux_direct_sales_bill on public.direct_sales (bill_id);
create index ix_direct_sales_bill_restaurant on public.direct_sales (bill_id, restaurant_id);
create index ix_direct_sales_restaurant on public.direct_sales (restaurant_id, sold_at desc);
create index ix_direct_sales_recorded_by on public.direct_sales (recorded_by);
