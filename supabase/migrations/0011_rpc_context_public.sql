-- 0011 · Context, public menu and shared read RPCs

-- ───────────── get_my_context ─────────────
create or replace function public.get_my_context() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_profile public.user_profiles;
  v_system jsonb;
  v_workspaces jsonb;
begin
  if v_uid is null then perform app.raise_error('AUTH_REQUIRED'); end if;

  select coalesce(jsonb_object_agg(ss.key, ss.value), '{}'::jsonb) into v_system
  from public.system_settings ss where ss.is_public;

  select * into v_profile from public.user_profiles where id = v_uid;
  if not found then
    return jsonb_build_object('profile', null, 'is_platform_admin', false, 'session_revoked', false,
                              'workspaces', '[]'::jsonb, 'system', v_system);
  end if;

  if v_profile.last_seen_at is null or v_profile.last_seen_at < now() - interval '5 minutes' then
    update public.user_profiles set last_seen_at = now() where id = v_uid;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'membership_id', m.id,
           'restaurant_id', r.id,
           'name', r.name,
           'display_name_bn', s.display_name_bn,
           'display_name_en', s.display_name_en,
           'logo_path', s.logo_path,
           'role', m.role,
           'restaurant_status', r.status,
           'membership_status', m.status,
           'accessible', (m.status = 'active' and r.status = 'active' and v_profile.is_active),
           'menu_code', case when m.role = 'owner' then r.menu_code end,
           'timezone', r.timezone,
           'current_business_date', app.business_date(r.id, now()),
           'settings', jsonb_build_object(
             'default_ui_language', s.default_ui_language,
             'numeral_style', s.numeral_style,
             'business_day_start_hour', s.business_day_start_hour,
             'served_correction_policy', s.served_correction_policy,
             'kitchen_late_minutes', s.kitchen_late_minutes,
             'vat_percent', s.vat_percent,
             'service_charge_percent', s.service_charge_percent)
         ) order by r.name), '[]'::jsonb)
    into v_workspaces
    from public.restaurant_memberships m
    join public.restaurants r on r.id = m.restaurant_id
    join public.restaurant_settings s on s.restaurant_id = r.id
   where m.user_id = v_uid;

  return jsonb_build_object(
    'profile', jsonb_build_object(
      'id', v_profile.id, 'full_name', v_profile.full_name, 'phone', v_profile.phone,
      'avatar_path', v_profile.avatar_path, 'ui_language', v_profile.ui_language,
      'numeral_style', v_profile.numeral_style, 'theme', v_profile.theme, 'lite_mode', v_profile.lite_mode,
      'audio_assist', v_profile.audio_assist, 'must_change_password', v_profile.must_change_password,
      'is_active', v_profile.is_active),
    'is_platform_admin', app.user_is_platform_admin(v_uid) and v_profile.is_active,
    'session_revoked', not app.session_alive(),
    'workspaces', v_workspaces,
    'system', v_system,
    'server_now', now());
end $$;

create or replace function public.clear_must_change_password() returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then perform app.raise_error('AUTH_REQUIRED'); end if;
  update public.user_profiles set must_change_password = false where id = (select auth.uid());
end $$;

