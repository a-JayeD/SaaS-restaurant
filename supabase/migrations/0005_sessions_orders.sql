-- 0005 · Service: table sessions, orders (kitchen tickets), items, events, adjustments, approval grants

create table public.table_sessions (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null,
  table_id      uuid not null,
  status        public.table_session_status not null default 'open',
  opened_at     timestamptz not null default now(),
  opened_by     uuid not null references public.user_profiles (id),
  closed_at     timestamptz,
  closed_by     uuid references public.user_profiles (id),
  business_date date not null,
  constraint fk_sessions_table foreign key (table_id, restaurant_id) references public.restaurant_tables (id, restaurant_id),
  constraint ck_sessions_closed check ((status = 'closed') = (closed_at is not null and closed_by is not null))
);
create unique index ux_sessions_one_open_per_table on public.table_sessions (table_id) where status = 'open';
create unique index ux_sessions_id_restaurant on public.table_sessions (id, restaurant_id);
create index ix_sessions_restaurant_open on public.table_sessions (restaurant_id) where status = 'open';
create index ix_sessions_restaurant_date on public.table_sessions (restaurant_id, business_date);
create index ix_sessions_table_restaurant on public.table_sessions (table_id, restaurant_id);
create index ix_sessions_opened_by on public.table_sessions (opened_by);
create index ix_sessions_closed_by on public.table_sessions (closed_by);

create table public.orders (
  id                    uuid primary key default gen_random_uuid(),
  restaurant_id         uuid not null,
  session_id            uuid not null,
  table_id              uuid not null,
  order_no              integer not null check (order_no > 0),
  business_date         date not null,
  status                public.order_status not null default 'new',
  note                  text check (note is null or char_length(note) <= 300),
  subtotal              numeric(12,2) not null default 0 check (subtotal >= 0),
  created_by            uuid not null references public.user_profiles (id),
  created_at            timestamptz not null default now(),
  preparing_at          timestamptz,
  preparing_by          uuid references public.user_profiles (id),
  ready_at              timestamptz,
  ready_by              uuid references public.user_profiles (id),
  picked_up_at          timestamptz,
  picked_up_by          uuid references public.user_profiles (id),
  cancelled_at          timestamptz,
  last_status_change_at timestamptz,
  last_status_change_by uuid references public.user_profiles (id),
  kitchen_changed_at    timestamptz,
  bill_id               uuid,
  constraint fk_orders_session foreign key (session_id, restaurant_id) references public.table_sessions (id, restaurant_id),
  constraint fk_orders_table foreign key (table_id, restaurant_id) references public.restaurant_tables (id, restaurant_id),
  constraint ck_orders_picked check (status <> 'picked_up' or (picked_up_by is not null and picked_up_at is not null)),
  constraint ck_orders_cancelled check ((status = 'cancelled') = (cancelled_at is not null))
);
create unique index ux_orders_daily_no on public.orders (restaurant_id, business_date, order_no);
create unique index ux_orders_id_restaurant on public.orders (id, restaurant_id);
create index ix_orders_kitchen on public.orders (restaurant_id, status, created_at) where status in ('new', 'preparing', 'ready');
create index ix_orders_session on public.orders (session_id);
create index ix_orders_session_restaurant on public.orders (session_id, restaurant_id);
create index ix_orders_table_restaurant on public.orders (table_id, restaurant_id);
create index ix_orders_unbilled on public.orders (session_id) where bill_id is null and status <> 'cancelled';
create index ix_orders_creator_date on public.orders (restaurant_id, business_date, created_by);
create index ix_orders_bill on public.orders (bill_id, restaurant_id);
create index ix_orders_created_by on public.orders (created_by);
create index ix_orders_preparing_by on public.orders (preparing_by);
create index ix_orders_ready_by on public.orders (ready_by);
create index ix_orders_picked_up_by on public.orders (picked_up_by);
create index ix_orders_last_status_change_by on public.orders (last_status_change_by);

