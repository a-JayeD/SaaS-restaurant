-- 0015 · Owner reports. Every figure is computed from stored rows (never from client events).
-- Dates are business dates (D-13). Null dates mean "current business date".

create or replace function app.report_range(p_restaurant_id uuid, p_from date, p_to date, out d_from date, out d_to date)
language plpgsql stable security definer set search_path = '' as $$
begin
  d_from := coalesce(p_from, app.current_business_date(p_restaurant_id));
  d_to := coalesce(p_to, d_from);
  if d_to < d_from or d_to - d_from > 366 then
    perform app.raise_error('VALIDATION_FAILED', '{"field":"date_range"}');
  end if;
end $$;

-- ───────────── Sales summary (dashboard + sales page) ─────────────
create or replace function public.report_sales_summary(p_restaurant_id uuid, p_from date default null, p_to date default null)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_from date;
  v_to date;
begin
  perform app.require_role(p_restaurant_id, '{owner}');
  select d_from, d_to into v_from, v_to from app.report_range(p_restaurant_id, p_from, p_to);
  return jsonb_build_object(
    'from', v_from, 'to', v_to, 'current_business_date', app.current_business_date(p_restaurant_id),
    'billed_sales', (select coalesce(sum(total_amount), 0) from public.bills
                      where restaurant_id = p_restaurant_id and business_date between v_from and v_to and status <> 'void'),
    'table_sales', (select coalesce(sum(total_amount), 0) from public.bills
                     where restaurant_id = p_restaurant_id and business_date between v_from and v_to and status <> 'void' and source = 'table'),
    'direct_sales', (select coalesce(sum(total_amount), 0) from public.bills
                      where restaurant_id = p_restaurant_id and business_date between v_from and v_to and status <> 'void' and source = 'direct'),
    'bills', (select count(*) from public.bills
               where restaurant_id = p_restaurant_id and business_date between v_from and v_to and status <> 'void'),
    'direct_bills', (select count(*) from public.bills
                      where restaurant_id = p_restaurant_id and business_date between v_from and v_to and status <> 'void' and source = 'direct'),
    'collected', (select coalesce(sum(amount), 0) from public.payments
                   where restaurant_id = p_restaurant_id and business_date between v_from and v_to and status = 'valid'),
    'settlement_collections', (select coalesce(sum(amount), 0) from public.payments
                   where restaurant_id = p_restaurant_id and business_date between v_from and v_to and status = 'valid' and kind = 'settlement'),
    'due_collections', (select coalesce(sum(amount), 0) from public.payments
                   where restaurant_id = p_restaurant_id and business_date between v_from and v_to and status = 'valid' and kind = 'due_collection'),
    'collected_by_method', (select coalesce(jsonb_object_agg(method, total), '{}'::jsonb) from (
                   select method, sum(amount) as total from public.payments
                    where restaurant_id = p_restaurant_id and business_date between v_from and v_to and status = 'valid'
                    group by method) m),
    'new_dues', (select coalesce(sum(original_amount), 0) from public.due_records
                  where restaurant_id = p_restaurant_id and business_date between v_from and v_to),
    'written_off', (select coalesce(sum(written_off_amount), 0) from public.due_records
                     where restaurant_id = p_restaurant_id and written_off_at is not null
                       and app.business_date(p_restaurant_id, written_off_at) between v_from and v_to),
    'outstanding_dues', (select coalesce(sum(outstanding_amount), 0) from public.due_records
                          where restaurant_id = p_restaurant_id and status = 'open'),
    'open_dues_count', (select count(*) from public.due_records where restaurant_id = p_restaurant_id and status = 'open'),
    'orders', (select count(*) from public.orders
                where restaurant_id = p_restaurant_id and business_date between v_from and v_to and status <> 'cancelled'),
    'cancelled_orders', (select count(*) from public.orders
                where restaurant_id = p_restaurant_id and business_date between v_from and v_to and status = 'cancelled'),
    'occupied_tables', (select count(*) from public.table_sessions where restaurant_id = p_restaurant_id and status = 'open'),
    'total_tables', (select count(*) from public.restaurant_tables where restaurant_id = p_restaurant_id and is_active),
    'open_bills', (select count(*) from public.bills where restaurant_id = p_restaurant_id and status = 'open'),
    'open_bills_amount', (select coalesce(sum(due_amount), 0) from public.bills where restaurant_id = p_restaurant_id and status = 'open'),
    'corrections', (select count(*) from public.order_item_adjustments a
                     where a.restaurant_id = p_restaurant_id and a.stage = 'served'
                       and app.business_date(p_restaurant_id, a.created_at) between v_from and v_to));
