-- 0009 · Row Level Security policies and table grants (SECURITY_MODEL §5.2)
-- RLS is enabled on every public table. `anon` receives no table privileges at all.

alter table public.user_profiles          enable row level security;
alter table public.platform_admins        enable row level security;
alter table public.restaurants            enable row level security;
alter table public.menu_templates         enable row level security;
alter table public.restaurant_settings    enable row level security;
alter table public.restaurant_secrets     enable row level security;
alter table public.restaurant_memberships enable row level security;
alter table public.menu_categories        enable row level security;
alter table public.menu_items             enable row level security;
alter table public.restaurant_tables      enable row level security;
alter table public.table_sessions         enable row level security;
alter table public.orders                 enable row level security;
alter table public.order_items            enable row level security;
alter table public.order_status_events    enable row level security;
alter table public.approval_grants        enable row level security;
alter table public.order_item_adjustments enable row level security;
alter table public.bills                  enable row level security;
alter table public.bill_items             enable row level security;
alter table public.payments               enable row level security;
alter table public.due_records            enable row level security;
alter table public.direct_sales           enable row level security;
alter table public.subscription_records   enable row level security;
alter table public.system_settings        enable row level security;
alter table public.restaurant_counters    enable row level security;
alter table public.idempotency_keys       enable row level security;
alter table public.notifications          enable row level security;
alter table public.push_subscriptions     enable row level security;
alter table public.audit_logs             enable row level security;

-- ───────────── Identity ─────────────
create policy user_profiles_select on public.user_profiles for select to authenticated using (
  id = (select auth.uid())
  or exists (
    select 1 from public.restaurant_memberships m
    where m.user_id = user_profiles.id and app.has_role(m.restaurant_id, '{owner}')
  )
  or (app.is_platform_admin() and exists (
    select 1 from public.restaurant_memberships m where m.user_id = user_profiles.id and m.role = 'owner'
  ))
);
create policy user_profiles_update_self on public.user_profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
grant select on public.user_profiles to authenticated;
grant update (ui_language, numeral_style, theme, lite_mode, audio_assist) on public.user_profiles to authenticated;

create policy platform_admins_select_self on public.platform_admins for select to authenticated
  using (user_id = (select auth.uid()));
grant select on public.platform_admins to authenticated;

-- ───────────── Tenancy ─────────────
create policy restaurants_select on public.restaurants for select to authenticated
  using (app.has_role(id, '{owner,waiter,chef}') or app.is_platform_admin());
create policy restaurants_admin_update on public.restaurants for update to authenticated
  using (app.is_platform_admin()) with check (app.is_platform_admin());
grant select on public.restaurants to authenticated;
grant update (name, owner_name, owner_phone, contact_phone, address, monthly_fee, account_created_on, timezone)
  on public.restaurants to authenticated;

create policy menu_templates_select on public.menu_templates for select to authenticated using (true);
grant select on public.menu_templates to authenticated;

create policy settings_select on public.restaurant_settings for select to authenticated
  using (app.has_role(restaurant_id, '{owner,waiter,chef}') or app.is_platform_admin());
create policy settings_owner_update on public.restaurant_settings for update to authenticated
  using (app.has_role(restaurant_id, '{owner}')) with check (app.has_role(restaurant_id, '{owner}'));
grant select on public.restaurant_settings to authenticated;
grant update (display_name_bn, display_name_en, tagline_bn, tagline_en, logo_path, cover_path, menu_template_key,
              default_ui_language, numeral_style, business_day_start_hour, vat_percent, service_charge_percent,
              served_correction_policy, kitchen_late_minutes, customization_presets, receipt_footer_bn,
              receipt_footer_en, show_unavailable_on_public_menu)
  on public.restaurant_settings to authenticated;

-- restaurant_secrets: RLS enabled, no policies, no grants → functions only.

create policy memberships_select on public.restaurant_memberships for select to authenticated using (
  user_id = (select auth.uid())
  or app.has_role(restaurant_id, '{owner}')
  or (app.is_platform_admin() and role = 'owner')
);
-- Owners edit staff HR info and switch waiter ↔ chef. Owner memberships are managed by the platform admin.
create policy memberships_owner_update on public.restaurant_memberships for update to authenticated
  using (app.has_role(restaurant_id, '{owner}') and role in ('waiter', 'chef'))
  with check (app.has_role(restaurant_id, '{owner}') and role in ('waiter', 'chef'));
grant select on public.restaurant_memberships to authenticated;
grant update (short_address, role) on public.restaurant_memberships to authenticated;

-- ───────────── Menu & floor ─────────────
create policy menu_categories_select on public.menu_categories for select to authenticated
  using (app.has_role(restaurant_id, '{owner,waiter,chef}'));
create policy menu_categories_owner_insert on public.menu_categories for insert to authenticated
  with check (app.has_role(restaurant_id, '{owner}'));
create policy menu_categories_owner_update on public.menu_categories for update to authenticated
  using (app.has_role(restaurant_id, '{owner}')) with check (app.has_role(restaurant_id, '{owner}'));
grant select on public.menu_categories to authenticated;
grant insert (id, restaurant_id, name_bn, name_en, sort_order, is_visible) on public.menu_categories to authenticated;
grant update (name_bn, name_en, sort_order, is_visible, archived_at, archived_by) on public.menu_categories to authenticated;

create policy menu_items_select on public.menu_items for select to authenticated
  using (app.has_role(restaurant_id, '{owner,waiter,chef}'));
create policy menu_items_owner_insert on public.menu_items for insert to authenticated
  with check (app.has_role(restaurant_id, '{owner}'));
