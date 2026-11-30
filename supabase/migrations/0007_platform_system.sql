-- 0007 · Platform and system: fee ledger, settings, counters, idempotency, notifications, push, audit

create table public.subscription_records (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id),
  period_month  date not null check (extract(day from period_month) = 1),
  amount_due    numeric(12,2) not null check (amount_due >= 0),
  amount_paid   numeric(12,2) not null default 0,
  status        public.subscription_status not null default 'unpaid',
  paid_on       date,
  method        public.payment_method,
  note          text check (note is null or char_length(note) <= 300),
  recorded_by   uuid references public.user_profiles (id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint ck_subscription_paid check (amount_paid >= 0 and amount_paid <= amount_due)
);
create unique index ux_subscription_restaurant_month on public.subscription_records (restaurant_id, period_month);
create index ix_subscription_month on public.subscription_records (period_month);
create index ix_subscription_recorded_by on public.subscription_records (recorded_by);

create table public.system_settings (
  key         text primary key check (key ~ '^[a-z_]{2,60}$'),
  value       jsonb,
  is_public   boolean not null default false,
  description text,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.user_profiles (id)
);
create index ix_system_settings_updated_by on public.system_settings (updated_by);

insert into public.system_settings (key, value, is_public, description) values
  ('support_phone',       '"+8801700000000"'::jsonb, true,  'Platform support phone shown on the forgot-password sheet'),
  ('default_monthly_fee', '1500'::jsonb,             false, 'Default monthly fee (BDT) prefilled for new restaurants'),
  ('maintenance_banner',  'null'::jsonb,             true,  'Optional banner text shown to all staff'),
  ('min_app_version',     '"1.0.0"'::jsonb,          true,  'Clients older than this must reload');

create table public.restaurant_counters (
  restaurant_id uuid not null references public.restaurants (id),
  counter_key   text not null check (counter_key in ('order_no', 'bill_no')),
  scope_date    date not null,
  value         bigint not null,
  primary key (restaurant_id, counter_key, scope_date)
);

create table public.idempotency_keys (
  key           uuid primary key,
  user_id       uuid not null,
  operation     text not null,
  restaurant_id uuid,
  response      jsonb,
  created_at    timestamptz not null default now()
);
create index ix_idempotency_created on public.idempotency_keys (created_at);

create table public.notifications (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id),
  recipient_id  uuid not null references public.user_profiles (id),
  type          public.notification_type not null,
  order_id      uuid,
  bill_id       uuid,
  payload       jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  read_at       timestamptz,
  resolved_at   timestamptz
);
create index ix_notifications_inbox on public.notifications (recipient_id, created_at desc) where resolved_at is null;
create index ix_notifications_order on public.notifications (order_id) where resolved_at is null;
create index ix_notifications_restaurant on public.notifications (restaurant_id);
create index ix_notifications_purge on public.notifications (created_at) where resolved_at is not null or read_at is not null;

create table public.push_subscriptions (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references public.user_profiles (id),
  endpoint        text not null check (char_length(endpoint) <= 1000),
  p256dh          text not null check (char_length(p256dh) <= 200),
  auth            text not null check (char_length(auth) <= 100),
  user_agent      text check (user_agent is null or char_length(user_agent) <= 300),
  created_at      timestamptz not null default now(),
  last_success_at timestamptz,
  failure_count   smallint not null default 0
);
create unique index ux_push_endpoint on public.push_subscriptions (endpoint);
create index ix_push_user on public.push_subscriptions (user_id);

create table public.audit_logs (
  id            bigint generated always as identity primary key,
  restaurant_id uuid references public.restaurants (id),
  scope         text not null check (scope in ('platform', 'tenant')),
  actor_id      uuid references public.user_profiles (id),
  action        text not null check (action ~ '^[a-z_]+\.[a-z_]+$'),
  entity_table  text,
  entity_id     uuid,
  old_data      jsonb,
  new_data      jsonb,
  metadata      jsonb,
  created_at    timestamptz not null default now()
);
create index ix_audit_restaurant_created on public.audit_logs (restaurant_id, created_at desc);
create index ix_audit_entity on public.audit_logs (entity_table, entity_id);
create index ix_audit_action_created on public.audit_logs (action, created_at desc);
create index ix_audit_scope_created on public.audit_logs (scope, created_at desc);
create index ix_audit_actor on public.audit_logs (actor_id);