end $$;

create or replace function public.report_daily_summary(p_restaurant_id uuid, p_business_date date default null)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select public.report_sales_summary(p_restaurant_id, p_business_date, p_business_date);
$$;

-- ───────────── Collections by collector (primary attribution, FR-OWN-RPT-03) ─────────────
create or replace function public.report_collections_by_collector(p_restaurant_id uuid, p_from date default null, p_to date default null)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_from date; v_to date;
begin
  perform app.require_role(p_restaurant_id, '{owner}');
  select d_from, d_to into v_from, v_to from app.report_range(p_restaurant_id, p_from, p_to);
  return coalesce((
    select jsonb_agg(row_data order by (row_data ->> 'collected')::numeric desc)
    from (
      select jsonb_build_object(
        'user_id', p.collected_by,
        'full_name', app.user_name(p.collected_by),
        'role', (select m.role from public.restaurant_memberships m
                  where m.restaurant_id = p_restaurant_id and m.user_id = p.collected_by),
        'payments', count(*),
        'collected', sum(p.amount),
        'table_collected', coalesce(sum(p.amount) filter (where b.source = 'table'), 0),
        'direct_collected', coalesce(sum(p.amount) filter (where b.source = 'direct'), 0),
        'due_collections', coalesce(sum(p.amount) filter (where p.kind = 'due_collection'), 0),
        'bills', count(distinct p.bill_id),
        'by_method', (select jsonb_object_agg(x.method, x.total) from (
            select p2.method, sum(p2.amount) as total from public.payments p2
             where p2.restaurant_id = p_restaurant_id and p2.collected_by = p.collected_by and p2.status = 'valid'
               and p2.business_date between v_from and v_to group by p2.method) x)
      ) as row_data
      from public.payments p
      join public.bills b on b.id = p.bill_id
      where p.restaurant_id = p_restaurant_id and p.status = 'valid' and p.business_date between v_from and v_to
      group by p.collected_by
    ) r), '[]'::jsonb);
end $$;

