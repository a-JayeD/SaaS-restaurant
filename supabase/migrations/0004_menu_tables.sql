-- 0004 · Menu and floor: categories, items, tables

create table public.menu_categories (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id),
  name_bn       text check (name_bn is null or char_length(name_bn) <= 60),
  name_en       text check (name_en is null or char_length(name_en) <= 60),
  sort_order    integer not null default 0,
  is_visible    boolean not null default true,
  archived_at   timestamptz,
  archived_by   uuid references public.user_profiles (id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  created_by    uuid default auth.uid() references public.user_profiles (id),
  constraint ck_menu_categories_name check (coalesce(nullif(btrim(name_bn), ''), nullif(btrim(name_en), '')) is not null)
);
create unique index ux_menu_categories_id_restaurant on public.menu_categories (id, restaurant_id);
create index ix_menu_categories_restaurant_sort on public.menu_categories (restaurant_id, sort_order) where archived_at is null;
create index ix_menu_categories_restaurant on public.menu_categories (restaurant_id);
create index ix_menu_categories_archived_by on public.menu_categories (archived_by);
create index ix_menu_categories_created_by on public.menu_categories (created_by);

create table public.menu_items (
  id               uuid primary key default gen_random_uuid(),
  restaurant_id    uuid not null references public.restaurants (id),
  category_id      uuid not null,
  name_bn          text check (name_bn is null or char_length(name_bn) <= 80),
  name_en          text check (name_en is null or char_length(name_en) <= 80),
  description_bn   text check (description_bn is null or char_length(description_bn) <= 500),
  description_en   text check (description_en is null or char_length(description_en) <= 500),
  price            numeric(12,2) not null check (price >= 0 and price < 1000000),
  image_path       text check (image_path is null or char_length(image_path) <= 300),
  image_thumb_path text check (image_thumb_path is null or char_length(image_thumb_path) <= 300),
  is_available     boolean not null default true,
  sort_order       integer not null default 0,
  archived_at      timestamptz,
  archived_by      uuid references public.user_profiles (id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  created_by       uuid default auth.uid() references public.user_profiles (id),
  constraint fk_menu_items_category foreign key (category_id, restaurant_id)
    references public.menu_categories (id, restaurant_id),
  constraint ck_menu_items_name check (coalesce(nullif(btrim(name_bn), ''), nullif(btrim(name_en), '')) is not null)
);
create unique index ux_menu_items_id_restaurant on public.menu_items (id, restaurant_id);
create index ix_menu_items_category_sort on public.menu_items (category_id, sort_order) where archived_at is null;
create index ix_menu_items_category_restaurant on public.menu_items (category_id, restaurant_id);
create index ix_menu_items_restaurant on public.menu_items (restaurant_id) where archived_at is null;
create index ix_menu_items_restaurant_all on public.menu_items (restaurant_id);
create index ix_menu_items_archived_by on public.menu_items (archived_by);
create index ix_menu_items_created_by on public.menu_items (created_by);

create table public.restaurant_tables (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id),
  label         text not null check (char_length(btrim(label)) between 1 and 20),
  sort_order    integer not null default 0,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  created_by    uuid default auth.uid() references public.user_profiles (id)
);
create unique index ux_tables_id_restaurant on public.restaurant_tables (id, restaurant_id);
create unique index ux_tables_active_label on public.restaurant_tables (restaurant_id, lower(btrim(label))) where is_active;
create index ix_tables_restaurant on public.restaurant_tables (restaurant_id);
create index ix_tables_created_by on public.restaurant_tables (created_by);
