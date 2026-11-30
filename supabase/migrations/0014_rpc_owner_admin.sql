-- 0014 · Owner and platform-admin RPCs, plus service-role functions used by Edge Functions

-- ───────────── record_direct_sale (owner, D-35) ─────────────
create or replace function public.record_direct_sale(
  p_restaurant_id uuid, p_lines jsonb, p_description text, p_customer_name text, p_sold_at timestamptz,
  p_payments jsonb, p_due jsonb, p_idempotency_key uuid
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor uuid := (select auth.uid());
  v_replay jsonb;
  v_line jsonb;
  v_lines jsonb := '[]'::jsonb;
  v_mid uuid;
  v_qty numeric;
  v_amount numeric;
  v_desc text;
  v_item public.menu_items;
  v_subtotal numeric := 0;
  v_tot record;
  v_bill_id uuid := gen_random_uuid();
  v_bill_no bigint;
  v_bd date;
  v_sold_at timestamptz := coalesce(p_sold_at, now());
  v_header jsonb;
  v_n integer := 0;
  v_settle jsonb;
  v_description text := nullif(btrim(coalesce(p_description, '')), '');
  v_customer text := nullif(btrim(coalesce(p_customer_name, '')), '');
begin
  perform app.require_role(p_restaurant_id, '{owner}');
  v_replay := app.idempotency_begin(p_idempotency_key, 'record_direct_sale', p_restaurant_id);
  if v_replay is not null then return v_replay; end if;

  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 50 then
    perform app.raise_error('VALIDATION_FAILED', '{"field":"lines"}');
  end if;
  if char_length(coalesce(v_description, '')) > 200 or char_length(coalesce(v_customer, '')) > 80 then
    perform app.raise_error('VALIDATION_FAILED', '{"field":"description"}');
  end if;
  v_bd := app.current_business_date(p_restaurant_id);
  if v_sold_at > now() + interval '5 minutes' or app.business_date(p_restaurant_id, v_sold_at) <> v_bd then
    perform app.raise_error('VALIDATION_FAILED', '{"field":"sold_at"}');   -- editable within the current business day
  end if;

  for v_line in select e from jsonb_array_elements(p_lines) e loop
    v_n := v_n + 1;
    if v_line ? 'menu_item_id' and jsonb_typeof(v_line -> 'menu_item_id') = 'string' then
      v_mid := app.try_uuid(v_line ->> 'menu_item_id');
      if jsonb_typeof(v_line -> 'quantity') is distinct from 'number' then perform app.raise_error('INVALID_QUANTITY'); end if;
      v_qty := (v_line ->> 'quantity')::numeric;
      if v_qty <> trunc(v_qty) or v_qty < 1 or v_qty > 99 then perform app.raise_error('INVALID_QUANTITY'); end if;
      select * into v_item from public.menu_items
       where id = v_mid and restaurant_id = p_restaurant_id and archived_at is null;
      if not found then perform app.raise_error('ITEM_NOT_FOUND', jsonb_build_object('ids', jsonb_build_array(v_mid))); end if;
      v_lines := v_lines || jsonb_build_array(jsonb_build_object(
        'menu_item_id', v_item.id, 'name_bn', v_item.name_bn, 'name_en', v_item.name_en,
        'unit_price', v_item.price, 'quantity', v_qty::integer, 'sort', v_n));
      v_subtotal := v_subtotal + v_item.price * v_qty;
    else
      if jsonb_typeof(v_line -> 'amount') is distinct from 'number' then
        perform app.raise_error('VALIDATION_FAILED', '{"field":"amount"}');
      end if;
      v_amount := (v_line ->> 'amount')::numeric;
      v_desc := btrim(coalesce(v_line ->> 'description', ''));
      if v_amount <= 0 or v_amount >= 1000000 or v_amount <> round(v_amount, 2) then
        perform app.raise_error('VALIDATION_FAILED', '{"field":"amount"}');
      end if;
      if char_length(v_desc) < 2 or char_length(v_desc) > 80 then
        perform app.raise_error('VALIDATION_FAILED', '{"field":"line_description"}');
      end if;
      v_lines := v_lines || jsonb_build_array(jsonb_build_object(
        'menu_item_id', null, 'name_bn', v_desc, 'name_en', v_desc, 'unit_price', v_amount, 'quantity', 1, 'sort', v_n));
      v_subtotal := v_subtotal + v_amount;
    end if;
  end loop;

  select * into v_tot from app.compute_bill_totals(p_restaurant_id, v_subtotal);
  select jsonb_build_object(
           'name', coalesce(nullif(s.display_name_en, ''), r.name), 'name_bn', s.display_name_bn,
           'legal_name', r.name, 'address', r.address, 'contact_phone', r.contact_phone,
           'logo_path', s.logo_path, 'footer_bn', s.receipt_footer_bn, 'footer_en', s.receipt_footer_en)
    into v_header
    from public.restaurants r join public.restaurant_settings s on s.restaurant_id = r.id where r.id = p_restaurant_id;

  v_bill_no := app.next_counter(p_restaurant_id, 'bill_no', '1970-01-01');
  insert into public.bills (
    id, restaurant_id, bill_no, source, header_snapshot, subtotal, vat_percent, vat_amount,
    service_charge_percent, service_charge_amount, rounding_adjustment, total_amount,
    paid_amount, written_off_amount, due_amount, status, business_date, created_by, created_at)
  values (
    v_bill_id, p_restaurant_id, v_bill_no, 'direct', v_header, v_subtotal, v_tot.vat_percent, v_tot.vat_amount,
    v_tot.service_charge_percent, v_tot.service_charge_amount, v_tot.rounding_adjustment, v_tot.total_amount,
    0, 0, v_tot.total_amount, 'open', v_bd, v_actor, now());

  insert into public.bill_items (restaurant_id, bill_id, menu_item_id, item_name_bn, item_name_en, unit_price,
                                 ordered_quantity, billed_quantity, sort_order)
  select p_restaurant_id, v_bill_id, app.try_uuid(l ->> 'menu_item_id'), l ->> 'name_bn', l ->> 'name_en',
         (l ->> 'unit_price')::numeric, (l ->> 'quantity')::integer, (l ->> 'quantity')::integer, (l ->> 'sort')::smallint
    from jsonb_array_elements(v_lines) l;

  insert into public.direct_sales (restaurant_id, bill_id, description, customer_name, sold_at, recorded_by)
  values (p_restaurant_id, v_bill_id, v_description, v_customer, v_sold_at, v_actor);

  perform 1 from public.bills where id = v_bill_id for update;
  v_settle := app.apply_settlement(v_bill_id, p_payments, p_due);
  perform app.audit('direct_sale.create', p_restaurant_id, 'tenant', 'bills', v_bill_id, null,
    jsonb_build_object('bill_no', v_bill_no, 'total_amount', v_tot.total_amount,
                       'paid_amount', v_settle -> 'paid_amount', 'due_amount', v_settle -> 'due_amount'),
    jsonb_build_object('description', v_description));
  return app.idempotency_finish(p_idempotency_key, v_settle || jsonb_build_object('source', 'direct'));
end $$;

-- ───────────── Approval PIN (owner) ─────────────
create or replace function public.set_approval_pin(p_restaurant_id uuid, p_pin text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform app.require_role(p_restaurant_id, '{owner}');
  if p_pin is null or p_pin !~ '^[0-9]{4,6}$' then perform app.raise_error('VALIDATION_FAILED', '{"field":"pin"}'); end if;
  if p_pin ~ '^(.)\1+$'
     or position(p_pin in '0123456789') > 0
     or position(p_pin in '9876543210') > 0 then
    perform app.raise_error('PIN_TOO_WEAK');
  end if;
  insert into public.restaurant_secrets (restaurant_id, approval_pin_hash, pin_set_at, pin_set_by, pin_failed_attempts, pin_locked_until)
  values (p_restaurant_id, extensions.crypt(p_pin, extensions.gen_salt('bf', 10)), now(), (select auth.uid()), 0, null)
  on conflict (restaurant_id) do update
    set approval_pin_hash = excluded.approval_pin_hash, pin_set_at = excluded.pin_set_at,
        pin_set_by = excluded.pin_set_by, pin_failed_attempts = 0, pin_locked_until = null;
  perform app.audit('settings.approval_pin_set', p_restaurant_id, 'tenant', 'restaurant_secrets', p_restaurant_id,
                    null, null, null);
  return jsonb_build_object('ok', true);
end $$;

-- ───────────── Membership status (owner for staff; platform admin for owners) ─────────────
create or replace function public.set_membership_status(
  p_membership_id uuid, p_status public.membership_status, p_reason text
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor uuid := (select auth.uid());
  v_m public.restaurant_memberships;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_is_admin boolean := app.is_platform_admin();
begin
  select * into v_m from public.restaurant_memberships where id = p_membership_id;
  if not found then perform app.raise_error('MEMBERSHIP_NOT_FOUND'); end if;
  if v_m.role = 'owner' then
    if not v_is_admin then perform app.raise_error('FORBIDDEN'); end if;
  elsif not v_is_admin then
    perform app.require_role(v_m.restaurant_id, '{owner}');
  end if;
  if p_status is null then perform app.raise_error('VALIDATION_FAILED', '{"field":"status"}'); end if;
  if char_length(coalesce(v_reason, '')) > 300 then perform app.raise_error('VALIDATION_FAILED', '{"field":"reason"}'); end if;
  if v_m.status = p_status then
    return jsonb_build_object('membership_id', v_m.id, 'status', v_m.status);
  end if;

  update public.restaurant_memberships
     set status = p_status, status_changed_at = now(), status_changed_by = v_actor, status_reason = v_reason
   where id = p_membership_id;

  -- Revoke refresh sessions when the person has no other access left (RLS already blocks this restaurant).
  if p_status = 'inactive' and not exists (
       select 1 from public.restaurant_memberships m
       where m.user_id = v_m.user_id and m.status = 'active' and m.id <> v_m.id)
     and not app.user_is_platform_admin(v_m.user_id) then
    perform app.revoke_user_sessions(v_m.user_id);
  end if;

  perform app.audit(case when p_status = 'inactive' then 'membership.deactivate' else 'membership.reactivate' end,
                    v_m.restaurant_id, case when v_m.role = 'owner' then 'platform' else 'tenant' end,
                    'restaurant_memberships', v_m.id,
                    jsonb_build_object('status', v_m.status), jsonb_build_object('status', p_status),
                    jsonb_build_object('reason', v_reason, 'user_id', v_m.user_id, 'role', v_m.role));
  return jsonb_build_object('membership_id', v_m.id, 'status', p_status);
end $$;

-- ───────────── Platform admin RPCs (D-16: aggregates and metadata only) ─────────────
create or replace function public.admin_platform_summary() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_month date := date_trunc('month', now() at time zone 'Asia/Dhaka')::date;
begin
  perform app.require_platform_admin();
  return jsonb_build_object(
    'restaurants', (select jsonb_build_object(
        'active', count(*) filter (where status = 'active'),
        'suspended', count(*) filter (where status = 'suspended'),
        'archived', count(*) filter (where status = 'archived'),
        'total', count(*)) from public.restaurants),
    'period_month', v_month,
    'fees_this_month', (select jsonb_build_object(
        'due', coalesce(sum(amount_due) filter (where status <> 'waived'), 0),
        'paid', coalesce(sum(amount_paid), 0),
        'outstanding', coalesce(sum(amount_due - amount_paid) filter (where status in ('unpaid', 'partially_paid')), 0),
        'records', count(*),
        'unpaid_count', count(*) filter (where status in ('unpaid', 'partially_paid')))
      from public.subscription_records where period_month = v_month),
    'staff', (select jsonb_build_object(
        'active_memberships', count(*) filter (where status = 'active'),
        'owners', count(*) filter (where status = 'active' and role = 'owner'))
      from public.restaurant_memberships),
    'recent_restaurants', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('id', r.id, 'name', r.name, 'status', r.status, 'created_at', r.created_at,
                                  'menu_code', r.menu_code) as x
        from public.restaurants r order by r.created_at desc limit 5) s), '[]'::jsonb),
    'recent_activity', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('id', a.id, 'action', a.action, 'created_at', a.created_at,
                                  'restaurant_id', a.restaurant_id,
                                  'restaurant_name', (select r.name from public.restaurants r where r.id = a.restaurant_id),
                                  'actor_name', app.user_name(a.actor_id), 'metadata', a.metadata) as x
        from public.audit_logs a where a.scope = 'platform' order by a.created_at desc limit 12) s), '[]'::jsonb));
