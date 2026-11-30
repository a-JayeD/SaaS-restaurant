-- 0003 · Identity and tenancy: profiles, platform admins, restaurants, settings, secrets, memberships

create or replace function app.generate_menu_code() returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_alphabet constant text := 'abcdefghjkmnpqrstuvwxyz23456789';  -- no 0/1/i/l/o (D-18)
  v_code text;
  v_byte int;
begin
  loop
    v_code := '';
    while char_length(v_code) < 7 loop
      v_byte := get_byte(extensions.gen_random_bytes(1), 0);
      if v_byte < 248 then                     -- rejection sampling: 248 = 31 * 8, no modulo bias
        v_code := v_code || substr(v_alphabet, 1 + (v_byte % 31), 1);
      end if;
    end loop;
    exit when not exists (select 1 from public.restaurants r where r.menu_code = v_code);
  end loop;
  return v_code;
end $$;

-- ───────────────────────────── user_profiles ─────────────────────────────
create table public.user_profiles (
  id                   uuid primary key references auth.users (id),   -- no cascade: history protects the user
  full_name            text not null check (char_length(btrim(full_name)) between 2 and 80),
  phone                text not null check (phone ~ '^\+8801[3-9][0-9]{8}$'),
  avatar_path          text check (avatar_path is null or char_length(avatar_path) <= 300),
  ui_language          public.ui_language,
  numeral_style        public.numeral_style,
  theme                text not null default 'system' check (theme in ('system', 'light', 'dark')),
  lite_mode            text not null default 'auto' check (lite_mode in ('auto', 'on', 'off')),
  audio_assist         boolean not null default false,
  must_change_password boolean not null default false,
  is_active            boolean not null default true,
  last_seen_at         timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  created_by           uuid references public.user_profiles (id)
);
create unique index ux_user_profiles_phone on public.user_profiles (phone);
create index ix_user_profiles_created_by on public.user_profiles (created_by);

-- ───────────────────────────── platform_admins ─────────────────────────────
create table public.platform_admins (
  user_id    uuid primary key references public.user_profiles (id),
  note       text check (note is null or char_length(note) <= 200),
  created_at timestamptz not null default now(),
  created_by uuid references public.user_profiles (id)
);
create index ix_platform_admins_created_by on public.platform_admins (created_by);

-- ───────────────────────────── restaurants ─────────────────────────────
create table public.restaurants (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null check (char_length(btrim(name)) between 2 and 120),
  owner_name         text not null check (char_length(btrim(owner_name)) between 2 and 80),
  owner_phone        text not null check (owner_phone ~ '^\+8801[3-9][0-9]{8}$'),
  contact_phone      text not null check (contact_phone ~ '^\+880[0-9]{6,11}$'),
  address            text not null check (char_length(btrim(address)) between 5 and 300),
  menu_code          text not null default app.generate_menu_code()
                       check (menu_code ~ '^[a-hj-km-np-z2-9]{6,8}$'),
  monthly_fee        numeric(12,2) not null default 0 check (monthly_fee >= 0 and monthly_fee < 10000000),
  account_created_on date not null default ((now() at time zone 'Asia/Dhaka')::date),
  status             public.restaurant_status not null default 'active',
  status_reason      text check (status_reason is null or char_length(status_reason) <= 300),
  status_changed_at  timestamptz,
  status_changed_by  uuid references public.user_profiles (id),
  timezone           text not null default 'Asia/Dhaka',
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  created_by         uuid references public.user_profiles (id)
);
create unique index ux_restaurants_menu_code on public.restaurants (menu_code);
create index ix_restaurants_status on public.restaurants (status);
create index ix_restaurants_status_changed_by on public.restaurants (status_changed_by);
create index ix_restaurants_created_by on public.restaurants (created_by);

-- ───────────────────────────── menu_templates (needed by settings FK) ─────────────────────────────
create table public.menu_templates (
  key                text primary key check (key ~ '^[a-z_]{3,40}$'),
  name_bn            text not null,
  name_en            text not null,
  description_bn     text,
  description_en     text,
  preview_image_path text,
  is_active          boolean not null default true,
  sort_order         smallint not null default 0,
  default_config     jsonb not null default '{}'::jsonb
);

insert into public.menu_templates (key, name_bn, name_en, description_bn, description_en, sort_order) values
  ('classic',          'ক্লাসিক রেস্টুরেন্ট', 'Classic Restaurant', 'ঐতিহ্যবাহী ছাপা মেনুর মতো মার্জিত নকশা', 'Elegant, traditional printed-menu feel', 1),
  ('modern_cards',     'মডার্ন কার্ড',        'Modern Cards',       'ছবিসহ রঙিন কার্ড, সবচেয়ে আকর্ষণীয়',     'Vibrant, appetizing, photo-led cards', 2),
  ('minimal',          'মিনিমাল মেনু',        'Minimal Menu',       'দ্রুত, পরিষ্কার, কম ডেটা',              'Fast, clean, text-first, lowest data use', 3),
  ('premium_dark',     'প্রিমিয়াম ডার্ক',      'Premium Dark',       'সন্ধ্যার রাজকীয় ডাইনিংয়ের জন্য',        'Luxurious evening-dining look', 4),
  ('bengali_heritage', 'বাংলা ঐতিহ্য',        'Bengali Heritage',   'নকশিকাঁথা-অনুপ্রাণিত উষ্ণ বাংলা নকশা',   'Warm Bangladeshi character, nakshi kantha accents', 5);