create policy menu_items_owner_update on public.menu_items for update to authenticated
  using (app.has_role(restaurant_id, '{owner}')) with check (app.has_role(restaurant_id, '{owner}'));
grant select on public.menu_items to authenticated;
grant insert (id, restaurant_id, category_id, name_bn, name_en, description_bn, description_en, price, image_path,
              image_thumb_path, is_available, sort_order)
  on public.menu_items to authenticated;
grant update (category_id, name_bn, name_en, description_bn, description_en, price, image_path, image_thumb_path,
              is_available, sort_order, archived_at, archived_by)
  on public.menu_items to authenticated;

create policy tables_select on public.restaurant_tables for select to authenticated
  using (app.has_role(restaurant_id, '{owner,waiter,chef}'));
create policy tables_owner_insert on public.restaurant_tables for insert to authenticated
  with check (app.has_role(restaurant_id, '{owner}'));
create policy tables_owner_update on public.restaurant_tables for update to authenticated
  using (app.has_role(restaurant_id, '{owner}')) with check (app.has_role(restaurant_id, '{owner}'));
grant select on public.restaurant_tables to authenticated;
grant insert (id, restaurant_id, label, sort_order, is_active) on public.restaurant_tables to authenticated;
grant update (label, sort_order, is_active) on public.restaurant_tables to authenticated;

-- ───────────── Service (read-only for clients; writes via RPC) ─────────────
create policy sessions_select on public.table_sessions for select to authenticated
  using (app.has_role(restaurant_id, '{owner,waiter}'));
create policy orders_select on public.orders for select to authenticated
  using (app.has_role(restaurant_id, '{owner,waiter,chef}'));
create policy order_items_select on public.order_items for select to authenticated
  using (app.has_role(restaurant_id, '{owner,waiter,chef}'));
create policy order_events_select on public.order_status_events for select to authenticated
  using (app.has_role(restaurant_id, '{owner,waiter,chef}'));
create policy adjustments_select on public.order_item_adjustments for select to authenticated
  using (app.has_role(restaurant_id, '{owner,waiter}'));
grant select on public.table_sessions, public.orders, public.order_items, public.order_status_events,
                public.order_item_adjustments to authenticated;
-- approval_grants: functions only.

-- ───────────── Money (D-34: waiters see the current and previous business day only) ─────────────
create policy bills_select_owner on public.bills for select to authenticated
  using (app.has_role(restaurant_id, '{owner}'));
create policy bills_select_waiter_recent on public.bills for select to authenticated
  using (app.has_role(restaurant_id, '{waiter}')
         and business_date >= app.current_business_date(restaurant_id) - 1);

create policy bill_items_select_owner on public.bill_items for select to authenticated
  using (app.has_role(restaurant_id, '{owner}'));
create policy bill_items_select_waiter_recent on public.bill_items for select to authenticated
  using (app.has_role(restaurant_id, '{waiter}') and exists (
    select 1 from public.bills b
    where b.id = bill_items.bill_id and b.business_date >= app.current_business_date(b.restaurant_id) - 1));

create policy payments_select_owner on public.payments for select to authenticated
  using (app.has_role(restaurant_id, '{owner}'));
create policy payments_select_waiter_recent on public.payments for select to authenticated
  using (app.has_role(restaurant_id, '{waiter}')
         and business_date >= app.current_business_date(restaurant_id) - 1);

create policy due_records_select_owner on public.due_records for select to authenticated
  using (app.has_role(restaurant_id, '{owner}'));
create policy due_records_select_waiter_recent on public.due_records for select to authenticated
  using (app.has_role(restaurant_id, '{waiter}') and exists (
    select 1 from public.bills b
    where b.id = due_records.bill_id and b.business_date >= app.current_business_date(b.restaurant_id) - 1));

create policy direct_sales_select_owner on public.direct_sales for select to authenticated
  using (app.has_role(restaurant_id, '{owner}'));

grant select on public.bills, public.bill_items, public.payments, public.due_records, public.direct_sales to authenticated;

-- ───────────── Platform & system ─────────────
create policy subscription_select on public.subscription_records for select to authenticated
  using (app.is_platform_admin() or app.has_role(restaurant_id, '{owner}'));
grant select on public.subscription_records to authenticated;

create policy system_settings_select on public.system_settings for select to authenticated
  using (is_public or app.is_platform_admin());
create policy system_settings_admin_update on public.system_settings for update to authenticated
  using (app.is_platform_admin()) with check (app.is_platform_admin());
grant select on public.system_settings to authenticated;
grant update (value) on public.system_settings to authenticated;

-- restaurant_counters, idempotency_keys: functions only.

create policy notifications_select_own on public.notifications for select to authenticated
  using (recipient_id = (select auth.uid()));
create policy notifications_update_own on public.notifications for update to authenticated
  using (recipient_id = (select auth.uid())) with check (recipient_id = (select auth.uid()));
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

create policy push_select_own on public.push_subscriptions for select to authenticated
  using (user_id = (select auth.uid()));
create policy push_insert_own on public.push_subscriptions for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy push_delete_own on public.push_subscriptions for delete to authenticated
  using (user_id = (select auth.uid()));
grant select, delete on public.push_subscriptions to authenticated;
grant insert (endpoint, p256dh, auth, user_agent) on public.push_subscriptions to authenticated;

create policy audit_select_owner on public.audit_logs for select to authenticated
  using (scope = 'tenant' and restaurant_id is not null and app.has_role(restaurant_id, '{owner}'));
create policy audit_select_admin on public.audit_logs for select to authenticated
  using (scope = 'platform' and app.is_platform_admin());
grant select on public.audit_logs to authenticated;