end $$;

create or replace function public.admin_list_restaurants(
  p_search text default null, p_status public.restaurant_status default null,
  p_fee_status public.subscription_status default null, p_limit integer default 50, p_offset integer default 0
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_month date := date_trunc('month', now() at time zone 'Asia/Dhaka')::date;
  v_q text := nullif(btrim(coalesce(p_search, '')), '');
  v_digits text;
begin
  perform app.require_platform_admin();
  v_digits := nullif(regexp_replace(coalesce(v_q, ''), '[^0-9]', '', 'g'), '');
  return (
    with base as (
      select r.*, sr.status as fee_status, sr.amount_due as fee_due, sr.amount_paid as fee_paid
      from public.restaurants r
      left join public.subscription_records sr on sr.restaurant_id = r.id and sr.period_month = v_month
      where (p_status is null or r.status = p_status)
        and (p_status is not null or r.status <> 'archived' or v_q is not null)
        and (p_fee_status is null or sr.status = p_fee_status)
        and (v_q is null
             or r.name ilike '%' || v_q || '%'
             or r.owner_name ilike '%' || v_q || '%'
             or r.menu_code = lower(v_q)
             or (v_digits is not null and char_length(v_digits) >= 4
                 and (r.owner_phone like '%' || v_digits || '%' or r.contact_phone like '%' || v_digits || '%')))
    )
    select jsonb_build_object(
      'total', (select count(*) from base),
      'rows', coalesce((select jsonb_agg(jsonb_build_object(
          'id', b.id, 'name', b.name, 'owner_name', b.owner_name, 'owner_phone', b.owner_phone,
          'contact_phone', b.contact_phone, 'address', b.address, 'status', b.status, 'menu_code', b.menu_code,
          'monthly_fee', b.monthly_fee, 'account_created_on', b.account_created_on, 'created_at', b.created_at,
          'current_fee_status', b.fee_status, 'current_fee_due', b.fee_due, 'current_fee_paid', b.fee_paid,
          'staff_count', (select count(*) from public.restaurant_memberships m where m.restaurant_id = b.id and m.status = 'active'),
          'last_activity_at', greatest(
             (select max(o.created_at) from public.orders o where o.restaurant_id = b.id),
             (select max(up.last_seen_at) from public.restaurant_memberships m join public.user_profiles up on up.id = m.user_id
               where m.restaurant_id = b.id))
        ) order by b.created_at desc)
        from (select * from base order by created_at desc limit least(greatest(coalesce(p_limit, 50), 1), 100)
              offset greatest(coalesce(p_offset, 0), 0)) b), '[]'::jsonb)));
end $$;

create or replace function public.admin_restaurant_status(p_restaurant_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_r public.restaurants;
begin
  perform app.require_platform_admin();
  select * into v_r from public.restaurants where id = p_restaurant_id;
  if not found then perform app.raise_error('RESTAURANT_NOT_FOUND'); end if;
  return jsonb_build_object(
    'restaurant', to_jsonb(v_r),
    'staff', (select jsonb_build_object(
        'owners', count(*) filter (where role = 'owner' and status = 'active'),
        'waiters', count(*) filter (where role = 'waiter' and status = 'active'),
        'chefs', count(*) filter (where role = 'chef' and status = 'active'),
        'inactive', count(*) filter (where status = 'inactive'))
      from public.restaurant_memberships where restaurant_id = p_restaurant_id),
    'owners', coalesce((select jsonb_agg(jsonb_build_object(
        'membership_id', m.id, 'user_id', up.id, 'full_name', up.full_name, 'phone', up.phone,
        'membership_status', m.status, 'profile_active', up.is_active, 'last_seen_at', up.last_seen_at,
        'must_change_password', up.must_change_password) order by m.created_at)
      from public.restaurant_memberships m join public.user_profiles up on up.id = m.user_id
      where m.restaurant_id = p_restaurant_id and m.role = 'owner'), '[]'::jsonb),
    'tables', (select count(*) from public.restaurant_tables where restaurant_id = p_restaurant_id and is_active),
    'menu_items', (select count(*) from public.menu_items where restaurant_id = p_restaurant_id and archived_at is null),
    'open_sessions', (select count(*) from public.table_sessions where restaurant_id = p_restaurant_id and status = 'open'),
    'last_activity_at', greatest(
       (select max(o.created_at) from public.orders o where o.restaurant_id = p_restaurant_id),
       (select max(up.last_seen_at) from public.restaurant_memberships m join public.user_profiles up on up.id = m.user_id
         where m.restaurant_id = p_restaurant_id)),
    'fees', coalesce((select jsonb_agg(to_jsonb(sr) order by sr.period_month desc)
      from public.subscription_records sr where sr.restaurant_id = p_restaurant_id), '[]'::jsonb),
    'activity', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('id', a.id, 'action', a.action, 'created_at', a.created_at,
                                  'actor_name', app.user_name(a.actor_id), 'metadata', a.metadata,
                                  'old_data', a.old_data, 'new_data', a.new_data) as x
        from public.audit_logs a where a.scope = 'platform' and a.restaurant_id = p_restaurant_id
        order by a.created_at desc limit 50) s), '[]'::jsonb));