-- Co-worker names for tickets, orders and reports. No phone numbers.
create or replace function public.get_member_directory(p_restaurant_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_role(p_restaurant_id, '{owner,waiter,chef}');
  return coalesce((
    select jsonb_agg(jsonb_build_object('user_id', up.id, 'full_name', up.full_name, 'avatar_path', up.avatar_path,
                                        'role', m.role, 'status', m.status) order by up.full_name)
    from public.restaurant_memberships m
    join public.user_profiles up on up.id = m.user_id
    where m.restaurant_id = p_restaurant_id), '[]'::jsonb);
end $$;

-- ───────────── Public menu (D-39): the only function callable by anon ─────────────
create or replace function public.get_public_menu(p_menu_code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_r public.restaurants;
  v_s public.restaurant_settings;
  v_cats jsonb;
  v_version timestamptz;
  v_template_config jsonb;
begin
  if p_menu_code is null or p_menu_code !~ '^[a-hj-km-np-z2-9]{6,8}$' then
    return '{"status":"unavailable"}'::jsonb;
  end if;
  select * into v_r from public.restaurants where menu_code = p_menu_code;
  if not found or v_r.status <> 'active' then
    return '{"status":"unavailable"}'::jsonb;              -- same shape for unknown and inactive: no enumeration signal
  end if;
  select * into v_s from public.restaurant_settings where restaurant_id = v_r.id;
  select t.default_config into v_template_config from public.menu_templates t where t.key = v_s.menu_template_key;

  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name_bn', c.name_bn, 'name_en', c.name_en, 'items', c.items)
                            order by c.sort_order, c.created_at), '[]'::jsonb)
    into v_cats
    from (
      select cat.id, cat.name_bn, cat.name_en, cat.sort_order, cat.created_at,
             (select coalesce(jsonb_agg(jsonb_build_object(
                        'id', i.id, 'name_bn', i.name_bn, 'name_en', i.name_en,
                        'description_bn', i.description_bn, 'description_en', i.description_en,
                        'price', i.price,
                        'image', case when i.image_path is null then null
                                      else jsonb_build_object('thumb', coalesce(i.image_thumb_path, i.image_path),
                                                              'full', i.image_path) end,
                        'available', i.is_available) order by i.sort_order, i.created_at), '[]'::jsonb)
                from public.menu_items i
               where i.category_id = cat.id and i.archived_at is null
                 and (i.is_available or v_s.show_unavailable_on_public_menu)) as items
      from public.menu_categories cat
      where cat.restaurant_id = v_r.id and cat.archived_at is null and cat.is_visible
    ) c
   where jsonb_array_length(c.items) > 0;

  select greatest(v_s.updated_at,
                  (select max(updated_at) from public.menu_categories where restaurant_id = v_r.id),
                  (select max(updated_at) from public.menu_items where restaurant_id = v_r.id))
    into v_version;

  return jsonb_build_object(
    'status', 'ok',
    'menu_version', v_version,
    'restaurant', jsonb_build_object(
      'name', v_r.name,
      'display_name_bn', v_s.display_name_bn, 'display_name_en', v_s.display_name_en,
      'tagline_bn', v_s.tagline_bn, 'tagline_en', v_s.tagline_en,
      'logo_path', v_s.logo_path, 'cover_path', v_s.cover_path,
      'address', v_r.address, 'contact_phone', v_r.contact_phone),
    'template', jsonb_build_object('key', v_s.menu_template_key, 'config', coalesce(v_template_config, '{}'::jsonb)),
    'settings', jsonb_build_object(
      'show_unavailable', v_s.show_unavailable_on_public_menu,
      'default_language', v_s.default_ui_language,
      'numeral_style', v_s.numeral_style),
    'categories', v_cats);
end $$;

-- ───────────── Table overview ─────────────
create or replace function public.get_table_overview(p_restaurant_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_role(p_restaurant_id, '{owner,waiter}');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'table_id', t.id, 'label', t.label, 'sort_order', t.sort_order,
      'session', case when s.id is null then null else jsonb_build_object(
        'id', s.id, 'opened_at', s.opened_at, 'opened_by', s.opened_by,
        'opened_by_name', app.user_name(s.opened_by),
        'orders', jsonb_build_object('new', oc.n_new, 'preparing', oc.n_preparing, 'ready', oc.n_ready,
                                     'picked_up', oc.n_picked_up, 'total', oc.n_total),
        'unbilled_orders', oc.n_unbilled,
        'running_total', oc.total,
        'open_bills', coalesce(bc.n_open, 0),
        'has_due', coalesce(bc.has_due, false),
        'outstanding_due', coalesce(bc.due, 0)) end
    ) order by t.sort_order, lower(t.label))
    from public.restaurant_tables t
    left join public.table_sessions s on s.table_id = t.id and s.status = 'open'
    left join lateral (
      select count(*) filter (where o.status = 'new') as n_new,
             count(*) filter (where o.status = 'preparing') as n_preparing,
             count(*) filter (where o.status = 'ready') as n_ready,
             count(*) filter (where o.status = 'picked_up') as n_picked_up,
             count(*) filter (where o.status <> 'cancelled') as n_total,
             count(*) filter (where o.status <> 'cancelled' and o.bill_id is null) as n_unbilled,
             coalesce(sum(o.subtotal) filter (where o.status <> 'cancelled'), 0) as total
      from public.orders o where o.session_id = s.id
    ) oc on s.id is not null
    left join lateral (
      select count(*) filter (where b.status = 'open') as n_open,
             bool_or(b.status in ('due', 'partially_paid')) as has_due,
             sum(b.due_amount) filter (where b.status in ('due', 'partially_paid')) as due
      from public.bills b where b.session_id = s.id and b.status <> 'void'
    ) bc on s.id is not null
    where t.restaurant_id = p_restaurant_id and t.is_active), '[]'::jsonb);
