-- 0012 · Ordering and kitchen RPCs (DATABASE_DESIGN §9.2, §9.3, §9.10, §9.11)

-- ───────────── place_order ─────────────
create or replace function public.place_order(
  p_restaurant_id uuid, p_table_id uuid, p_items jsonb, p_note text, p_idempotency_key uuid
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor uuid := (select auth.uid());
  v_replay jsonb;
  v_table public.restaurant_tables;
  v_session public.table_sessions;
  v_new_session boolean := false;
  v_bd date;
  v_presets jsonb;
  v_line jsonb;
  v_line_no integer := 0;
  v_mid uuid;
  v_qty numeric;
  v_keys jsonb;
  v_custom jsonb;
  v_line_note text;
  v_item public.menu_items;
  v_missing jsonb := '[]'::jsonb;
  v_unavailable jsonb := '[]'::jsonb;
  v_order_id uuid;
  v_order_no integer;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_result jsonb;
begin
  perform app.require_role(p_restaurant_id, '{waiter}');
  v_replay := app.idempotency_begin(p_idempotency_key, 'place_order', p_restaurant_id);
  if v_replay is not null then return v_replay; end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 50 then
    perform app.raise_error('VALIDATION_FAILED', '{"field":"items"}');
  end if;
  if char_length(coalesce(v_note, '')) > 300 then
    perform app.raise_error('VALIDATION_FAILED', '{"field":"note"}');
  end if;

  -- Lock order: restaurant_tables → table_sessions → … → restaurant_counters (§9.0)
  select * into v_table from public.restaurant_tables
   where id = p_table_id and restaurant_id = p_restaurant_id for update;
  if not found or not v_table.is_active then perform app.raise_error('TABLE_INACTIVE'); end if;

  v_bd := app.current_business_date(p_restaurant_id);
  select s.customization_presets into v_presets from public.restaurant_settings s where s.restaurant_id = p_restaurant_id;

  -- Validate every line before writing anything.
  for v_line in select e from jsonb_array_elements(p_items) e loop
    v_mid := app.try_uuid(v_line ->> 'menu_item_id');
    if v_mid is null then perform app.raise_error('VALIDATION_FAILED', '{"field":"menu_item_id"}'); end if;
    if jsonb_typeof(v_line -> 'quantity') is distinct from 'number' then perform app.raise_error('INVALID_QUANTITY'); end if;
    v_qty := (v_line ->> 'quantity')::numeric;
    if v_qty <> trunc(v_qty) or v_qty < 1 or v_qty > 99 then perform app.raise_error('INVALID_QUANTITY'); end if;
    if char_length(coalesce(v_line ->> 'note', '')) > 140 then
      perform app.raise_error('VALIDATION_FAILED', '{"field":"line_note"}');
    end if;
    v_keys := coalesce(v_line -> 'customization_keys', '[]'::jsonb);
    if jsonb_typeof(v_keys) <> 'array' or jsonb_array_length(v_keys) > 12 then
      perform app.raise_error('VALIDATION_FAILED', '{"field":"customization_keys"}');
    end if;
    if exists (
      select 1 from jsonb_array_elements_text(v_keys) k
      where not exists (select 1 from jsonb_array_elements(v_presets) p where p ->> 'key' = k)
    ) then
      perform app.raise_error('VALIDATION_FAILED', '{"field":"customization_keys"}');
    end if;

    select i.* into v_item
      from public.menu_items i
      join public.menu_categories c on c.id = i.category_id
     where i.id = v_mid and i.restaurant_id = p_restaurant_id
       and i.archived_at is null and c.archived_at is null and c.is_visible;
    if not found then
      v_missing := v_missing || to_jsonb(v_mid);
    elsif not v_item.is_available then
      v_unavailable := v_unavailable || to_jsonb(v_mid);
    end if;
  end loop;
  if jsonb_array_length(v_missing) > 0 then
    perform app.raise_error('ITEM_NOT_FOUND', jsonb_build_object('ids', v_missing));
  end if;
  if jsonb_array_length(v_unavailable) > 0 then
    perform app.raise_error('ITEM_UNAVAILABLE', jsonb_build_object('ids', v_unavailable));
  end if;

  -- Find or open the session (D-03). The unique partial index is the race backstop.
  select * into v_session from public.table_sessions
   where table_id = p_table_id and status = 'open' for update;
  if not found then
    insert into public.table_sessions (restaurant_id, table_id, status, opened_by, business_date)
    values (p_restaurant_id, p_table_id, 'open', v_actor, v_bd)
    returning * into v_session;
    v_new_session := true;
  end if;

  v_order_no := app.next_counter(p_restaurant_id, 'order_no', v_bd)::integer;
  insert into public.orders (restaurant_id, session_id, table_id, order_no, business_date, status, note,
                             created_by, last_status_change_at, last_status_change_by)
  values (p_restaurant_id, v_session.id, p_table_id, v_order_no, v_bd, 'new', v_note, v_actor, now(), v_actor)
  returning id into v_order_id;

  for v_line in select e from jsonb_array_elements(p_items) e loop
    v_line_no := v_line_no + 1;
    v_mid := (v_line ->> 'menu_item_id')::uuid;
    select * into v_item from public.menu_items where id = v_mid;
    v_keys := coalesce(v_line -> 'customization_keys', '[]'::jsonb);
    select coalesce(jsonb_agg(p order by k.ord), '[]'::jsonb) into v_custom
      from jsonb_array_elements_text(v_keys) with ordinality as k(key, ord)
      cross join lateral (
        select p from jsonb_array_elements(v_presets) p where p ->> 'key' = k.key limit 1
      ) x;
    v_line_note := nullif(btrim(coalesce(v_line ->> 'note', '')), '');
    insert into public.order_items (restaurant_id, order_id, menu_item_id, item_name_bn, item_name_en, unit_price,
                                    ordered_quantity, quantity, customizations, note, sort_order)
    values (p_restaurant_id, v_order_id, v_mid, v_item.name_bn, v_item.name_en, v_item.price,  -- server-side price snapshot
            (v_line ->> 'quantity')::numeric::integer, (v_line ->> 'quantity')::numeric::integer,
            v_custom, v_line_note, v_line_no);
  end loop;

  v_result := jsonb_build_object(
    'order_id', v_order_id, 'order_no', v_order_no, 'session_id', v_session.id, 'table_id', p_table_id,
    'table_label', v_table.label, 'status', 'new', 'new_session', v_new_session,
    'subtotal', (select subtotal from public.orders where id = v_order_id));
  return app.idempotency_finish(p_idempotency_key, v_result);
end $$;

-- ───────────── adjust_order_items (before billing) ─────────────
create or replace function public.adjust_order_items(
  p_order_id uuid, p_adjustments jsonb, p_approval_grant_id uuid, p_idempotency_key uuid
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_rid uuid;
  v_replay jsonb;
  v_res jsonb;
  v_status public.order_status;
begin
  select restaurant_id into v_rid from public.orders where id = p_order_id;
  if not found then perform app.raise_error('ORDER_NOT_FOUND'); end if;
  perform app.require_role(v_rid, '{waiter}');
  v_replay := app.idempotency_begin(p_idempotency_key, 'adjust_order_items', v_rid);
  if v_replay is not null then return v_replay; end if;
  if p_adjustments is null or jsonb_typeof(p_adjustments) <> 'array' or jsonb_array_length(p_adjustments) = 0 then
    perform app.raise_error('VALIDATION_FAILED', '{"field":"adjustments"}');
  end if;

  perform 1 from public.orders where id = p_order_id for update;
  perform 1 from public.order_items where order_id = p_order_id order by id for update;

  v_res := app.apply_adjustments(v_rid, array[p_order_id], p_adjustments, p_approval_grant_id, 'order_edit', null);
  select status into v_status from public.orders where id = p_order_id;
  return app.idempotency_finish(p_idempotency_key, jsonb_build_object(
    'order_id', p_order_id, 'order_status', v_status, 'cancelled', v_status = 'cancelled',
    'adjustment_ids', v_res -> 'adjustment_ids'));
end $$;

-- ───────────── verify_approval_pin: returns a result (never raises for PIN errors) so counters commit ─────────────
create or replace function public.verify_approval_pin(p_restaurant_id uuid, p_pin text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_sec public.restaurant_secrets;
  v_grant public.approval_grants;
  v_attempts smallint;
begin
  perform app.require_role(p_restaurant_id, '{waiter}');
  select * into v_sec from public.restaurant_secrets where restaurant_id = p_restaurant_id for update;
  if not found or v_sec.approval_pin_hash is null then
    return jsonb_build_object('ok', false, 'reason', 'PIN_NOT_SET');
  end if;
  if v_sec.pin_locked_until is not null and v_sec.pin_locked_until > now() then
    return jsonb_build_object('ok', false, 'reason', 'LOCKED', 'locked_until', v_sec.pin_locked_until);
  end if;
  if p_pin is not null and p_pin ~ '^[0-9]{4,6}$'
     and extensions.crypt(p_pin, v_sec.approval_pin_hash) = v_sec.approval_pin_hash then
    update public.restaurant_secrets set pin_failed_attempts = 0, pin_locked_until = null
     where restaurant_id = p_restaurant_id;
    insert into public.approval_grants (restaurant_id, purpose, granted_to)
    values (p_restaurant_id, 'served_correction', (select auth.uid()))
    returning * into v_grant;
    return jsonb_build_object('ok', true, 'grant_id', v_grant.id, 'expires_at', v_grant.expires_at);
  end if;
  v_attempts := v_sec.pin_failed_attempts + 1;
  if v_attempts >= 5 then
    update public.restaurant_secrets set pin_failed_attempts = 0, pin_locked_until = now() + interval '10 minutes'
     where restaurant_id = p_restaurant_id;
    return jsonb_build_object('ok', false, 'reason', 'LOCKED', 'attempts_left', 0,
                              'locked_until', now() + interval '10 minutes');
  end if;
  update public.restaurant_secrets set pin_failed_attempts = v_attempts where restaurant_id = p_restaurant_id;
  return jsonb_build_object('ok', false, 'reason', 'WRONG_PIN', 'attempts_left', 5 - v_attempts);
end $$;

-- ───────────── Kitchen transitions (naturally idempotent: same caller retry = success) ─────────────
create or replace function public.start_order_preparation(p_order_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_o public.orders;
  v_actor uuid := (select auth.uid());
begin
  select * into v_o from public.orders where id = p_order_id;
  if not found then perform app.raise_error('ORDER_NOT_FOUND'); end if;
  perform app.require_role(v_o.restaurant_id, '{chef}');
  update public.orders
     set status = 'preparing', preparing_at = now(), preparing_by = v_actor,
         last_status_change_at = now(), last_status_change_by = v_actor
   where id = p_order_id and status = 'new';
  if not found then
    select * into v_o from public.orders where id = p_order_id;
    if v_o.status = 'preparing' and v_o.preparing_by = v_actor then
      return jsonb_build_object('order_id', p_order_id, 'status', 'preparing');
    end if;
    perform app.raise_error('ORDER_STATUS_CONFLICT', jsonb_build_object('current_status', v_o.status));
  end if;
  return jsonb_build_object('order_id', p_order_id, 'status', 'preparing');
end $$;

create or replace function public.mark_order_ready(p_order_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_o public.orders;
  v_actor uuid := (select auth.uid());
begin
  select * into v_o from public.orders where id = p_order_id;
  if not found then perform app.raise_error('ORDER_NOT_FOUND'); end if;
  perform app.require_role(v_o.restaurant_id, '{chef}');
  update public.orders
     set status = 'ready', ready_at = now(), ready_by = v_actor,
         last_status_change_at = now(), last_status_change_by = v_actor
   where id = p_order_id and status = 'preparing';
  if not found then
    select * into v_o from public.orders where id = p_order_id;
    if v_o.status = 'ready' and v_o.ready_by = v_actor then
      return jsonb_build_object('order_id', p_order_id, 'status', 'ready');
    end if;
    perform app.raise_error('ORDER_STATUS_CONFLICT', jsonb_build_object('current_status', v_o.status));
  end if;
  return jsonb_build_object('order_id', p_order_id, 'status', 'ready');
end $$;

create or replace function public.mark_order_picked_up(p_order_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_o public.orders;
  v_actor uuid := (select auth.uid());
begin
  select * into v_o from public.orders where id = p_order_id;
  if not found then perform app.raise_error('ORDER_NOT_FOUND'); end if;
  perform app.require_role(v_o.restaurant_id, '{waiter}');
  update public.orders
     set status = 'picked_up', picked_up_at = now(), picked_up_by = v_actor,
         last_status_change_at = now(), last_status_change_by = v_actor
   where id = p_order_id and status = 'ready'
   returning * into v_o;
  if not found then
    select * into v_o from public.orders where id = p_order_id;
    if v_o.status = 'picked_up' then
      if v_o.picked_up_by = v_actor then
        return jsonb_build_object('order_id', p_order_id, 'picked_up_by', v_o.picked_up_by,
                                  'picked_up_by_name', app.user_name(v_o.picked_up_by), 'picked_up_at', v_o.picked_up_at);
      end if;
      perform app.raise_error('ORDER_ALREADY_PICKED_UP', jsonb_build_object(
        'picked_up_by', v_o.picked_up_by, 'name', app.user_name(v_o.picked_up_by)));
    end if;
    perform app.raise_error('ORDER_STATUS_CONFLICT', jsonb_build_object('current_status', v_o.status));
  end if;
  return jsonb_build_object('order_id', p_order_id, 'picked_up_by', v_o.picked_up_by,
                            'picked_up_by_name', app.user_name(v_o.picked_up_by), 'picked_up_at', v_o.picked_up_at);
end $$;

-- D-26: the same chef may revert their own last transition within 15 s, unless picked up.
create or replace function public.revert_order_status(p_order_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_o public.orders;
  v_actor uuid := (select auth.uid());
begin
  select * into v_o from public.orders where id = p_order_id;
  if not found then perform app.raise_error('ORDER_NOT_FOUND'); end if;
  perform app.require_role(v_o.restaurant_id, '{chef}');
  select * into v_o from public.orders where id = p_order_id for update;
  if v_o.last_status_change_by is distinct from v_actor
     or v_o.last_status_change_at < now() - interval '15 seconds'
     or v_o.status not in ('preparing', 'ready') then
    perform app.raise_error('UNDO_WINDOW_EXPIRED');
  end if;
  perform set_config('app.is_undo', 'on', true);
  if v_o.status = 'ready' then
    update public.orders set status = 'preparing', ready_at = null, ready_by = null,
           last_status_change_at = now(), last_status_change_by = v_actor
     where id = p_order_id;
  else
    update public.orders set status = 'new', preparing_at = null, preparing_by = null,
           last_status_change_at = now(), last_status_change_by = v_actor
     where id = p_order_id;
  end if;
  perform set_config('app.is_undo', 'off', true);
  return jsonb_build_object('order_id', p_order_id,
                            'status', case when v_o.status = 'ready' then 'preparing' else 'new' end);
end $$;