-- ───────────── Orders by creator (FR-OWN-RPT-04): summary, or detail for one user ─────────────
create or replace function public.report_orders_by_creator(
  p_restaurant_id uuid, p_from date default null, p_to date default null, p_user_id uuid default null
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_from date; v_to date;
begin
  perform app.require_role(p_restaurant_id, '{owner}');
  select d_from, d_to into v_from, v_to from app.report_range(p_restaurant_id, p_from, p_to);
  if p_user_id is null then
    return coalesce((
      select jsonb_agg(row_data order by (row_data ->> 'orders')::int desc)
      from (
        select jsonb_build_object(
                 'user_id', o.created_by, 'full_name', app.user_name(o.created_by),
                 'orders', count(*), 'gross_value', sum(o.subtotal),
                 'cancelled', (select count(*) from public.orders c where c.restaurant_id = p_restaurant_id
                                and c.created_by = o.created_by and c.status = 'cancelled'
                                and c.business_date between v_from and v_to),
                 'items', (select coalesce(sum(oi.quantity), 0) from public.order_items oi join public.orders o2 on o2.id = oi.order_id
                            where o2.restaurant_id = p_restaurant_id and o2.created_by = o.created_by
                              and o2.status <> 'cancelled' and o2.business_date between v_from and v_to)) as row_data
        from public.orders o
        where o.restaurant_id = p_restaurant_id and o.business_date between v_from and v_to and o.status <> 'cancelled'
        group by o.created_by
      ) r), '[]'::jsonb);
  end if;
  return coalesce((
    select jsonb_agg(app.order_json(o.id, true) order by o.created_at desc)
    from (select id, created_at from public.orders
           where restaurant_id = p_restaurant_id and created_by = p_user_id
             and business_date between v_from and v_to
           order by created_at desc limit 300) o), '[]'::jsonb);
end $$;

-- ───────────── Bills list with filters + keyset pagination ─────────────
create or replace function public.report_bills(
  p_restaurant_id uuid, p_from date default null, p_to date default null,
  p_collector_id uuid default null, p_status public.bill_status default null, p_source public.bill_source default null,
  p_table_id uuid default null, p_creator_id uuid default null, p_limit integer default 30, p_cursor text default null
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_from date; v_to date;
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 100);
  v_cur_ts timestamptz;
  v_cur_id uuid;
  v_rows jsonb;
  v_count integer;
begin
  perform app.require_role(p_restaurant_id, '{owner}');
  select d_from, d_to into v_from, v_to from app.report_range(p_restaurant_id, p_from, p_to);
  if p_cursor is not null then
    v_cur_ts := split_part(p_cursor, '|', 1)::timestamptz;
    v_cur_id := app.try_uuid(split_part(p_cursor, '|', 2));
  end if;
  with page as (
    select b.* from public.bills b
    where b.restaurant_id = p_restaurant_id and b.business_date between v_from and v_to
      and (p_status is null or b.status = p_status)
      and (p_source is null or b.source = p_source)
      and (p_table_id is null or b.table_id = p_table_id)
      and (p_collector_id is null or exists (select 1 from public.payments p where p.bill_id = b.id
                                             and p.collected_by = p_collector_id and p.status = 'valid'))
      and (p_creator_id is null or exists (select 1 from public.bill_items bi join public.orders o on o.id = bi.order_id
                                           where bi.bill_id = b.id and o.created_by = p_creator_id))
      and (v_cur_ts is null or (b.created_at, b.id) < (v_cur_ts, v_cur_id))
    order by b.created_at desc, b.id desc
    limit v_limit + 1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'bill_id', b.id, 'bill_no', b.bill_no, 'source', b.source, 'table_label', b.table_label_snapshot,
           'created_at', b.created_at, 'business_date', b.business_date, 'total_amount', b.total_amount,
           'paid_amount', b.paid_amount, 'due_amount', b.due_amount, 'written_off_amount', b.written_off_amount,
           'status', b.status, 'created_by_name', app.user_name(b.created_by),
           'collectors', (select coalesce(jsonb_agg(distinct app.user_name(p.collected_by)), '[]'::jsonb)
                            from public.payments p where p.bill_id = b.id and p.status = 'valid'),
           'creators', (select coalesce(jsonb_agg(distinct app.user_name(o.created_by)), '[]'::jsonb)
                          from public.bill_items bi join public.orders o on o.id = bi.order_id where bi.bill_id = b.id),
           'methods', (select coalesce(jsonb_agg(distinct p.method), '[]'::jsonb)
                         from public.payments p where p.bill_id = b.id and p.status = 'valid'),
           'cursor', b.created_at::text || '|' || b.id::text)
           order by b.created_at desc, b.id desc), '[]'::jsonb), count(*)
    into v_rows, v_count
    from page b;
  if v_count > v_limit then
    v_rows := v_rows - v_limit;
    return jsonb_build_object('rows', v_rows, 'next_cursor', v_rows -> (v_limit - 1) ->> 'cursor');
  end if;
  return jsonb_build_object('rows', v_rows, 'next_cursor', null);
end $$;

