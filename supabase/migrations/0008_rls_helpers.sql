-- 0008 · RLS helpers and internal procedures (schema `app`, never exposed by the Data API)
-- Every function: SECURITY DEFINER where it reads protected tables, `search_path = ''`, fully-qualified names.

-- ───────────── Session liveness (SECURITY_MODEL §3.3 hardening) ─────────────
-- A revoked session (password reset / deactivation deletes auth.sessions rows) loses data access immediately,
-- even while its access token has not expired yet.
create or replace function app.session_alive() returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when ((select auth.jwt()) ->> 'session_id') is null then true
    else exists (select 1 from auth.sessions s where s.id = app.try_uuid((select auth.jwt()) ->> 'session_id'))
  end;
$$;

create or replace function app.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.platform_admins pa
    join public.user_profiles up on up.id = pa.user_id
    where pa.user_id = (select auth.uid()) and up.is_active
  ) and app.session_alive();
$$;

create or replace function app.member_role(p_restaurant_id uuid) returns public.membership_role
language sql stable security definer set search_path = '' as $$
  select m.role
  from public.restaurant_memberships m
  join public.restaurants r    on r.id  = m.restaurant_id
  join public.user_profiles up on up.id = m.user_id
  where m.restaurant_id = p_restaurant_id
    and m.user_id = (select auth.uid())
    and m.status = 'active'
    and r.status = 'active'
    and up.is_active
    and app.session_alive();
$$;