end $$;

create or replace function public.admin_set_restaurant_status(
  p_restaurant_id uuid, p_status public.restaurant_status, p_reason text
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_r public.restaurants;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  perform app.require_platform_admin();
  if char_length(v_reason) < 3 or char_length(v_reason) > 300 then perform app.raise_error('REASON_REQUIRED'); end if;
  select * into v_r from public.restaurants where id = p_restaurant_id for update;
  if not found then perform app.raise_error('RESTAURANT_NOT_FOUND'); end if;
  update public.restaurants
     set status = p_status, status_reason = v_reason, status_changed_at = now(), status_changed_by = (select auth.uid())
   where id = p_restaurant_id;
  perform app.audit('restaurant.status_change', p_restaurant_id, 'platform', 'restaurants', p_restaurant_id,
                    jsonb_build_object('status', v_r.status), jsonb_build_object('status', p_status),
                    jsonb_build_object('reason', v_reason));
  return jsonb_build_object('id', p_restaurant_id, 'status', p_status);
end $$;

create or replace function public.admin_set_user_active(p_user_id uuid, p_active boolean, p_reason text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_reason text := btrim(coalesce(p_reason, ''));
begin
  perform app.require_platform_admin();
  if p_user_id = (select auth.uid()) then perform app.raise_error('FORBIDDEN'); end if;
  if char_length(v_reason) < 3 then perform app.raise_error('REASON_REQUIRED'); end if;
  update public.user_profiles set is_active = p_active where id = p_user_id;
  if not found then perform app.raise_error('USER_NOT_FOUND'); end if;
  if not p_active then perform app.revoke_user_sessions(p_user_id); end if;
  perform app.audit(case when p_active then 'account.activate' else 'account.deactivate' end, null, 'platform',
                    'user_profiles', p_user_id, null, jsonb_build_object('is_active', p_active),
                    jsonb_build_object('reason', v_reason));
  return jsonb_build_object('user_id', p_user_id, 'is_active', p_active);
end $$;

create or replace function public.admin_generate_subscription_records(
  p_period_month date, p_include_suspended boolean default false
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_n integer;
begin
  perform app.require_platform_admin();
  v_n := app.generate_subscription_records(p_period_month, coalesce(p_include_suspended, false), (select auth.uid()));
  perform app.audit('fee.generate', null, 'platform', 'subscription_records', null, null,
                    jsonb_build_object('period_month', p_period_month, 'created', v_n), null);
  return jsonb_build_object('created', v_n, 'period_month', p_period_month);
end $$;

create or replace function public.admin_record_subscription_payment(
  p_record_id uuid, p_amount_paid numeric, p_paid_on date, p_method public.payment_method, p_note text,
  p_waive boolean default false
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_s public.subscription_records;
  v_new_paid numeric;
  v_status public.subscription_status;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  perform app.require_platform_admin();
  select * into v_s from public.subscription_records where id = p_record_id for update;
  if not found then perform app.raise_error('FEE_RECORD_NOT_FOUND'); end if;
  if char_length(coalesce(v_note, '')) > 300 then perform app.raise_error('VALIDATION_FAILED', '{"field":"note"}'); end if;
  if coalesce(p_waive, false) then
    if v_note is null then perform app.raise_error('REASON_REQUIRED'); end if;
    update public.subscription_records set status = 'waived', note = v_note, recorded_by = (select auth.uid())
     where id = p_record_id;
    v_status := 'waived';
  else
    if p_amount_paid is null or p_amount_paid <= 0 or p_amount_paid <> round(p_amount_paid, 2) then
      perform app.raise_error('VALIDATION_FAILED', '{"field":"amount"}');
    end if;
    v_new_paid := v_s.amount_paid + p_amount_paid;
    if v_new_paid > v_s.amount_due then perform app.raise_error('FEE_EXCEEDS_DUE'); end if;
    v_status := case when v_new_paid >= v_s.amount_due then 'paid' else 'partially_paid' end;
    update public.subscription_records
       set amount_paid = v_new_paid, status = v_status, paid_on = coalesce(p_paid_on, (now() at time zone 'Asia/Dhaka')::date),
           method = p_method, note = coalesce(v_note, note), recorded_by = (select auth.uid())
     where id = p_record_id;
  end if;
  perform app.audit(case when coalesce(p_waive, false) then 'fee.waive' else 'fee.payment' end, v_s.restaurant_id,
                    'platform', 'subscription_records', p_record_id,
                    jsonb_build_object('amount_paid', v_s.amount_paid, 'status', v_s.status),
                    jsonb_build_object('amount_paid', coalesce(v_new_paid, v_s.amount_paid), 'status', v_status),
                    jsonb_build_object('received', p_amount_paid, 'method', p_method, 'note', v_note));
  return jsonb_build_object('id', p_record_id, 'status', v_status, 'amount_paid', coalesce(v_new_paid, v_s.amount_paid));
end $$;

create or replace function public.admin_list_fees(p_period_month date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_platform_admin();
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', sr.id, 'restaurant_id', r.id, 'restaurant_name', r.name, 'restaurant_status', r.status,
      'period_month', sr.period_month, 'amount_due', sr.amount_due, 'amount_paid', sr.amount_paid,
      'status', sr.status, 'paid_on', sr.paid_on, 'method', sr.method, 'note', sr.note) order by r.name)
    from public.subscription_records sr join public.restaurants r on r.id = sr.restaurant_id
    where sr.period_month = p_period_month), '[]'::jsonb);
end $$;

-- ═════════════ Service-role-only functions (called by Edge Functions with the verified caller id) ═════════════

create or replace function public.admin_provision_restaurant(
  p_actor uuid, p_restaurant jsonb, p_owner_user_id uuid, p_owner_profile jsonb
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_rid uuid;
  v_code text;
  v_mid uuid;
  v_owner_phone text := app.normalize_bd_phone(p_restaurant ->> 'owner_phone');
  v_contact text := p_restaurant ->> 'contact_phone';
  v_existing public.user_profiles;
  v_linked boolean := false;
  v_month date := date_trunc('month', now() at time zone 'Asia/Dhaka')::date;
begin
  if not app.user_is_platform_admin(p_actor) then perform app.raise_error('FORBIDDEN'); end if;
  if v_owner_phone is null then perform app.raise_error('PHONE_INVALID'); end if;
  if v_contact is null or v_contact !~ '^\+880[0-9]{6,11}$' then
    perform app.raise_error('VALIDATION_FAILED', '{"field":"contact_phone"}');
  end if;

  select * into v_existing from public.user_profiles where id = p_owner_user_id;
  if found then
    v_linked := true;
    if v_existing.phone <> v_owner_phone then
      perform app.raise_error('VALIDATION_FAILED', '{"field":"owner_phone","reason":"mismatch"}');
    end if;
  else
    if exists (select 1 from public.user_profiles where phone = v_owner_phone) then
      perform app.raise_error('PHONE_ALREADY_REGISTERED');
    end if;
    insert into public.user_profiles (id, full_name, phone, must_change_password, created_by)
    values (p_owner_user_id, btrim(p_owner_profile ->> 'full_name'), v_owner_phone,
            coalesce((p_owner_profile ->> 'must_change_password')::boolean, true), p_actor);
  end if;

  insert into public.restaurants (name, owner_name, owner_phone, contact_phone, address, monthly_fee,
                                  account_created_on, status, status_reason, status_changed_at, status_changed_by, created_by)
  values (btrim(p_restaurant ->> 'name'), btrim(p_restaurant ->> 'owner_name'), v_owner_phone, v_contact,
          btrim(p_restaurant ->> 'address'), coalesce((p_restaurant ->> 'monthly_fee')::numeric, 0),
          coalesce((p_restaurant ->> 'account_created_on')::date, (now() at time zone 'Asia/Dhaka')::date),
          coalesce((p_restaurant ->> 'status')::public.restaurant_status, 'active'),
          case when coalesce(p_restaurant ->> 'status', 'active') <> 'active' then 'Created with this status' end,
          now(), p_actor, p_actor)
  returning id, menu_code into v_rid, v_code;

  insert into public.restaurant_settings (restaurant_id, display_name_en, updated_by)
  values (v_rid, btrim(p_restaurant ->> 'name'), p_actor);
  insert into public.restaurant_secrets (restaurant_id) values (v_rid);
  insert into public.restaurant_memberships (restaurant_id, user_id, role, status, created_by)
  values (v_rid, p_owner_user_id, 'owner', 'active', p_actor)
  returning id into v_mid;
  insert into public.subscription_records (restaurant_id, period_month, amount_due, status, recorded_by)
  select v_rid, v_month, r.monthly_fee, case when r.monthly_fee = 0 then 'waived' else 'unpaid' end::public.subscription_status, p_actor
    from public.restaurants r where r.id = v_rid
  on conflict do nothing;

  perform app.audit('restaurant.create', v_rid, 'platform', 'restaurants', v_rid, null,
                    jsonb_build_object('name', p_restaurant ->> 'name', 'menu_code', v_code,
                                       'owner_user_id', p_owner_user_id, 'linked_existing', v_linked),
                    null, p_actor);
  return jsonb_build_object('restaurant_id', v_rid, 'menu_code', v_code, 'membership_id', v_mid,
                            'owner_user_id', p_owner_user_id, 'linked_existing', v_linked);
end $$;

create or replace function public.link_or_create_membership(
  p_actor uuid, p_restaurant_id uuid, p_user_id uuid, p_role public.membership_role, p_short_address text,
  p_profile jsonb
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_mid uuid;
  v_existing public.restaurant_memberships;
  v_profile public.user_profiles;
  v_phone text := app.normalize_bd_phone(p_profile ->> 'phone');
  v_linked boolean := false;
begin
  -- Owners add waiters/chefs. Only the platform admin adds (additional) owners.
  if app.user_is_platform_admin(p_actor) then
    if not exists (select 1 from public.restaurants where id = p_restaurant_id) then
      perform app.raise_error('RESTAURANT_NOT_FOUND');
    end if;
  elsif not app.user_is_active_owner(p_actor, p_restaurant_id) or p_role not in ('waiter', 'chef') then
    perform app.raise_error('FORBIDDEN');
  end if;
  if char_length(coalesce(p_short_address, '')) > 120 then
    perform app.raise_error('VALIDATION_FAILED', '{"field":"short_address"}');
  end if;

  select * into v_profile from public.user_profiles where id = p_user_id;
  if found then
    v_linked := true;
  else
    if v_phone is null then perform app.raise_error('PHONE_INVALID'); end if;
    if exists (select 1 from public.user_profiles where phone = v_phone) then
      perform app.raise_error('PHONE_ALREADY_REGISTERED');
    end if;
    insert into public.user_profiles (id, full_name, phone, must_change_password, created_by)
    values (p_user_id, btrim(p_profile ->> 'full_name'), v_phone,
            coalesce((p_profile ->> 'must_change_password')::boolean, false), p_actor);
  end if;

  select * into v_existing from public.restaurant_memberships
   where restaurant_id = p_restaurant_id and user_id = p_user_id;
  if found then
    perform app.raise_error('PHONE_ALREADY_MEMBER', jsonb_build_object('membership_id', v_existing.id));
  end if;

  insert into public.restaurant_memberships (restaurant_id, user_id, role, status, short_address, created_by)
  values (p_restaurant_id, p_user_id, p_role, 'active', nullif(btrim(coalesce(p_short_address, '')), ''), p_actor)
  returning id into v_mid;
  perform app.audit(case when p_role = 'owner' then 'owner.create' else 'staff.create' end, p_restaurant_id,
                    case when p_role = 'owner' then 'platform' else 'tenant' end, 'restaurant_memberships', v_mid, null,
                    jsonb_build_object('user_id', p_user_id, 'role', p_role, 'linked_existing', v_linked), null, p_actor);
  return jsonb_build_object('membership_id', v_mid, 'user_id', p_user_id, 'linked_existing', v_linked);
end $$;

-- Platform admin, or an active owner of the restaurant who owns every membership of the target (D-33).
create or replace function public.can_manage_account(p_caller uuid, p_restaurant_id uuid, p_target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when p_caller is null or p_target is null then false
    when app.user_is_platform_admin(p_caller) then not app.user_is_platform_admin(p_target) or p_caller = p_target
    else app.user_is_active_owner(p_caller, p_restaurant_id)
         and p_caller <> p_target
         and not app.user_is_platform_admin(p_target)
         and exists (select 1 from public.restaurant_memberships m
                     where m.user_id = p_target and m.restaurant_id = p_restaurant_id and m.role in ('waiter', 'chef'))
         and app.owns_all_memberships_of(p_caller, p_target)
  end;
$$;

create or replace function public.finish_password_reset(
  p_actor uuid, p_target uuid, p_restaurant_id uuid, p_must_change boolean
) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare v_is_admin boolean := app.user_is_platform_admin(p_actor);
begin
  if not public.can_manage_account(p_actor, p_restaurant_id, p_target) then
    perform app.raise_error('CANNOT_MANAGE_SHARED_ACCOUNT');
  end if;
  update public.user_profiles set must_change_password = coalesce(p_must_change, false) where id = p_target;
  perform app.revoke_user_sessions(p_target);
  perform app.audit(case when v_is_admin then 'owner.password_reset' else 'staff.password_reset' end,
                    p_restaurant_id, case when v_is_admin then 'platform' else 'tenant' end,
                    'user_profiles', p_target, null, jsonb_build_object('must_change_password', p_must_change), null, p_actor);
end $$;

create or replace function public.apply_identity_update(
  p_actor uuid, p_target uuid, p_restaurant_id uuid, p_full_name text, p_phone text, p_avatar_path text,
  p_clear_avatar boolean default false
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_p public.user_profiles;
  v_phone text;
  v_name text := nullif(btrim(coalesce(p_full_name, '')), '');
  v_is_admin boolean := app.user_is_platform_admin(p_actor);
  v_old jsonb := '{}'::jsonb;
  v_new jsonb := '{}'::jsonb;
begin
  if not public.can_manage_account(p_actor, p_restaurant_id, p_target) then
    perform app.raise_error('CANNOT_MANAGE_SHARED_ACCOUNT');
  end if;
  select * into v_p from public.user_profiles where id = p_target for update;
  if not found then perform app.raise_error('USER_NOT_FOUND'); end if;
  if p_phone is not null then
    v_phone := app.normalize_bd_phone(p_phone);
    if v_phone is null then perform app.raise_error('PHONE_INVALID'); end if;
    if v_phone <> v_p.phone and exists (select 1 from public.user_profiles where phone = v_phone) then
      perform app.raise_error('PHONE_ALREADY_REGISTERED');
    end if;
  end if;
  if v_name is not null and char_length(v_name) not between 2 and 80 then
    perform app.raise_error('VALIDATION_FAILED', '{"field":"full_name"}');
  end if;
  if p_avatar_path is not null and p_avatar_path not like p_restaurant_id::text || '/' || p_target::text || '/%' then
    perform app.raise_error('VALIDATION_FAILED', '{"field":"avatar_path"}');
  end if;

  if v_name is not null and v_name <> v_p.full_name then
    v_old := v_old || jsonb_build_object('full_name', v_p.full_name); v_new := v_new || jsonb_build_object('full_name', v_name);
  end if;
  if v_phone is not null and v_phone <> v_p.phone then
    v_old := v_old || jsonb_build_object('phone', v_p.phone); v_new := v_new || jsonb_build_object('phone', v_phone);
  end if;
  if p_avatar_path is not null or coalesce(p_clear_avatar, false) then
    v_new := v_new || jsonb_build_object('avatar_changed', true);
  end if;

  update public.user_profiles
     set full_name = coalesce(v_name, full_name),
         phone = coalesce(v_phone, phone),
         avatar_path = case when coalesce(p_clear_avatar, false) then null else coalesce(p_avatar_path, avatar_path) end
   where id = p_target;
  if v_new <> '{}'::jsonb then
    perform app.audit(case when v_is_admin then 'owner.identity_update' else 'staff.identity_update' end,
                      p_restaurant_id, case when v_is_admin then 'platform' else 'tenant' end,
                      'user_profiles', p_target, v_old, v_new, null, p_actor);
  end if;
  return jsonb_build_object('user_id', p_target, 'phone', coalesce(v_phone, v_p.phone),
                            'phone_changed', v_phone is not null and v_phone <> v_p.phone);
end $$;

-- Edge Function helper: which user owns this phone, and is it already a member of this restaurant?
create or replace function public.lookup_phone_identity(p_phone text, p_restaurant_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'user_id', up.id, 'full_name', up.full_name, 'is_active', up.is_active,
    'membership_id', (select m.id from public.restaurant_memberships m where m.user_id = up.id and m.restaurant_id = p_restaurant_id))
  from public.user_profiles up where up.phone = app.normalize_bd_phone(p_phone);
$$;

-- Edge Function helper: everything a handler needs to authorize the verified caller in one round trip.
create or replace function public.edge_caller_context(p_caller uuid, p_restaurant_id uuid, p_target uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'caller_is_admin', app.user_is_platform_admin(p_caller),
    'caller_is_owner', p_restaurant_id is not null and app.user_is_active_owner(p_caller, p_restaurant_id),
    'target_phone', (select up.phone from public.user_profiles up where up.id = p_target),
    'target_role', (select m.role from public.restaurant_memberships m where m.user_id = p_target and m.restaurant_id = p_restaurant_id));
$$;