-- ───────────── Payments list (collector drill-down) ─────────────
create or replace function public.report_payments(
  p_restaurant_id uuid, p_from date default null, p_to date default null, p_collector_id uuid default null,
  p_limit integer default 50, p_cursor text default null
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_from date; v_to date;
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_cur_ts timestamptz;
  v_cur_id uuid;
  v_rows jsonb;
  v_count integer;
begin
  perform app.require_role(p_restaurant_id, '{owner}');
  select d_from, d_to into v_from, v_to from app.report_range(p_restaurant_id, p_from, p_to);
  if p_cursor is not null then
    v_cur_ts := split_part(p_cursor, '|', 1)::timestamptz;
    v_cur_id := app.try_uuid(split_part(p_cursor, '|', 2));
  end if;
  with page as (
    select p.*, b.bill_no, b.source, b.table_label_snapshot
    from public.payments p join public.bills b on b.id = p.bill_id
    where p.restaurant_id = p_restaurant_id and p.business_date between v_from and v_to
      and (p_collector_id is null or p.collected_by = p_collector_id)
      and (v_cur_ts is null or (p.collected_at, p.id) < (v_cur_ts, v_cur_id))
    order by p.collected_at desc, p.id desc
    limit v_limit + 1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'payment_id', id, 'bill_id', bill_id, 'bill_no', bill_no, 'source', source,
           'table_label', table_label_snapshot, 'kind', kind, 'amount', amount, 'method', method,
           'reference', reference, 'status', status, 'collected_at', collected_at,
           'collected_by_name', app.user_name(collected_by), 'remaining_due_after', remaining_due_after,
           'cursor', collected_at::text || '|' || id::text)
           order by collected_at desc, id desc), '[]'::jsonb), count(*)
    into v_rows, v_count
    from page;
  if v_count > v_limit then
    v_rows := v_rows - v_limit;
    return jsonb_build_object('rows', v_rows, 'next_cursor', v_rows -> (v_limit - 1) ->> 'cursor');
  end if;
  return jsonb_build_object('rows', v_rows, 'next_cursor', null);
end $$;

-- ───────────── Corrections (FR-OWN-RPT-08) ─────────────
create or replace function public.report_corrections(p_restaurant_id uuid, p_from date default null, p_to date default null)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_from date; v_to date;
begin
  perform app.require_role(p_restaurant_id, '{owner}');
  select d_from, d_to into v_from, v_to from app.report_range(p_restaurant_id, p_from, p_to);
  return jsonb_build_object(
    'from', v_from, 'to', v_to,
    'adjustments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'created_at', a.created_at, 'order_no', o.order_no, 'table_label', t.label,
        'item_name_bn', oi.item_name_bn, 'item_name_en', oi.item_name_en, 'unit_price', oi.unit_price,
        'previous_quantity', a.previous_quantity, 'new_quantity', a.new_quantity,
        'amount', oi.unit_price * (a.previous_quantity - a.new_quantity),
        'reason', a.reason, 'reason_note', a.reason_note, 'stage', a.stage, 'context', a.context,
        'approval_method', a.approval_method, 'adjusted_by_name', app.user_name(a.adjusted_by),
        'bill_id', a.bill_id, 'order_created_by_name', app.user_name(o.created_by))
        order by (a.stage = 'served') desc, a.created_at desc)
      from public.order_item_adjustments a
      join public.order_items oi on oi.id = a.order_item_id
      join public.orders o on o.id = a.order_id
      join public.restaurant_tables t on t.id = o.table_id
      where a.restaurant_id = p_restaurant_id
        and app.business_date(p_restaurant_id, a.created_at) between v_from and v_to), '[]'::jsonb),
    'voided_bills', coalesce((
      select jsonb_agg(jsonb_build_object('bill_id', b.id, 'bill_no', b.bill_no, 'table_label', b.table_label_snapshot,
               'total_amount', b.total_amount, 'reason', b.void_reason, 'voided_at', b.voided_at,
               'voided_by_name', app.user_name(b.voided_by)) order by b.voided_at desc)
      from public.bills b where b.restaurant_id = p_restaurant_id and b.status = 'void'
        and app.business_date(p_restaurant_id, b.voided_at) between v_from and v_to), '[]'::jsonb),
    'voided_payments', coalesce((
      select jsonb_agg(jsonb_build_object('payment_id', p.id, 'bill_id', p.bill_id, 'bill_no', b.bill_no,
               'amount', p.amount, 'method', p.method, 'collected_by_name', app.user_name(p.collected_by),
               'reason', p.void_reason, 'voided_at', p.voided_at, 'voided_by_name', app.user_name(p.voided_by))
               order by p.voided_at desc)
      from public.payments p join public.bills b on b.id = p.bill_id
      where p.restaurant_id = p_restaurant_id and p.status = 'void'
        and app.business_date(p_restaurant_id, p.voided_at) between v_from and v_to), '[]'::jsonb),
    'write_offs', coalesce((
      select jsonb_agg(jsonb_build_object('due_id', d.id, 'bill_id', d.bill_id, 'bill_no', b.bill_no,
               'amount', d.written_off_amount, 'reason', d.write_off_reason, 'customer_name', d.customer_name,
               'written_off_at', d.written_off_at, 'written_off_by_name', app.user_name(d.written_off_by))
               order by d.written_off_at desc)
      from public.due_records d join public.bills b on b.id = d.bill_id
      where d.restaurant_id = p_restaurant_id and d.written_off_at is not null
        and app.business_date(p_restaurant_id, d.written_off_at) between v_from and v_to), '[]'::jsonb));