create table public.order_items (
  id                uuid primary key default gen_random_uuid(),
  restaurant_id     uuid not null,
  order_id          uuid not null,
  menu_item_id      uuid not null,
  item_name_bn      text,
  item_name_en      text,
  unit_price        numeric(12,2) not null check (unit_price >= 0),
  ordered_quantity  integer not null check (ordered_quantity between 1 and 99),
  quantity          integer not null,
  customizations    jsonb not null default '[]'::jsonb check (jsonb_typeof(customizations) = 'array'),
  note              text check (note is null or char_length(note) <= 140),
  line_total        numeric(12,2) generated always as (unit_price * quantity) stored,
  changed_at        timestamptz,
  sort_order        smallint not null default 0,
  created_at        timestamptz not null default now(),
  constraint fk_order_items_order foreign key (order_id, restaurant_id) references public.orders (id, restaurant_id),
  constraint fk_order_items_menu_item foreign key (menu_item_id, restaurant_id) references public.menu_items (id, restaurant_id),
  constraint ck_order_items_quantity check (quantity >= 0 and quantity <= ordered_quantity)
);
create unique index ux_order_items_id_restaurant on public.order_items (id, restaurant_id);
create index ix_order_items_order on public.order_items (order_id);
create index ix_order_items_order_restaurant on public.order_items (order_id, restaurant_id);
create index ix_order_items_menu_item on public.order_items (menu_item_id, restaurant_id);

create table public.order_status_events (
  id            bigint generated always as identity primary key,
  restaurant_id uuid not null,
  order_id      uuid not null,
  from_status   public.order_status,
  to_status     public.order_status not null,
  actor_id      uuid not null references public.user_profiles (id),
  is_undo       boolean not null default false,
  created_at    timestamptz not null default now(),
  constraint fk_order_events_order foreign key (order_id, restaurant_id) references public.orders (id, restaurant_id)
);
create index ix_order_events_order on public.order_status_events (order_id, created_at);
create index ix_order_events_order_restaurant on public.order_status_events (order_id, restaurant_id);
create index ix_order_events_actor on public.order_status_events (actor_id);

create table public.approval_grants (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id),
  purpose       text not null default 'served_correction' check (purpose in ('served_correction')),
  granted_to    uuid not null references public.user_profiles (id),
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null default (now() + interval '10 minutes'),
  used_at       timestamptz,
  used_for      text check (used_for is null or char_length(used_for) <= 120)
);
create index ix_approval_grants_restaurant on public.approval_grants (restaurant_id);
create index ix_approval_grants_granted_to on public.approval_grants (granted_to);

create table public.order_item_adjustments (
  id                   uuid primary key default gen_random_uuid(),
  restaurant_id        uuid not null,
  order_id             uuid not null,
  order_item_id        uuid not null,
  previous_quantity    integer not null,
  new_quantity         integer not null,
  reason               public.adjustment_reason not null,
  reason_note          text check (reason_note is null or char_length(reason_note) <= 200),
  stage                public.adjustment_stage not null,
  order_status_at_time public.order_status not null,
  context              text not null check (context in ('order_edit', 'billing')),
  bill_id              uuid,
  approval_method      public.approval_method not null default 'none',
  approval_grant_id    uuid references public.approval_grants (id),
  adjusted_by          uuid not null references public.user_profiles (id),
  created_at           timestamptz not null default now(),
  constraint fk_adjustments_order foreign key (order_id, restaurant_id) references public.orders (id, restaurant_id),
  constraint fk_adjustments_item foreign key (order_item_id, restaurant_id) references public.order_items (id, restaurant_id),
  constraint ck_adjustments_reduce check (new_quantity >= 0 and new_quantity < previous_quantity),
  constraint ck_adjustments_note check (reason <> 'other' or char_length(btrim(coalesce(reason_note, ''))) >= 3),
  constraint ck_adjustments_approval check (approval_method <> 'owner_pin' or approval_grant_id is not null)
);
create index ix_adjustments_item on public.order_item_adjustments (order_item_id, created_at);
create index ix_adjustments_item_restaurant on public.order_item_adjustments (order_item_id, restaurant_id);
create index ix_adjustments_order_restaurant on public.order_item_adjustments (order_id, restaurant_id);
create index ix_adjustments_served on public.order_item_adjustments (restaurant_id, created_at) where stage = 'served';
create index ix_adjustments_restaurant_created on public.order_item_adjustments (restaurant_id, created_at);
create index ix_adjustments_bill on public.order_item_adjustments (bill_id, restaurant_id);
create index ix_adjustments_grant on public.order_item_adjustments (approval_grant_id);
create index ix_adjustments_adjusted_by on public.order_item_adjustments (adjusted_by);