end $$;

-- ───────────── Internal JSON builders ─────────────
create or replace function app.order_json(p_order_id uuid, p_include_prices boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', o.id, 'order_no', o.order_no, 'status', o.status, 'note', o.note,
    'subtotal', case when p_include_prices then o.subtotal end,
    'session_id', o.session_id, 'table_id', o.table_id, 'table_label', t.label, 'business_date', o.business_date,
    'created_by', o.created_by, 'created_by_name', app.user_name(o.created_by), 'created_at', o.created_at,
    'preparing_at', o.preparing_at, 'preparing_by_name', app.user_name(o.preparing_by),
    'ready_at', o.ready_at, 'ready_by_name', app.user_name(o.ready_by),
    'picked_up_at', o.picked_up_at, 'picked_up_by', o.picked_up_by, 'picked_up_by_name', app.user_name(o.picked_up_by),
    'cancelled_at', o.cancelled_at, 'kitchen_changed_at', o.kitchen_changed_at,
    'last_status_change_at', o.last_status_change_at, 'last_status_change_by', o.last_status_change_by,
    'bill_id', o.bill_id, 'bill_no', b.bill_no,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', oi.id, 'menu_item_id', oi.menu_item_id, 'item_name_bn', oi.item_name_bn, 'item_name_en', oi.item_name_en,
        'unit_price', case when p_include_prices then oi.unit_price end,
        'ordered_quantity', oi.ordered_quantity, 'quantity', oi.quantity,
        'line_total', case when p_include_prices then oi.line_total end,
        'customizations', oi.customizations, 'note', oi.note, 'changed_at', oi.changed_at)
        order by oi.sort_order, oi.created_at)
      from public.order_items oi where oi.order_id = o.id), '[]'::jsonb))
  from public.orders o
  join public.restaurant_tables t on t.id = o.table_id
  left join public.bills b on b.id = o.bill_id
  where o.id = p_order_id;
$$;

create or replace function app.adjustments_json(p_order_item_ids uuid[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', a.id, 'order_id', a.order_id, 'order_item_id', a.order_item_id,
    'item_name_bn', oi.item_name_bn, 'item_name_en', oi.item_name_en, 'order_no', o.order_no,
    'previous_quantity', a.previous_quantity, 'new_quantity', a.new_quantity,
    'reason', a.reason, 'reason_note', a.reason_note, 'stage', a.stage, 'context', a.context,
    'approval_method', a.approval_method, 'adjusted_by', a.adjusted_by,
    'adjusted_by_name', app.user_name(a.adjusted_by), 'created_at', a.created_at,
    'unit_price', oi.unit_price) order by a.created_at), '[]'::jsonb)
  from public.order_item_adjustments a
  join public.order_items oi on oi.id = a.order_item_id
  join public.orders o on o.id = a.order_id
  where a.order_item_id = any (p_order_item_ids);
$$;