end $$;

-- ───────────── Dues list and detail ─────────────
create or replace function public.report_dues(p_restaurant_id uuid, p_status public.due_status default 'open', p_search text default null)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_q text := nullif(btrim(coalesce(p_search, '')), '');
begin
  perform app.require_role(p_restaurant_id, '{owner}');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'due_id', d.id, 'bill_id', d.bill_id, 'bill_no', b.bill_no, 'source', b.source,
      'table_label', b.table_label_snapshot, 'original_amount', d.original_amount,
      'outstanding_amount', d.outstanding_amount, 'written_off_amount', d.written_off_amount,
      'reason', d.reason, 'note', d.note, 'customer_name', d.customer_name, 'customer_phone', d.customer_phone,
      'status', d.status, 'created_at', d.created_at, 'business_date', d.business_date,
      'created_by_name', app.user_name(d.created_by)) order by d.created_at desc)
    from public.due_records d join public.bills b on b.id = d.bill_id
    where d.restaurant_id = p_restaurant_id
      and (p_status is null or d.status = p_status)
      and (v_q is null or d.customer_name ilike '%' || v_q || '%' or d.customer_phone like '%' || v_q || '%'
           or b.bill_no::text = v_q or d.reason ilike '%' || v_q || '%')
    limit 500), '[]'::jsonb);
end $$;

-- Recent activity feed for the owner dashboard.
create or replace function public.report_recent_activity(p_restaurant_id uuid, p_limit integer default 15)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_limit integer := least(greatest(coalesce(p_limit, 15), 1), 50);
begin
  perform app.require_role(p_restaurant_id, '{owner}');
  return coalesce((
    select jsonb_agg(body order by at desc) from (
      select * from (
        select o.created_at as at, jsonb_build_object('type', 'order', 'at', o.created_at, 'order_no', o.order_no,
               'table_label', t.label, 'amount', o.subtotal, 'actor_name', app.user_name(o.created_by), 'status', o.status) as body
          from public.orders o join public.restaurant_tables t on t.id = o.table_id
         where o.restaurant_id = p_restaurant_id order by o.created_at desc limit v_limit) a
      union all
      select * from (
        select p.collected_at, jsonb_build_object('type', 'payment', 'at', p.collected_at, 'bill_id', p.bill_id,
               'bill_no', b.bill_no, 'amount', p.amount, 'method', p.method, 'actor_name', app.user_name(p.collected_by),
               'status', p.status, 'source', b.source)
          from public.payments p join public.bills b on b.id = p.bill_id
         where p.restaurant_id = p_restaurant_id order by p.collected_at desc limit v_limit) b
      union all
      select * from (
        select b.created_at, jsonb_build_object('type', 'bill', 'at', b.created_at, 'bill_id', b.id, 'bill_no', b.bill_no,
               'amount', b.total_amount, 'table_label', b.table_label_snapshot, 'source', b.source,
               'actor_name', app.user_name(b.created_by), 'status', b.status)
          from public.bills b where b.restaurant_id = p_restaurant_id order by b.created_at desc limit v_limit) c
      union all
      select * from (
        select s.closed_at, jsonb_build_object('type', 'table_closed', 'at', s.closed_at, 'table_label', t.label,
               'actor_name', app.user_name(s.closed_by))
          from public.table_sessions s join public.restaurant_tables t on t.id = s.table_id
         where s.restaurant_id = p_restaurant_id and s.closed_at is not null order by s.closed_at desc limit v_limit) d
      order by 1 desc limit v_limit
    ) feed), '[]'::jsonb);
