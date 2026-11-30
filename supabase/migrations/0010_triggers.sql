-- 0010 · Triggers: updated_at, no-delete, append-only, immutable columns, order events,
--        notifications, subtotals, guards, configuration audit, timezone validation

-- ───────────── updated_at / actor stamping ─────────────
create or replace function app.tg_set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['user_profiles', 'restaurants', 'restaurant_memberships', 'menu_categories', 'menu_items',
                           'restaurant_tables', 'bills', 'due_records', 'subscription_records', 'system_settings',
                           'restaurant_settings']
  loop
    execute format('create trigger tg_%1$s_updated_at before update on public.%1$I
                    for each row execute function app.tg_set_updated_at()', t);
  end loop;
end $$;

create or replace function app.tg_stamp_updated_by() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_by := coalesce((select auth.uid()), new.updated_by);
  return new;
end $$;
create trigger tg_settings_updated_by before update on public.restaurant_settings
  for each row execute function app.tg_stamp_updated_by();
create trigger tg_system_settings_updated_by before update on public.system_settings
  for each row execute function app.tg_stamp_updated_by();

-- Archive stamping for menu rows: archived_by is always the real caller.
create or replace function app.tg_stamp_archived_by() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.archived_at is distinct from old.archived_at then
    new.archived_by := case when new.archived_at is null then null else (select auth.uid()) end;
  else
    new.archived_by := old.archived_by;
  end if;
  return new;
end $$;
create trigger tg_menu_categories_archived_by before update on public.menu_categories
  for each row execute function app.tg_stamp_archived_by();
create trigger tg_menu_items_archived_by before update on public.menu_items
  for each row execute function app.tg_stamp_archived_by();

-- ───────────── History is immutable (D-42) ─────────────
create or replace function app.tg_prevent_delete() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform app.raise_error('HISTORY_IS_IMMUTABLE', jsonb_build_object('table', tg_table_name));
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['restaurants', 'user_profiles', 'restaurant_memberships', 'restaurant_tables',
                           'menu_categories', 'menu_items', 'table_sessions', 'orders', 'order_items',
                           'order_status_events', 'order_item_adjustments', 'bills', 'bill_items', 'payments',
                           'due_records', 'direct_sales', 'subscription_records', 'audit_logs',
                           'restaurant_settings', 'restaurant_counters', 'platform_admins']
  loop
    execute format('create trigger tg_%1$s_no_delete before delete on public.%1$I
                    for each row execute function app.tg_prevent_delete()', t);
  end loop;
end $$;

create or replace function app.tg_prevent_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform app.raise_error('HISTORY_IS_IMMUTABLE', jsonb_build_object('table', tg_table_name));
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['order_status_events', 'order_item_adjustments', 'bill_items', 'audit_logs', 'direct_sales']
  loop
    execute format('create trigger tg_%1$s_no_update before update on public.%1$I
                    for each row execute function app.tg_prevent_update()', t);
  end loop;
end $$;

-- Generic: only the columns listed in TG_ARGV may change.
create or replace function app.tg_guard_immutable_columns() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (to_jsonb(old) - tg_argv) is distinct from (to_jsonb(new) - tg_argv) then
    perform app.raise_error('IMMUTABLE_FIELD', jsonb_build_object('table', tg_table_name));
  end if;
  return new;
end $$;

create trigger tg_order_items_immutable before update on public.order_items
  for each row execute function app.tg_guard_immutable_columns('quantity', 'changed_at', 'line_total');
create trigger tg_bills_immutable before update on public.bills
  for each row execute function app.tg_guard_immutable_columns(
    'paid_amount', 'written_off_amount', 'due_amount', 'status', 'settled_at', 'settled_by',
    'voided_at', 'voided_by', 'void_reason', 'updated_at');
create trigger tg_payments_immutable before update on public.payments
  for each row execute function app.tg_guard_immutable_columns('status', 'voided_at', 'voided_by', 'void_reason');
create trigger tg_sessions_immutable before update on public.table_sessions
  for each row execute function app.tg_guard_immutable_columns('status', 'closed_at', 'closed_by');

create or replace function app.tg_restaurants_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.menu_code is distinct from old.menu_code or new.id is distinct from old.id
     or new.created_at is distinct from old.created_at then
    perform app.raise_error('IMMUTABLE_FIELD', '{"table":"restaurants","column":"menu_code"}');
  end if;
  return new;
end $$;
create trigger tg_restaurants_immutable before update on public.restaurants
  for each row execute function app.tg_restaurants_immutable();

create or replace function app.tg_validate_timezone() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = new.timezone) then
    perform app.raise_error('VALIDATION_FAILED', '{"field":"timezone"}');
  end if;
  return new;
end $$;
create trigger tg_restaurants_timezone before insert or update of timezone on public.restaurants
  for each row execute function app.tg_validate_timezone();

-- ───────────── Orders: status events and notifications ─────────────
create or replace function app.tg_order_events() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.order_status_events (restaurant_id, order_id, from_status, to_status, actor_id)
    values (new.restaurant_id, new.id, null, new.status, new.created_by);
  elsif new.status is distinct from old.status then
    insert into public.order_status_events (restaurant_id, order_id, from_status, to_status, actor_id, is_undo)
    values (new.restaurant_id, new.id, old.status, new.status,
            coalesce(new.last_status_change_by, (select auth.uid()), new.created_by),
            coalesce(current_setting('app.is_undo', true), '') = 'on');
  end if;
  return null;
end $$;
create trigger tg_orders_events_insert after insert on public.orders
  for each row execute function app.tg_order_events();
create trigger tg_orders_events_update after update of status on public.orders
  for each row execute function app.tg_order_events();

create or replace function app.tg_order_notifications() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_label text;
  v_items jsonb;
begin
  if new.status is not distinct from old.status then return null; end if;

  if new.status = 'ready' then
    select t.label into v_label from public.restaurant_tables t where t.id = new.table_id;
    select coalesce(jsonb_agg(jsonb_build_object('name_bn', oi.item_name_bn, 'name_en', oi.item_name_en,
                                                 'qty', oi.quantity) order by oi.sort_order), '[]'::jsonb)
      into v_items
      from public.order_items oi where oi.order_id = new.id and oi.quantity > 0;
    perform app.notify_role(new.restaurant_id, '{waiter}', 'order_ready', new.id, null,
      jsonb_build_object('order_no', new.order_no, 'table_label', v_label, 'items', v_items,
                         'created_by', new.created_by, 'created_by_name', app.user_name(new.created_by),
                         'ready_at', new.ready_at));
    -- Kitchen "changed" alerts are no longer actionable once the order is ready.
    update public.notifications set resolved_at = now()
     where order_id = new.id and type = 'order_changed' and resolved_at is null;
  end if;

  if old.status = 'ready' and new.status <> 'ready' then
    update public.notifications
       set resolved_at = now(),
           payload = payload || jsonb_build_object(
             'resolution', new.status,
             'picked_up_by', new.picked_up_by,
             'picked_up_by_name', case when new.status = 'picked_up' then app.user_name(new.picked_up_by) end)
     where order_id = new.id and type = 'order_ready' and resolved_at is null;
  end if;
  return null;
end $$;
create trigger tg_orders_notifications after update of status on public.orders
  for each row execute function app.tg_order_notifications();

-- ───────────── orders.subtotal = Σ current line totals (statement-level, one update per order) ─────────────
create or replace function app.tg_order_subtotal() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.orders o
     set subtotal = coalesce((select sum(oi.line_total) from public.order_items oi where oi.order_id = o.id), 0)
   where o.id in (select distinct n.order_id from new_rows n);
  return null;
end $$;
create trigger tg_order_items_subtotal_insert after insert on public.order_items
  referencing new table as new_rows for each statement execute function app.tg_order_subtotal();
create trigger tg_order_items_subtotal_update after update on public.order_items
  referencing new table as new_rows for each statement execute function app.tg_order_subtotal();

-- ───────────── Guards ─────────────
create or replace function app.tg_table_deactivate_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.is_active and not new.is_active and exists (
    select 1 from public.table_sessions s where s.table_id = new.id and s.status = 'open'
  ) then
    perform app.raise_error('TABLE_OCCUPIED');
  end if;
  return new;
end $$;
create trigger tg_tables_deactivate_guard before update of is_active on public.restaurant_tables
  for each row execute function app.tg_table_deactivate_guard();

create or replace function app.tg_last_owner_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.role = 'owner' and old.status = 'active'
     and (new.status <> 'active' or new.role <> 'owner')
     and not exists (
       select 1 from public.restaurant_memberships m
       where m.restaurant_id = old.restaurant_id and m.id <> old.id and m.role = 'owner' and m.status = 'active'
     ) then
    perform app.raise_error('LAST_OWNER');
  end if;
  return new;
end $$;
create trigger tg_memberships_last_owner before update of status, role on public.restaurant_memberships
  for each row execute function app.tg_last_owner_guard();

-- ───────────── Configuration audit (DATABASE_DESIGN §6.2): changed columns only ─────────────
-- TG_ARGV[0] = scope ('platform' | 'tenant'), TG_ARGV[1] = id column holding the restaurant id,
-- TG_ARGV[2..] = watched columns (none = all columns except updated_at/updated_by).
create or replace function app.tg_audit_config() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_scope text := tg_argv[0];
  v_rid_col text := tg_argv[1];
  v_watch text[] := tg_argv[2:];
  v_old jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) end;
  v_new jsonb := to_jsonb(new);
  v_diff_old jsonb := '{}'::jsonb;
  v_diff_new jsonb := '{}'::jsonb;
  k text;
  v_rid uuid;
  v_eid uuid;
begin
  for k in select jsonb_object_keys(v_new) loop
    continue when k in ('updated_at', 'updated_by');
    continue when coalesce(array_length(v_watch, 1), 0) > 0 and not (k = any (v_watch));
    if tg_op = 'INSERT' or (v_old -> k) is distinct from (v_new -> k) then
      if tg_op = 'UPDATE' then v_diff_old := v_diff_old || jsonb_build_object(k, v_old -> k); end if;
      v_diff_new := v_diff_new || jsonb_build_object(k, v_new -> k);
    end if;
  end loop;
  if v_diff_new = '{}'::jsonb then return null; end if;
  v_rid := case when v_rid_col = '-' then null else app.try_uuid(v_new ->> v_rid_col) end;
  v_eid := app.try_uuid(v_new ->> 'id');
  if v_eid is null then v_eid := v_rid; end if;
  insert into public.audit_logs (restaurant_id, scope, actor_id, action, entity_table, entity_id, old_data, new_data)
  values (v_rid, v_scope, (select auth.uid()),
          tg_table_name || '.' || case when tg_op = 'INSERT' then 'create' else 'update' end,
          tg_table_name, v_eid, case when tg_op = 'UPDATE' then v_diff_old end, v_diff_new);
  return null;
end $$;

create trigger tg_audit_restaurants after update on public.restaurants
  for each row execute function app.tg_audit_config('platform', 'id',
    'name', 'owner_name', 'owner_phone', 'contact_phone', 'address', 'monthly_fee', 'account_created_on', 'timezone');
create trigger tg_audit_settings after update on public.restaurant_settings
  for each row execute function app.tg_audit_config('tenant', 'restaurant_id');
create trigger tg_audit_tables after insert or update on public.restaurant_tables
  for each row execute function app.tg_audit_config('tenant', 'restaurant_id', 'label', 'is_active');
create trigger tg_audit_categories after insert or update on public.menu_categories
  for each row execute function app.tg_audit_config('tenant', 'restaurant_id', 'name_bn', 'name_en', 'is_visible', 'archived_at');
create trigger tg_audit_menu_items after insert or update on public.menu_items
  for each row execute function app.tg_audit_config('tenant', 'restaurant_id',
    'name_bn', 'name_en', 'price', 'is_available', 'archived_at');
create trigger tg_audit_system_settings after update on public.system_settings
  for each row execute function app.tg_audit_config('platform', '-', 'value');