create or replace function app.session_close_guard(p_session_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_unbilled integer;
  v_open_bills jsonb;
  v_kitchen jsonb;
  v_blockers jsonb := '[]'::jsonb;
begin
  select count(*) into v_unbilled from public.orders
   where session_id = p_session_id and bill_id is null and status <> 'cancelled';
  select coalesce(jsonb_agg(jsonb_build_object('bill_id', id, 'bill_no', bill_no) order by bill_no), '[]'::jsonb)
    into v_open_bills from public.bills where session_id = p_session_id and status = 'open';
  select coalesce(jsonb_agg(jsonb_build_object('order_id', id, 'order_no', order_no, 'status', status) order by order_no), '[]'::jsonb)
    into v_kitchen from public.orders where session_id = p_session_id and status in ('new', 'preparing', 'ready');
  if v_unbilled > 0 then
    v_blockers := v_blockers || jsonb_build_array(jsonb_build_object('code', 'SESSION_HAS_UNBILLED_ORDERS', 'count', v_unbilled));
  end if;
  if jsonb_array_length(v_open_bills) > 0 then
    v_blockers := v_blockers || jsonb_build_array(jsonb_build_object('code', 'SESSION_HAS_OPEN_BILLS', 'refs', v_open_bills));
  end if;
  if jsonb_array_length(v_kitchen) > 0 then
    v_blockers := v_blockers || jsonb_build_array(jsonb_build_object('code', 'SESSION_HAS_KITCHEN_ORDERS', 'refs', v_kitchen));
  end if;
  return jsonb_build_object('can_close', jsonb_array_length(v_blockers) = 0, 'blockers', v_blockers);
end $$;

-- ───────────── Session detail ─────────────
create or replace function public.get_session_detail(p_session_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_s public.table_sessions;
  v_role public.membership_role;
begin
  select * into v_s from public.table_sessions where id = p_session_id;
  if not found then perform app.raise_error('SESSION_NOT_FOUND'); end if;
  v_role := app.require_role(v_s.restaurant_id, '{owner,waiter}');
  if v_role = 'waiter' and v_s.status = 'closed'
     and v_s.business_date < app.current_business_date(v_s.restaurant_id) - 1 then
    perform app.raise_error('FORBIDDEN');
  end if;
  return jsonb_build_object(
    'session', jsonb_build_object(
      'id', v_s.id, 'status', v_s.status, 'table_id', v_s.table_id, 'opened_at', v_s.opened_at,
      'opened_by_name', app.user_name(v_s.opened_by), 'closed_at', v_s.closed_at,
      'closed_by_name', app.user_name(v_s.closed_by), 'business_date', v_s.business_date),
    'table', (select jsonb_build_object('id', t.id, 'label', t.label) from public.restaurant_tables t where t.id = v_s.table_id),
    'orders', coalesce((select jsonb_agg(app.order_json(o.id, true) order by o.created_at)
                        from public.orders o where o.session_id = v_s.id), '[]'::jsonb),
    'adjustments', app.adjustments_json(array(
                     select oi.id from public.order_items oi join public.orders o on o.id = oi.order_id
                     where o.session_id = v_s.id)),
    'bills', coalesce((select jsonb_agg(jsonb_build_object(
                         'id', b.id, 'bill_no', b.bill_no, 'status', b.status, 'total_amount', b.total_amount,
                         'paid_amount', b.paid_amount, 'due_amount', b.due_amount, 'created_at', b.created_at,
                         'created_by_name', app.user_name(b.created_by)) order by b.bill_no)
                       from public.bills b where b.session_id = v_s.id), '[]'::jsonb),
    'outstanding_due', coalesce((select sum(b.due_amount) from public.bills b
                                 where b.session_id = v_s.id and b.status in ('due', 'partially_paid')), 0),
    'close_guard', app.session_close_guard(v_s.id),
    'server_now', now());
end $$;

-- Waiter convenience: the open session of a table (or null).
create or replace function public.get_open_session_for_table(p_table_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_t public.restaurant_tables;
  v_sid uuid;
begin
  select * into v_t from public.restaurant_tables where id = p_table_id;
  if not found then perform app.raise_error('TABLE_NOT_FOUND'); end if;
  perform app.require_role(v_t.restaurant_id, '{owner,waiter}');
  select id into v_sid from public.table_sessions where table_id = p_table_id and status = 'open';
  return jsonb_build_object('table_id', v_t.id, 'label', v_t.label, 'is_active', v_t.is_active, 'session_id', v_sid);
end $$;

-- ───────────── Bill detail (FR-OWN-RPT-05) ─────────────
create or replace function public.get_bill_detail(p_bill_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_b public.bills;
  v_role public.membership_role;
  v_item_ids uuid[];
  v_order_ids uuid[];
begin
  select * into v_b from public.bills where id = p_bill_id;
  if not found then perform app.raise_error('BILL_NOT_FOUND'); end if;
  v_role := app.require_role(v_b.restaurant_id, '{owner,waiter}');
  if v_role = 'waiter' and v_b.business_date < app.current_business_date(v_b.restaurant_id) - 1 then
    perform app.raise_error('FORBIDDEN');               -- D-34
  end if;
  select array_agg(bi.order_item_id) filter (where bi.order_item_id is not null),
         array_agg(distinct bi.order_id) filter (where bi.order_id is not null)
    into v_item_ids, v_order_ids
    from public.bill_items bi where bi.bill_id = v_b.id;

  return jsonb_build_object(
    'bill', to_jsonb(v_b) || jsonb_build_object(
      'created_by_name', app.user_name(v_b.created_by), 'settled_by_name', app.user_name(v_b.settled_by),
      'voided_by_name', app.user_name(v_b.voided_by)),
    'original_total', coalesce((select sum(bi.unit_price * bi.ordered_quantity) from public.bill_items bi where bi.bill_id = v_b.id), 0),
    'items', coalesce((select jsonb_agg(jsonb_build_object(
               'id', bi.id, 'order_id', bi.order_id, 'order_item_id', bi.order_item_id, 'order_no', o.order_no,
               'item_name_bn', bi.item_name_bn, 'item_name_en', bi.item_name_en, 'unit_price', bi.unit_price,
               'ordered_quantity', bi.ordered_quantity, 'billed_quantity', bi.billed_quantity,
               'line_total', bi.line_total, 'customizations', bi.customizations, 'note', bi.note)
               order by bi.sort_order)
             from public.bill_items bi left join public.orders o on o.id = bi.order_id
             where bi.bill_id = v_b.id), '[]'::jsonb),
    'orders', coalesce((select jsonb_agg(jsonb_build_object(
                'id', o.id, 'order_no', o.order_no, 'status', o.status, 'created_by', o.created_by,
                'created_by_name', app.user_name(o.created_by), 'created_at', o.created_at,
                'preparing_at', o.preparing_at, 'ready_at', o.ready_at,
                'picked_up_by', o.picked_up_by, 'picked_up_by_name', app.user_name(o.picked_up_by),
                'picked_up_at', o.picked_up_at, 'subtotal', o.subtotal) order by o.order_no)
              from public.orders o where o.id = any (coalesce(v_order_ids, '{}'))), '[]'::jsonb),
    'adjustments', app.adjustments_json(coalesce(v_item_ids, '{}')),
    'payments', coalesce((select jsonb_agg(jsonb_build_object(
                  'id', p.id, 'kind', p.kind, 'amount', p.amount, 'method', p.method,
                  'amount_tendered', p.amount_tendered, 'change_given', p.change_given, 'reference', p.reference,
                  'remaining_due_after', p.remaining_due_after, 'status', p.status,
                  'collected_by', p.collected_by, 'collected_by_name', app.user_name(p.collected_by),
                  'collected_at', p.collected_at, 'business_date', p.business_date,
                  'voided_at', p.voided_at, 'voided_by_name', app.user_name(p.voided_by), 'void_reason', p.void_reason)
                  order by p.collected_at)
                from public.payments p where p.bill_id = v_b.id), '[]'::jsonb),
    'due', (select to_jsonb(d) || jsonb_build_object('created_by_name', app.user_name(d.created_by),
                                                     'written_off_by_name', app.user_name(d.written_off_by))
            from public.due_records d where d.bill_id = v_b.id),
    'direct_sale', (select jsonb_build_object('description', ds.description, 'customer_name', ds.customer_name,
                                              'sold_at', ds.sold_at, 'recorded_by_name', app.user_name(ds.recorded_by))
                    from public.direct_sales ds where ds.bill_id = v_b.id),
    'session', (select jsonb_build_object('id', s.id, 'status', s.status, 'opened_at', s.opened_at, 'closed_at', s.closed_at,
                                          'opened_by_name', app.user_name(s.opened_by),
                                          'closed_by_name', app.user_name(s.closed_by))
                from public.table_sessions s where s.id = v_b.session_id),
    'timeline', coalesce((
      select jsonb_agg(ev.body order by ev.at, ev.seq)
      from (
        select o.created_at as at, 1 as seq, jsonb_build_object('at', o.created_at, 'type', 'order_created',
               'order_no', o.order_no, 'actor_name', app.user_name(o.created_by)) as body
          from public.orders o where o.id = any (coalesce(v_order_ids, '{}'))
        union all
        select e.created_at, 2, jsonb_build_object('at', e.created_at, 'type', 'order_status', 'order_no', o.order_no,
               'from', e.from_status, 'to', e.to_status, 'is_undo', e.is_undo, 'actor_name', app.user_name(e.actor_id))
          from public.order_status_events e join public.orders o on o.id = e.order_id
         where e.order_id = any (coalesce(v_order_ids, '{}')) and e.from_status is not null
        union all
        select a.created_at, 3, jsonb_build_object('at', a.created_at, 'type', 'adjustment', 'order_no', o.order_no,
               'item_name_bn', oi.item_name_bn, 'item_name_en', oi.item_name_en,
               'from', a.previous_quantity, 'to', a.new_quantity, 'reason', a.reason, 'stage', a.stage,
               'approval_method', a.approval_method, 'actor_name', app.user_name(a.adjusted_by))
          from public.order_item_adjustments a
          join public.order_items oi on oi.id = a.order_item_id
          join public.orders o on o.id = a.order_id
         where a.order_item_id = any (coalesce(v_item_ids, '{}'))
        union all
        select v_b.created_at, 4, jsonb_build_object('at', v_b.created_at, 'type', 'bill_created', 'bill_no', v_b.bill_no,
               'amount', v_b.total_amount, 'actor_name', app.user_name(v_b.created_by))
        union all
        select p.collected_at, 5, jsonb_build_object('at', p.collected_at, 'type', 'payment', 'amount', p.amount,
               'method', p.method, 'kind', p.kind, 'actor_name', app.user_name(p.collected_by))
          from public.payments p where p.bill_id = v_b.id
        union all
        select p.voided_at, 6, jsonb_build_object('at', p.voided_at, 'type', 'payment_void', 'amount', p.amount,
               'reason', p.void_reason, 'actor_name', app.user_name(p.voided_by))
          from public.payments p where p.bill_id = v_b.id and p.voided_at is not null
        union all
        select d.created_at, 7, jsonb_build_object('at', d.created_at, 'type', 'due_created', 'amount', d.original_amount,
               'reason', d.reason, 'actor_name', app.user_name(d.created_by))
          from public.due_records d where d.bill_id = v_b.id
        union all
        select d.written_off_at, 8, jsonb_build_object('at', d.written_off_at, 'type', 'due_written_off',
               'amount', d.written_off_amount, 'reason', d.write_off_reason, 'actor_name', app.user_name(d.written_off_by))
          from public.due_records d where d.bill_id = v_b.id and d.written_off_at is not null
        union all
        select v_b.voided_at, 9, jsonb_build_object('at', v_b.voided_at, 'type', 'bill_voided', 'reason', v_b.void_reason,
               'actor_name', app.user_name(v_b.voided_by))
          where v_b.voided_at is not null
        union all
        select s.closed_at, 10, jsonb_build_object('at', s.closed_at, 'type', 'session_closed',
               'actor_name', app.user_name(s.closed_by))
          from public.table_sessions s where s.id = v_b.session_id and s.closed_at is not null
      ) ev), '[]'::jsonb));
end $$;

-- ───────────── Kitchen board (no prices) ─────────────
create or replace function public.get_kitchen_board(p_restaurant_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_role(p_restaurant_id, '{chef,owner}');
  return jsonb_build_object(
    'server_now', now(),
    'late_minutes', (select s.kitchen_late_minutes from public.restaurant_settings s where s.restaurant_id = p_restaurant_id),
    'orders', coalesce((
      select jsonb_agg(app.order_json(o.id, false) order by o.created_at)
      from public.orders o
      where o.restaurant_id = p_restaurant_id
        and (o.status in ('new', 'preparing')
             or (o.status = 'ready' and o.ready_at > now() - interval '30 minutes')
             or (o.status = 'cancelled' and o.ready_at is null and o.cancelled_at > now() - interval '2 minutes'))
    ), '[]'::jsonb));
end $$;

-- ───────────── Active orders for waiters/owner (all open sessions + ready) ─────────────
create or replace function public.get_active_orders(p_restaurant_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_role(p_restaurant_id, '{owner,waiter}');
  return jsonb_build_object(
    'server_now', now(),
    'orders', coalesce((
      select jsonb_agg(app.order_json(o.id, false) order by o.created_at)
      from public.orders o
      join public.table_sessions s on s.id = o.session_id
      where o.restaurant_id = p_restaurant_id
        and o.status <> 'cancelled'
        and (s.status = 'open' or o.status in ('new', 'preparing', 'ready'))
    ), '[]'::jsonb));
end $$;

create or replace function public.get_approval_pin_status(p_restaurant_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_sec public.restaurant_secrets;
begin
  perform app.require_role(p_restaurant_id, '{owner}');
  select * into v_sec from public.restaurant_secrets where restaurant_id = p_restaurant_id;
  return jsonb_build_object('is_set', v_sec.approval_pin_hash is not null, 'set_at', v_sec.pin_set_at,
                            'locked_until', case when v_sec.pin_locked_until > now() then v_sec.pin_locked_until end);
end $$;