end $$;

-- ───────────── Data export (owner): everything for one restaurant in a date range, as JSON ─────────────
create or replace function public.export_restaurant_data(p_restaurant_id uuid, p_from date default null, p_to date default null)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_from date := coalesce(p_from, '1970-01-01'); v_to date := coalesce(p_to, '2999-12-31');
begin
  perform app.require_role(p_restaurant_id, '{owner}');
  return jsonb_build_object(
    'format', 'restaurant-os-export', 'version', 1, 'exported_at', now(), 'from', p_from, 'to', p_to,
    'restaurant', (select to_jsonb(r) - 'monthly_fee' from public.restaurants r where r.id = p_restaurant_id),
    'settings', (select to_jsonb(s) from public.restaurant_settings s where s.restaurant_id = p_restaurant_id),
    'staff', (select coalesce(jsonb_agg(jsonb_build_object('membership_id', m.id, 'user_id', m.user_id, 'full_name', up.full_name,
                'phone', up.phone, 'role', m.role, 'status', m.status, 'joined_on', m.joined_on)), '[]'::jsonb)
              from public.restaurant_memberships m join public.user_profiles up on up.id = m.user_id
              where m.restaurant_id = p_restaurant_id),
    'menu_categories', (select coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb) from public.menu_categories c where c.restaurant_id = p_restaurant_id),
    'menu_items', (select coalesce(jsonb_agg(to_jsonb(i)), '[]'::jsonb) from public.menu_items i where i.restaurant_id = p_restaurant_id),
    'tables', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from public.restaurant_tables t where t.restaurant_id = p_restaurant_id),
    'sessions', (select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) from public.table_sessions s
                 where s.restaurant_id = p_restaurant_id and s.business_date between v_from and v_to),
    'orders', (select coalesce(jsonb_agg(to_jsonb(o)), '[]'::jsonb) from public.orders o
               where o.restaurant_id = p_restaurant_id and o.business_date between v_from and v_to),
    'order_items', (select coalesce(jsonb_agg(to_jsonb(oi)), '[]'::jsonb) from public.order_items oi join public.orders o on o.id = oi.order_id
                    where o.restaurant_id = p_restaurant_id and o.business_date between v_from and v_to),
    'adjustments', (select coalesce(jsonb_agg(to_jsonb(a)), '[]'::jsonb) from public.order_item_adjustments a join public.orders o on o.id = a.order_id
                    where o.restaurant_id = p_restaurant_id and o.business_date between v_from and v_to),
    'bills', (select coalesce(jsonb_agg(to_jsonb(b)), '[]'::jsonb) from public.bills b
              where b.restaurant_id = p_restaurant_id and b.business_date between v_from and v_to),
    'bill_items', (select coalesce(jsonb_agg(to_jsonb(bi)), '[]'::jsonb) from public.bill_items bi join public.bills b on b.id = bi.bill_id
                   where b.restaurant_id = p_restaurant_id and b.business_date between v_from and v_to),
    'payments', (select coalesce(jsonb_agg(to_jsonb(p)), '[]'::jsonb) from public.payments p
                 where p.restaurant_id = p_restaurant_id and p.business_date between v_from and v_to),
    'due_records', (select coalesce(jsonb_agg(to_jsonb(d)), '[]'::jsonb) from public.due_records d
                    where d.restaurant_id = p_restaurant_id and d.business_date between v_from and v_to),
    'direct_sales', (select coalesce(jsonb_agg(to_jsonb(ds)), '[]'::jsonb) from public.direct_sales ds join public.bills b on b.id = ds.bill_id
                     where b.restaurant_id = p_restaurant_id and b.business_date between v_from and v_to));
end $$;