create or replace function app.has_role(p_restaurant_id uuid, p_roles public.membership_role[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.member_role(p_restaurant_id) = any (p_roles), false);
$$;

-- RPC guard: raises AUTH_REQUIRED / RESTAURANT_INACTIVE / FORBIDDEN.
create or replace function app.require_role(p_restaurant_id uuid, p_roles public.membership_role[])
returns public.membership_role
language plpgsql stable security definer set search_path = '' as $$
declare
  v_role public.membership_role;
  v_status public.restaurant_status;
begin
  if (select auth.uid()) is null then perform app.raise_error('AUTH_REQUIRED'); end if;
  v_role := app.member_role(p_restaurant_id);
  if v_role is null then
    select r.status into v_status from public.restaurants r where r.id = p_restaurant_id;
    if v_status is not null and v_status <> 'active' and exists (
      select 1 from public.restaurant_memberships m
      where m.restaurant_id = p_restaurant_id and m.user_id = (select auth.uid()) and m.status = 'active'
    ) then
      perform app.raise_error('RESTAURANT_INACTIVE');
    end if;
    perform app.raise_error('FORBIDDEN');
  end if;
  if not (v_role = any (p_roles)) then perform app.raise_error('FORBIDDEN'); end if;
  return v_role;
end $$;

create or replace function app.require_platform_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then perform app.raise_error('AUTH_REQUIRED'); end if;
  if not app.is_platform_admin() then perform app.raise_error('FORBIDDEN'); end if;
end $$;

-- Caller-explicit variants used by service-role functions (Edge Functions pass the verified caller id).
create or replace function app.user_is_platform_admin(p_user_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.platform_admins pa join public.user_profiles up on up.id = pa.user_id
    where pa.user_id = p_user_id and up.is_active
  );
$$;

create or replace function app.user_is_active_owner(p_user_id uuid, p_restaurant_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.restaurant_memberships m
    join public.restaurants r on r.id = m.restaurant_id
    join public.user_profiles up on up.id = m.user_id
    where m.user_id = p_user_id and m.restaurant_id = p_restaurant_id
      and m.role = 'owner' and m.status = 'active' and r.status = 'active' and up.is_active
  );
$$;

-- D-33: an owner may manage an account only if EVERY membership of that user is in a restaurant the owner owns.
create or replace function app.owns_all_memberships_of(p_caller uuid, p_target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.restaurant_memberships t where t.user_id = p_target)
     and not exists (
       select 1 from public.restaurant_memberships t
       where t.user_id = p_target
         and not exists (
           select 1 from public.restaurant_memberships c
           where c.user_id = p_caller and c.restaurant_id = t.restaurant_id
             and c.role = 'owner' and c.status = 'active'
         )
     );
$$;

create or replace function app.shares_restaurant_with(p_user_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.restaurant_memberships a
    join public.restaurant_memberships b on b.restaurant_id = a.restaurant_id
    where a.user_id = (select auth.uid()) and a.status = 'active'
      and b.user_id = p_user_id
  );
$$;

-- ───────────── Time (D-13) ─────────────
create or replace function app.business_date(p_restaurant_id uuid, p_ts timestamptz) returns date
language sql stable security definer set search_path = '' as $$
  select ((p_ts at time zone r.timezone) - make_interval(hours => s.business_day_start_hour))::date
  from public.restaurants r
  join public.restaurant_settings s on s.restaurant_id = r.id
  where r.id = p_restaurant_id;
$$;

create or replace function app.current_business_date(p_restaurant_id uuid) returns date
language sql stable security definer set search_path = '' as $$
  select app.business_date(p_restaurant_id, now());
$$;

-- ───────────── Gapless counters (D-28) ─────────────
create or replace function app.next_counter(p_restaurant_id uuid, p_key text, p_scope_date date) returns bigint
language sql volatile security definer set search_path = '' as $$
  insert into public.restaurant_counters as c (restaurant_id, counter_key, scope_date, value)
  values (p_restaurant_id, p_key, p_scope_date, 1)
  on conflict (restaurant_id, counter_key, scope_date) do update set value = c.value + 1
  returning value;
$$;

-- ───────────── Idempotency (D-27, DATABASE_DESIGN §9.1) ─────────────
create or replace function app.idempotency_begin(p_key uuid, p_operation text, p_restaurant_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_row public.idempotency_keys;
begin
  if p_key is null then perform app.raise_error('VALIDATION_FAILED', '{"field":"idempotency_key"}'); end if;
  insert into public.idempotency_keys (key, user_id, operation, restaurant_id)
  values (p_key, (select auth.uid()), p_operation, p_restaurant_id)
  on conflict (key) do nothing;
  if found then
    return null;                                   -- first call: proceed
  end if;
  -- Duplicate. A concurrent first call blocks us on the unique index until it commits.
  select * into v_row from public.idempotency_keys where key = p_key;
  if v_row.user_id is distinct from (select auth.uid()) or v_row.operation <> p_operation or v_row.response is null then
    perform app.raise_error('IDEMPOTENCY_KEY_REUSED');
  end if;
  return v_row.response || jsonb_build_object('replayed', true);
end $$;

create or replace function app.idempotency_finish(p_key uuid, p_response jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  update public.idempotency_keys set response = p_response where key = p_key;
  return p_response;
end $$;

-- ───────────── Audit, names, notifications ─────────────
create or replace function app.audit(
  p_action text, p_restaurant_id uuid, p_scope text, p_entity_table text, p_entity_id uuid,
  p_old jsonb, p_new jsonb, p_metadata jsonb, p_actor uuid default null
) returns void
language sql volatile security definer set search_path = '' as $$
  insert into public.audit_logs (restaurant_id, scope, actor_id, action, entity_table, entity_id, old_data, new_data, metadata)
  values (p_restaurant_id, p_scope, coalesce(p_actor, (select auth.uid())), p_action, p_entity_table, p_entity_id,
          p_old, p_new, p_metadata);
$$;

create or replace function app.user_name(p_user_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select up.full_name from public.user_profiles up where up.id = p_user_id;
$$;

create or replace function app.notify_role(
  p_restaurant_id uuid, p_roles public.membership_role[], p_type public.notification_type,
  p_order_id uuid, p_bill_id uuid, p_payload jsonb
) returns void
language sql volatile security definer set search_path = '' as $$
  insert into public.notifications (restaurant_id, recipient_id, type, order_id, bill_id, payload)
  select p_restaurant_id, m.user_id, p_type, p_order_id, p_bill_id, p_payload
  from public.restaurant_memberships m
  join public.user_profiles up on up.id = m.user_id
  where m.restaurant_id = p_restaurant_id and m.status = 'active' and m.role = any (p_roles) and up.is_active;
$$;

create or replace function app.revoke_user_sessions(p_user_id uuid) returns void
language sql volatile security definer set search_path = '' as $$
  delete from auth.sessions where user_id = p_user_id;   -- refresh tokens cascade
$$;

-- ───────────── Money helpers ─────────────
create or replace function app.compute_bill_totals(
  p_restaurant_id uuid, p_subtotal numeric,
  out vat_percent numeric, out vat_amount numeric,
  out service_charge_percent numeric, out service_charge_amount numeric,
  out rounding_adjustment numeric, out total_amount numeric
)
language plpgsql stable security definer set search_path = '' as $$
declare v_raw numeric;
begin
  select s.vat_percent, s.service_charge_percent into vat_percent, service_charge_percent
  from public.restaurant_settings s where s.restaurant_id = p_restaurant_id;
  vat_amount := round(p_subtotal * vat_percent / 100, 2);
  service_charge_amount := round(p_subtotal * service_charge_percent / 100, 2);
  v_raw := p_subtotal + vat_amount + service_charge_amount;
  total_amount := round(v_raw, 0);                       -- nearest taka (D-15)
  rounding_adjustment := total_amount - v_raw;
end $$;

-- USER_WORKFLOWS §0.3 status table.
create or replace function app.recompute_bill_status(p_bill_id uuid) returns public.bill_status
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_b public.bills;
  v_status public.bill_status;
begin
  select * into v_b from public.bills where id = p_bill_id;
  v_status := case
    when v_b.voided_at is not null then 'void'
    when v_b.settled_at is null then 'open'
    when v_b.due_amount = 0 and v_b.written_off_amount = 0 then 'paid'
    when v_b.due_amount = 0 then 'written_off'
    when v_b.paid_amount > 0 then 'partially_paid'
    else 'due'
  end::public.bill_status;
  if v_status is distinct from v_b.status then
    update public.bills set status = v_status where id = p_bill_id;
  end if;
  return v_status;
end $$;

create or replace function app.consume_approval_grant(p_grant_id uuid, p_restaurant_id uuid, p_used_for text) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  update public.approval_grants
     set used_at = now(), used_for = left(p_used_for, 120)
   where id = p_grant_id and restaurant_id = p_restaurant_id and granted_to = (select auth.uid())
     and used_at is null and expires_at > now();
  if not found then perform app.raise_error('APPROVAL_INVALID'); end if;
end $$;

-- ───────────── Adjustments (DATABASE_DESIGN §9.3) ─────────────
-- Caller must already hold FOR UPDATE locks on the orders and their items, and must have authorized the waiter.
create or replace function app.apply_adjustments(
  p_restaurant_id uuid, p_order_ids uuid[], p_adjustments jsonb, p_grant_id uuid, p_context text, p_bill_id uuid
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor uuid := (select auth.uid());
  v_policy public.served_correction_policy;
  v_adj jsonb;
  v_item_id uuid;
  v_new integer;
  v_reason public.adjustment_reason;
  v_note text;
  v_row record;
  v_stage public.adjustment_stage;
  v_approval public.approval_method;
  v_grant_used boolean := false;
  v_ids uuid[] := '{}';
  v_adj_id uuid;
  v_kitchen_orders uuid[] := '{}';
  v_served_orders uuid[] := '{}';
  v_changes jsonb := '{}'::jsonb;
  v_order record;
  v_cancelled uuid[] := '{}';
  v_total integer;
  v_distinct integer;
  v_live integer;
begin
  if p_adjustments is null or jsonb_typeof(p_adjustments) = 'null' then
    return jsonb_build_object('adjustment_ids', '[]'::jsonb, 'cancelled_order_ids', '[]'::jsonb);
  end if;
  if jsonb_typeof(p_adjustments) <> 'array' or jsonb_array_length(p_adjustments) > 100 then
    perform app.raise_error('VALIDATION_FAILED', '{"field":"adjustments"}');
  end if;
  if jsonb_array_length(p_adjustments) = 0 then
    return jsonb_build_object('adjustment_ids', '[]'::jsonb, 'cancelled_order_ids', '[]'::jsonb);
  end if;
  select count(*), count(distinct e ->> 'order_item_id') into v_total, v_distinct
  from jsonb_array_elements(p_adjustments) e;
  if v_total <> v_distinct then
    perform app.raise_error('VALIDATION_FAILED', '{"field":"adjustments","reason":"duplicate_item"}');
  end if;

  select s.served_correction_policy into v_policy
  from public.restaurant_settings s where s.restaurant_id = p_restaurant_id;

  for v_adj in select e from jsonb_array_elements(p_adjustments) e order by e ->> 'order_item_id' loop
    v_item_id := app.try_uuid(v_adj ->> 'order_item_id');
    if v_item_id is null then
      perform app.raise_error('VALIDATION_FAILED', '{"field":"order_item_id"}');
    end if;
    if jsonb_typeof(v_adj -> 'new_quantity') is distinct from 'number'
       or (v_adj ->> 'new_quantity')::numeric <> trunc((v_adj ->> 'new_quantity')::numeric) then
      perform app.raise_error('ADJUSTMENT_INVALID');
    end if;
    v_new := (v_adj ->> 'new_quantity')::numeric::integer;
    if (v_adj ->> 'reason') is null
       or not ((v_adj ->> 'reason') = any (enum_range(null::public.adjustment_reason)::text[])) then
      perform app.raise_error('ADJUSTMENT_REASON_REQUIRED');
    end if;
    v_reason := (v_adj ->> 'reason')::public.adjustment_reason;
    v_note := nullif(btrim(v_adj ->> 'note'), '');
    if v_reason = 'other' and char_length(coalesce(v_note, '')) < 3 then
      perform app.raise_error('ADJUSTMENT_REASON_REQUIRED');
    end if;
    if char_length(coalesce(v_note, '')) > 200 then
      perform app.raise_error('VALIDATION_FAILED', '{"field":"note"}');
    end if;

    select oi.id, oi.order_id, oi.quantity, oi.item_name_bn, oi.item_name_en, o.status, o.bill_id
      into v_row
      from public.order_items oi
      join public.orders o on o.id = oi.order_id
     where oi.id = v_item_id and oi.restaurant_id = p_restaurant_id and oi.order_id = any (p_order_ids);
    if not found then
      perform app.raise_error('ORDER_NOT_FOUND', jsonb_build_object('order_item_id', v_item_id));
    end if;
    if v_row.bill_id is not null then perform app.raise_error('ORDER_ALREADY_BILLED'); end if;
    if v_row.status = 'cancelled' then perform app.raise_error('ORDER_CANCELLED'); end if;
    if v_new < 0 or v_new >= v_row.quantity then perform app.raise_error('ADJUSTMENT_INVALID'); end if;

    v_stage := case v_row.status
                 when 'new' then 'before_kitchen'
                 when 'preparing' then 'in_kitchen'
                 else 'served' end::public.adjustment_stage;
    v_approval := 'none';
    if v_stage = 'served' and v_policy = 'owner_pin' then
      if p_grant_id is null then perform app.raise_error('APPROVAL_REQUIRED'); end if;
      if not v_grant_used then
        perform app.consume_approval_grant(p_grant_id, p_restaurant_id,
                                           p_context || coalesce(':' || p_bill_id::text, ''));
        v_grant_used := true;
      end if;
      v_approval := 'owner_pin';
    end if;

    insert into public.order_item_adjustments (
      restaurant_id, order_id, order_item_id, previous_quantity, new_quantity, reason, reason_note,
      stage, order_status_at_time, context, bill_id, approval_method, approval_grant_id, adjusted_by)
    values (
      p_restaurant_id, v_row.order_id, v_item_id, v_row.quantity, v_new, v_reason, v_note,
      v_stage, v_row.status, p_context, p_bill_id, v_approval,
      case when v_approval = 'owner_pin' then p_grant_id end, v_actor)
    returning id into v_adj_id;
    v_ids := v_ids || v_adj_id;

    update public.order_items set quantity = v_new, changed_at = now() where id = v_item_id;

    v_changes := jsonb_set(
      v_changes, array[v_row.order_id::text],
      coalesce(v_changes -> (v_row.order_id::text), '[]'::jsonb)
        || jsonb_build_array(jsonb_build_object(
             'name_bn', v_row.item_name_bn, 'name_en', v_row.item_name_en,
             'from', v_row.quantity, 'to', v_new, 'stage', v_stage)));
    if v_stage = 'served' then
      if not (v_row.order_id = any (v_served_orders)) then v_served_orders := v_served_orders || v_row.order_id; end if;
    else
      if not (v_row.order_id = any (v_kitchen_orders)) then v_kitchen_orders := v_kitchen_orders || v_row.order_id; end if;
    end if;
  end loop;

  for v_order in
    select o.id, o.order_no, o.status, t.label as table_label
    from public.orders o
    join public.restaurant_tables t on t.id = o.table_id
    where o.id in (select k::uuid from jsonb_object_keys(v_changes) k)
    order by o.id
  loop
    select count(*) into v_live from public.order_items where order_id = v_order.id and quantity > 0;
    if v_live = 0 then
      update public.orders
         set status = 'cancelled', cancelled_at = now(), last_status_change_at = now(), last_status_change_by = v_actor
       where id = v_order.id;
      v_cancelled := v_cancelled || v_order.id;
      if v_order.status in ('new', 'preparing') then
        perform app.notify_role(p_restaurant_id, '{chef}', 'order_cancelled', v_order.id, null,
          jsonb_build_object('order_no', v_order.order_no, 'table_label', v_order.table_label));
      end if;
    elsif v_order.id = any (v_kitchen_orders) then
      update public.orders set kitchen_changed_at = now() where id = v_order.id;
      perform app.notify_role(p_restaurant_id, '{chef}', 'order_changed', v_order.id, null,
        jsonb_build_object('order_no', v_order.order_no, 'table_label', v_order.table_label,
                           'changes', v_changes -> (v_order.id::text)));
    end if;
    if v_order.id = any (v_served_orders) then
      perform app.notify_role(p_restaurant_id, '{owner}', 'served_correction', v_order.id, p_bill_id,
        jsonb_build_object('order_no', v_order.order_no, 'table_label', v_order.table_label,
                           'changes', v_changes -> (v_order.id::text),
                           'adjusted_by_name', app.user_name(v_actor),
                           'approval_method', case when v_grant_used then 'owner_pin' else 'none' end));
      perform app.audit('order.served_correction', p_restaurant_id, 'tenant', 'orders', v_order.id, null,
        jsonb_build_object('changes', v_changes -> (v_order.id::text)),
        jsonb_build_object('context', p_context, 'bill_id', p_bill_id,
                           'approval_method', case when v_grant_used then 'owner_pin' else 'none' end));
    end if;
  end loop;

  return jsonb_build_object('adjustment_ids', to_jsonb(v_ids), 'cancelled_order_ids', to_jsonb(v_cancelled));
end $$;

-- ───────────── Settlement (DATABASE_DESIGN §9.5) ─────────────
-- Caller must hold the FOR UPDATE lock on the bill and must have authorized the actor.
create or replace function app.apply_settlement(p_bill_id uuid, p_payments jsonb, p_due jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_b public.bills;
  v_actor uuid := (select auth.uid());
  v_p jsonb;
  v_amount numeric;
  v_tendered numeric;
  v_ref text;
  v_total_paid numeric := 0;
  v_remaining numeric;
  v_running numeric;
  v_payment_ids uuid[] := '{}';
  v_pid uuid;
  v_due_id uuid;
  v_bd date;
  v_has_due boolean;
  v_reason text;
  v_due_note text;
  v_cust_name text;
  v_cust_phone text;
  v_status public.bill_status;
begin
  select * into v_b from public.bills where id = p_bill_id;
  if v_b.status <> 'open' then
    perform app.raise_error('BILL_NOT_OPEN', jsonb_build_object('status', v_b.status));
  end if;
  p_payments := coalesce(p_payments, '[]'::jsonb);
  if jsonb_typeof(p_payments) <> 'array' or jsonb_array_length(p_payments) > 4 then
    perform app.raise_error('VALIDATION_FAILED', '{"field":"payments"}');
  end if;

  for v_p in select e from jsonb_array_elements(p_payments) e loop
    if jsonb_typeof(v_p -> 'amount') is distinct from 'number' then
      perform app.raise_error('VALIDATION_FAILED', '{"field":"amount"}');
    end if;
    v_amount := (v_p ->> 'amount')::numeric;
    if v_amount <= 0 or v_amount <> round(v_amount, 2) then
      perform app.raise_error('VALIDATION_FAILED', '{"field":"amount"}');
    end if;
    if (v_p ->> 'method') is null
       or not ((v_p ->> 'method') = any (enum_range(null::public.payment_method)::text[])) then
      perform app.raise_error('VALIDATION_FAILED', '{"field":"method"}');
    end if;
    if jsonb_typeof(v_p -> 'amount_tendered') = 'number' then
      v_tendered := (v_p ->> 'amount_tendered')::numeric;
      if v_tendered < v_amount or v_tendered <> round(v_tendered, 2) or v_tendered >= 10000000 then
        perform app.raise_error('VALIDATION_FAILED', '{"field":"amount_tendered"}');
      end if;
    elsif v_p ? 'amount_tendered' and jsonb_typeof(v_p -> 'amount_tendered') <> 'null' then
      perform app.raise_error('VALIDATION_FAILED', '{"field":"amount_tendered"}');
    end if;
    if char_length(coalesce(v_p ->> 'reference', '')) > 40 then
      perform app.raise_error('VALIDATION_FAILED', '{"field":"reference"}');
    end if;
    v_total_paid := v_total_paid + v_amount;
  end loop;

  if v_total_paid > v_b.due_amount then
    perform app.raise_error('PAYMENT_EXCEEDS_DUE', jsonb_build_object('due_amount', v_b.due_amount));
  end if;
  v_remaining := v_b.due_amount - v_total_paid;
  v_has_due := p_due is not null and jsonb_typeof(p_due) = 'object';
  if v_remaining > 0 and not v_has_due then perform app.raise_error('DUE_REASON_REQUIRED'); end if;
  if v_remaining = 0 and v_has_due then perform app.raise_error('DUE_NOT_ALLOWED'); end if;
  if v_remaining > 0 then
    v_reason := btrim(coalesce(p_due ->> 'reason', ''));
    if char_length(v_reason) < 3 or char_length(v_reason) > 200 then
      perform app.raise_error('DUE_REASON_REQUIRED');
    end if;
    v_due_note := nullif(btrim(coalesce(p_due ->> 'note', '')), '');
    v_cust_name := nullif(btrim(coalesce(p_due ->> 'customer_name', '')), '');
    if char_length(coalesce(v_due_note, '')) > 300 or char_length(coalesce(v_cust_name, '')) > 80 then
      perform app.raise_error('VALIDATION_FAILED', '{"field":"due"}');
    end if;
    if nullif(btrim(coalesce(p_due ->> 'customer_phone', '')), '') is not null then
      v_cust_phone := app.normalize_bd_phone(p_due ->> 'customer_phone');
      if v_cust_phone is null then perform app.raise_error('PHONE_INVALID'); end if;
    end if;
    if exists (select 1 from public.due_records d where d.bill_id = p_bill_id) then
      perform app.raise_error('VALIDATION_FAILED', '{"field":"due","reason":"due_exists"}');
    end if;
  end if;

  v_bd := app.current_business_date(v_b.restaurant_id);
  v_running := v_b.due_amount;
  for v_p in select e from jsonb_array_elements(p_payments) e loop
    v_amount := (v_p ->> 'amount')::numeric;
    v_tendered := case when jsonb_typeof(v_p -> 'amount_tendered') = 'number' then (v_p ->> 'amount_tendered')::numeric end;
    v_ref := nullif(btrim(coalesce(v_p ->> 'reference', '')), '');
    v_running := v_running - v_amount;
    insert into public.payments (
      restaurant_id, bill_id, kind, amount, method, amount_tendered, change_given, reference,
      remaining_due_after, collected_by, business_date)
    values (
      v_b.restaurant_id, p_bill_id, 'settlement', v_amount, (v_p ->> 'method')::public.payment_method,
      v_tendered, case when v_tendered is not null then v_tendered - v_amount end, v_ref,
      v_running, v_actor, v_bd)
    returning id into v_pid;
    v_payment_ids := v_payment_ids || v_pid;
  end loop;

  if v_remaining > 0 then
    insert into public.due_records (
      restaurant_id, bill_id, original_amount, outstanding_amount, reason, note, customer_name, customer_phone,
      business_date, created_by)
    values (
      v_b.restaurant_id, p_bill_id, v_remaining, v_remaining, v_reason, v_due_note, v_cust_name, v_cust_phone,
      v_bd, v_actor)
    returning id into v_due_id;
    perform app.notify_role(v_b.restaurant_id, '{owner}', 'due_created', null, p_bill_id,
      jsonb_build_object('bill_no', v_b.bill_no, 'amount', v_remaining, 'reason', v_reason,
                         'customer_name', v_cust_name, 'created_by_name', app.user_name(v_actor),
                         'table_label', v_b.table_label_snapshot, 'source', v_b.source));
  end if;

  update public.bills
     set paid_amount = paid_amount + v_total_paid,
         due_amount  = v_remaining,
         settled_at  = coalesce(settled_at, now()),
         settled_by  = coalesce(settled_by, v_actor)
   where id = p_bill_id;
  v_status := app.recompute_bill_status(p_bill_id);

  return jsonb_build_object(
    'bill_id', p_bill_id, 'bill_no', v_b.bill_no, 'status', v_status, 'total_amount', v_b.total_amount,
    'paid_amount', v_b.paid_amount + v_total_paid, 'due_amount', v_remaining,
    'payment_ids', to_jsonb(v_payment_ids), 'due_id', v_due_id);
end $$;

-- ───────────── Fee ledger generation (shared by admin RPC and cron) ─────────────
create or replace function app.generate_subscription_records(p_period_month date, p_include_suspended boolean, p_actor uuid)
returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare v_n integer;
begin
  if p_period_month is null or extract(day from p_period_month) <> 1 then
    perform app.raise_error('VALIDATION_FAILED', '{"field":"period_month"}');
  end if;
  insert into public.subscription_records (restaurant_id, period_month, amount_due, status, recorded_by)
  select r.id, p_period_month, r.monthly_fee,
         case when r.monthly_fee = 0 then 'waived' else 'unpaid' end::public.subscription_status, p_actor
  from public.restaurants r
  where (r.status = 'active' or (p_include_suspended and r.status = 'suspended'))
    and r.account_created_on < (p_period_month + interval '1 month')::date
  on conflict (restaurant_id, period_month) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