-- ───────────────────────────── restaurant_settings (1:1) ─────────────────────────────
create table public.restaurant_settings (
  restaurant_id                   uuid primary key references public.restaurants (id),
  display_name_bn                 text check (display_name_bn is null or char_length(display_name_bn) <= 120),
  display_name_en                 text check (display_name_en is null or char_length(display_name_en) <= 120),
  tagline_bn                      text check (tagline_bn is null or char_length(tagline_bn) <= 120),
  tagline_en                      text check (tagline_en is null or char_length(tagline_en) <= 120),
  logo_path                       text check (logo_path is null or char_length(logo_path) <= 300),
  cover_path                      text check (cover_path is null or char_length(cover_path) <= 300),
  menu_template_key               text not null default 'modern_cards' references public.menu_templates (key),
  default_ui_language             public.ui_language not null default 'bn_en',
  numeral_style                   public.numeral_style not null default 'latin',
  business_day_start_hour         smallint not null default 4 check (business_day_start_hour between 0 and 23),
  vat_percent                     numeric(5,2) not null default 0 check (vat_percent between 0 and 30),
  service_charge_percent          numeric(5,2) not null default 0 check (service_charge_percent between 0 and 30),
  served_correction_policy        public.served_correction_policy not null default 'owner_pin',
  kitchen_late_minutes            smallint not null default 15 check (kitchen_late_minutes between 5 and 120),
  customization_presets           jsonb not null default '[
    {"key": "extra_spicy",  "bn": "ঝাল বেশি",     "en": "Extra spicy"},
    {"key": "less_spicy",   "bn": "ঝাল কম",       "en": "Less spicy"},
    {"key": "extra_cheese", "bn": "চিজ বেশি",     "en": "Extra cheese"},
    {"key": "less_salt",    "bn": "লবণ কম",       "en": "Less salt"},
    {"key": "no_onion",     "bn": "পেঁয়াজ ছাড়া",  "en": "No onion"},
    {"key": "less_oil",     "bn": "তেল কম",       "en": "Less oil"},
    {"key": "no_sugar",     "bn": "চিনি ছাড়া",    "en": "No sugar"},
    {"key": "parcel",       "bn": "পার্সেল",      "en": "Parcel"}
  ]'::jsonb,
  receipt_footer_bn               text check (receipt_footer_bn is null or char_length(receipt_footer_bn) <= 200),
  receipt_footer_en               text check (receipt_footer_en is null or char_length(receipt_footer_en) <= 200),
  show_unavailable_on_public_menu boolean not null default true,
  updated_at                      timestamptz not null default now(),
  updated_by                      uuid references public.user_profiles (id),
  constraint ck_settings_presets check (
    jsonb_typeof(customization_presets) = 'array' and jsonb_array_length(customization_presets) <= 30
  )
);
create index ix_settings_template on public.restaurant_settings (menu_template_key);
create index ix_settings_updated_by on public.restaurant_settings (updated_by);

-- ───────────────────────────── restaurant_secrets (never client readable) ─────────────────────────────
create table public.restaurant_secrets (
  restaurant_id       uuid primary key references public.restaurants (id),
  approval_pin_hash   text,
  pin_set_at          timestamptz,
  pin_set_by          uuid references public.user_profiles (id),
  pin_failed_attempts smallint not null default 0 check (pin_failed_attempts between 0 and 10),
  pin_locked_until    timestamptz
);
create index ix_secrets_pin_set_by on public.restaurant_secrets (pin_set_by);

-- ───────────────────────────── restaurant_memberships ─────────────────────────────
create table public.restaurant_memberships (
  id                uuid primary key default gen_random_uuid(),
  restaurant_id     uuid not null references public.restaurants (id),
  user_id           uuid not null references public.user_profiles (id),
  role              public.membership_role not null,
  status            public.membership_status not null default 'active',
  short_address     text check (short_address is null or char_length(short_address) <= 120),
  joined_on         date not null default ((now() at time zone 'Asia/Dhaka')::date),
  status_changed_at timestamptz,
  status_changed_by uuid references public.user_profiles (id),
  status_reason     text check (status_reason is null or char_length(status_reason) <= 300),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  created_by        uuid references public.user_profiles (id)
);
create unique index ux_memberships_restaurant_user on public.restaurant_memberships (restaurant_id, user_id);
create unique index ux_memberships_id_restaurant on public.restaurant_memberships (id, restaurant_id);
create index ix_memberships_user_active on public.restaurant_memberships (user_id) where status = 'active';
create index ix_memberships_user on public.restaurant_memberships (user_id);
create index ix_memberships_restaurant_role on public.restaurant_memberships (restaurant_id, role) where status = 'active';
create index ix_memberships_status_changed_by on public.restaurant_memberships (status_changed_by);
create index ix_memberships_created_by on public.restaurant_memberships (created_by);
