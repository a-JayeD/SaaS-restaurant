-- ═══════════════════════════════════════════════════════════════════════════════════════════════
-- Restaurant OS · deployment verification (read-only). Run in Supabase → SQL Editor AFTER applying migrations
-- 0001…0020. Every row must show ok = true (pg_cron may show "ok = null" only on a local test database).
-- This file is executed by the automated test tests/db/95_verify_deployment.test.ts, so the expected numbers below
-- always match the migrations in this repository. If you add a migration, update the numbers AND the test.
-- ═══════════════════════════════════════════════════════════════════════════════════════════════
with
expected_tables(name) as (values
  ('approval_grants'), ('audit_logs'), ('bill_items'), ('bills'), ('direct_sales'), ('due_records'), ('idempotency_keys'),
  ('menu_categories'), ('menu_items'), ('menu_templates'), ('notifications'), ('order_item_adjustments'), ('order_items'),
  ('order_status_events'), ('orders'), ('payments'), ('platform_admins'), ('push_subscriptions'), ('restaurant_counters'),
  ('restaurant_memberships'), ('restaurant_secrets'), ('restaurant_settings'), ('restaurant_tables'), ('restaurants'),
  ('subscription_records'), ('system_settings'), ('table_sessions'), ('user_profiles')),
expected_storage_policies(name) as (values
  ('avatars_member_select'), ('avatars_owner_delete'), ('avatars_owner_insert'), ('avatars_owner_update'),
  ('menu_images_owner_delete'), ('menu_images_owner_insert'), ('menu_images_owner_select'), ('menu_images_owner_update')),
expected_realtime(name) as (values ('bills'), ('notifications'), ('order_items'), ('orders'), ('payments'), ('table_sessions')),
key_functions(name) as (values
  ('get_my_context'), ('get_public_menu'), ('place_order'), ('create_bill'), ('settle_bill'), ('collect_due_payment'),
  ('close_table_session'), ('record_direct_sale'), ('report_sales_summary'), ('admin_provision_restaurant'),
  ('bootstrap_platform_admin'), ('bootstrap_platform_admin_needed')),
pub_tables as (select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
               where n.nspname = 'public' and c.relkind = 'r'),
checks(step, item, found, expected, ok) as (
  -- Step 8: tables
  select 8, 'tables in schema public', (select count(*) from pub_tables)::text, '28',
         (select count(*) from pub_tables) = 28
  union all
  select 8, 'missing tables', coalesce((select string_agg(name, ', ') from expected_tables where name not in (select relname from pub_tables)), 'none'), 'none',
         not exists (select 1 from expected_tables where name not in (select relname from pub_tables))
  -- Step 9: indexes and constraints
  union all
  select 9, 'indexes in public', (select count(*) from pg_indexes where schemaname = 'public')::text, '148',
         (select count(*) from pg_indexes where schemaname = 'public') = 148
  union all
  select 9, 'foreign keys', (select count(*) from pg_constraint c join pg_namespace n on n.oid = c.connamespace where n.nspname = 'public' and contype = 'f')::text, '73',
         (select count(*) from pg_constraint c join pg_namespace n on n.oid = c.connamespace where n.nspname = 'public' and contype = 'f') = 73
  union all
  select 9, 'check constraints', (select count(*) from pg_constraint c join pg_namespace n on n.oid = c.connamespace where n.nspname = 'public' and contype = 'c')::text, '109',
         (select count(*) from pg_constraint c join pg_namespace n on n.oid = c.connamespace where n.nspname = 'public' and contype = 'c') = 109
  union all
  select 9, 'triggers (no-delete, immutability, audit…)', (select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and not t.tgisinternal)::text, '60',
         (select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and not t.tgisinternal) = 60
  -- Step 10: Row Level Security
  union all
  select 10, 'tables WITHOUT row level security', coalesce((select string_agg(relname, ', ') from pub_tables where not relrowsecurity), 'none'), 'none',
         not exists (select 1 from pub_tables where not relrowsecurity)
  union all
  select 10, 'RLS policies in public', (select count(*) from pg_policies where schemaname = 'public')::text, '43',
         (select count(*) from pg_policies where schemaname = 'public') = 43
  union all
  select 10, 'functions the PUBLIC (anon) role may run', coalesce((select string_agg(p.proname, ', ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('public', 'app') and has_function_privilege('anon', p.oid, 'execute')), 'none'), 'get_public_menu',
         coalesce((select string_agg(p.proname, ', ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('public', 'app') and has_function_privilege('anon', p.oid, 'execute')), 'none') = 'get_public_menu'
  union all
  select 10, 'missing key functions', coalesce((select string_agg(name, ', ') from key_functions k where not exists (
            select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = k.name)), 'none'), 'none',
         not exists (select 1 from key_functions k where not exists (
            select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = k.name))
  -- Steps 11–12: storage buckets and policies
  union all
  select 11, 'bucket menu-images (public, 1 MiB, no SVG)', coalesce((select public::text || ', ' || file_size_limit::text from storage.buckets where id = 'menu-images'), 'MISSING'), 'true, 1048576',
         exists (select 1 from storage.buckets where id = 'menu-images' and public and file_size_limit = 1048576 and not ('image/svg+xml' = any(allowed_mime_types)))
  union all
  select 11, 'bucket staff-avatars (PRIVATE)', coalesce((select public::text from storage.buckets where id = 'staff-avatars'), 'MISSING'), 'false',
         exists (select 1 from storage.buckets where id = 'staff-avatars' and not public)
  union all
  select 12, 'missing storage policies', coalesce((select string_agg(name, ', ') from expected_storage_policies where name not in (
            select policyname from pg_policies where schemaname = 'storage' and tablename = 'objects')), 'none'), 'none',
         not exists (select 1 from expected_storage_policies where name not in (
            select policyname from pg_policies where schemaname = 'storage' and tablename = 'objects'))
  -- Realtime (used for live kitchen/waiter updates)
  union all
  select 12, 'tables missing from realtime publication', coalesce((select string_agg(name, ', ') from expected_realtime where name not in (
            select tablename from pg_publication_tables where pubname = 'supabase_realtime')), 'none'), 'none',
         not exists (select 1 from expected_realtime where name not in (select tablename from pg_publication_tables where pubname = 'supabase_realtime'))
  -- Seed rows and maintenance
  union all
  select 8, 'menu templates seeded', (select count(*) from public.menu_templates)::text, '5', (select count(*) from public.menu_templates) = 5
  union all
  select 8, 'system settings seeded', (select count(*) from public.system_settings)::text, '>= 4', (select count(*) from public.system_settings) >= 4
  union all
  -- (query_to_xml evaluates the cron query only at run time, so this file also runs where pg_cron is absent)
  select 8, 'daily maintenance job (pg_cron)',
         case when to_regclass('cron.job') is null then 'pg_cron not installed' else
           (xpath('/row/n/text()', query_to_xml('select count(*) as n from cron.job where jobname = ''restaurant-os-daily-maintenance''', false, true, '')))[1]::text end, '1',
         case when to_regclass('cron.job') is null then null else
           (xpath('/row/n/text()', query_to_xml('select count(*) as n from cron.job where jobname = ''restaurant-os-daily-maintenance''', false, true, '')))[1]::text = '1' end
  -- Chapter 5 (information): 0 before the bootstrap, 1 after
  union all
  select 5, 'platform admins (0 before bootstrap, then 1)', (select count(*) from public.platform_admins)::text, '0 or 1+', true
)
select step, item, found, expected, ok from checks order by step, item;
