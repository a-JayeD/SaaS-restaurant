-- 0013 · Billing, settlement, dues and session close (DATABASE_DESIGN §9.4–§9.9)

-- ───────────── create_bill ─────────────
create or replace function public.create_bill(
  p_session_id uuid, p_order_ids uuid[], p_adjustments jsonb, p_approval_grant_id uuid, p_idempotency_key uuid
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor uuid := (select auth.uid());
  v_rid uuid;
  v_replay jsonb;
  v_session public.table_sessions;
  v_ids uuid[];
  v_found integer;
  v_bad record;
  v_bill_id uuid := gen_random_uuid();
  v_bill_no bigint;
  v_live_orders uuid[];
  v_subtotal numeric;
  v_tot record;
  v_header jsonb;
  v_label text;
  v_bd date;
begin
  select restaurant_id into v_rid from public.table_sessions where id = p_session_id;
  if not found then perform app.raise_error('SESSION_NOT_FOUND'); end if;
  perform app.require_role(v_rid, '{waiter}');
  v_replay := app.idempotency_begin(p_idempotency_key, 'create_bill', v_rid);
  if v_replay is not null then return v_replay; end if;

  select * into v_session from public.table_sessions where id = p_session_id for update;
  if v_session.status <> 'open' then perform app.raise_error('SESSION_NOT_OPEN'); end if;

  select array_agg(distinct x) into v_ids from unnest(coalesce(p_order_ids, '{}')) x where x is not null;
  if v_ids is null or array_length(v_ids, 1) = 0 then perform app.raise_error('BILL_EMPTY'); end if;
  if array_length(v_ids, 1) > 50 then perform app.raise_error('VALIDATION_FAILED', '{"field":"order_ids"}'); end if;

  perform 1 from public.orders where id = any (v_ids) order by id for update;
  select count(*) into v_found from public.orders where id = any (v_ids) and session_id = p_session_id;
  if v_found <> array_length(v_ids, 1) then perform app.raise_error('ORDERS_NOT_IN_SESSION'); end if;
  select * into v_bad from public.orders where id = any (v_ids) and bill_id is not null limit 1;
  if found then perform app.raise_error('ORDER_ALREADY_BILLED', jsonb_build_object('bill_id', v_bad.bill_id)); end if;
  if exists (select 1 from public.orders where id = any (v_ids) and status = 'cancelled') then
    perform app.raise_error('ORDER_CANCELLED');
  end if;
  perform 1 from public.order_items where order_id = any (v_ids) order by id for update;

  -- Adjustments are recorded against the bill id generated above (FK is deferred to commit).
  perform app.apply_adjustments(v_rid, v_ids, coalesce(p_adjustments, '[]'::jsonb), p_approval_grant_id, 'billing', v_bill_id);

  select array_agg(id order by created_at) into v_live_orders
    from public.orders where id = any (v_ids) and status <> 'cancelled';
  if v_live_orders is null then perform app.raise_error('BILL_EMPTY'); end if;

  -- Totals are computed on the server from snapshots (FR-BILL-09), before the immutable bill row is written.
  select coalesce(sum(oi.unit_price * oi.quantity), 0) into v_subtotal
    from public.order_items oi where oi.order_id = any (v_live_orders);
  select * into v_tot from app.compute_bill_totals(v_rid, v_subtotal);

  v_bd := app.current_business_date(v_rid);
  select t.label into v_label from public.restaurant_tables t where t.id = v_session.table_id;
  select jsonb_build_object(
           'name', coalesce(nullif(s.display_name_en, ''), r.name), 'name_bn', s.display_name_bn,
           'legal_name', r.name, 'address', r.address, 'contact_phone', r.contact_phone,
           'logo_path', s.logo_path, 'footer_bn', s.receipt_footer_bn, 'footer_en', s.receipt_footer_en)
    into v_header
    from public.restaurants r join public.restaurant_settings s on s.restaurant_id = r.id where r.id = v_rid;

  v_bill_no := app.next_counter(v_rid, 'bill_no', '1970-01-01');
  insert into public.bills (
    id, restaurant_id, bill_no, source, session_id, table_id, table_label_snapshot, header_snapshot,
    subtotal, vat_percent, vat_amount, service_charge_percent, service_charge_amount, rounding_adjustment,
    total_amount, paid_amount, written_off_amount, due_amount, status, business_date, created_by)
  values (
    v_bill_id, v_rid, v_bill_no, 'table', v_session.id, v_session.table_id, v_label, v_header,
    v_subtotal, v_tot.vat_percent, v_tot.vat_amount, v_tot.service_charge_percent, v_tot.service_charge_amount,
    v_tot.rounding_adjustment, v_tot.total_amount, 0, 0, v_tot.total_amount, 'open', v_bd, v_actor);

  insert into public.bill_items (restaurant_id, bill_id, order_id, order_item_id, menu_item_id, item_name_bn,
                                 item_name_en, unit_price, ordered_quantity, billed_quantity, customizations, note, sort_order)
  select v_rid, v_bill_id, oi.order_id, oi.id, oi.menu_item_id, oi.item_name_bn, oi.item_name_en, oi.unit_price,
         oi.ordered_quantity, oi.quantity, oi.customizations, oi.note,
         (row_number() over (order by o.created_at, oi.sort_order, oi.created_at))::smallint
    from public.order_items oi join public.orders o on o.id = oi.order_id
   where oi.order_id = any (v_live_orders);

  update public.orders set bill_id = v_bill_id where id = any (v_live_orders);

  return app.idempotency_finish(p_idempotency_key, jsonb_build_object(
    'bill_id', v_bill_id, 'bill_no', v_bill_no, 'total_amount', v_tot.total_amount, 'status', 'open',
    'session_id', v_session.id));
end $$;

-- ───────────── void_bill: only open bills without payments ─────────────
create or replace function public.void_bill(p_bill_id uuid, p_reason text, p_idempotency_key uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor uuid := (select auth.uid());
  v_rid uuid;
  v_role public.membership_role;
  v_replay jsonb;
  v_b public.bills;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  select restaurant_id into v_rid from public.bills where id = p_bill_id;
  if not found then perform app.raise_error('BILL_NOT_FOUND'); end if;
  v_role := app.require_role(v_rid, '{waiter,owner}');
  v_replay := app.idempotency_begin(p_idempotency_key, 'void_bill', v_rid);
  if v_replay is not null then return v_replay; end if;
  if char_length(v_reason) < 3 or char_length(v_reason) > 200 then perform app.raise_error('REASON_REQUIRED'); end if;

  select * into v_b from public.bills where id = p_bill_id for update;
  if v_b.status <> 'open' then perform app.raise_error('BILL_NOT_OPEN', jsonb_build_object('status', v_b.status)); end if;
  if v_b.paid_amount > 0 then perform app.raise_error('BILL_HAS_PAYMENTS'); end if;
  if v_role = 'waiter' and (v_b.source <> 'table' or v_b.business_date < app.current_business_date(v_rid) - 1) then
    perform app.raise_error('FORBIDDEN');
  end if;

  update public.bills set status = 'void', voided_at = now(), voided_by = v_actor, void_reason = v_reason
   where id = p_bill_id;
  update public.orders set bill_id = null where bill_id = p_bill_id;
  perform app.notify_role(v_rid, '{owner}', 'bill_voided', null, p_bill_id,
    jsonb_build_object('bill_no', v_b.bill_no, 'total_amount', v_b.total_amount, 'reason', v_reason,
                       'voided_by_name', app.user_name(v_actor), 'table_label', v_b.table_label_snapshot));
  perform app.audit('bill.void', v_rid, 'tenant', 'bills', p_bill_id,
    jsonb_build_object('status', v_b.status), jsonb_build_object('status', 'void'),
    jsonb_build_object('reason', v_reason, 'bill_no', v_b.bill_no, 'total_amount', v_b.total_amount));
  return app.idempotency_finish(p_idempotency_key, jsonb_build_object('bill_id', p_bill_id, 'status', 'void'));
end $$;

-- ───────────── settle_bill ─────────────
create or replace function public.settle_bill(
  p_bill_id uuid, p_payments jsonb, p_due jsonb, p_idempotency_key uuid
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_rid uuid;
  v_role public.membership_role;
  v_replay jsonb;
  v_b public.bills;
  v_session_status public.table_session_status;
begin
  select restaurant_id into v_rid from public.bills where id = p_bill_id;
  if not found then perform app.raise_error('BILL_NOT_FOUND'); end if;
  v_role := app.require_role(v_rid, '{waiter,owner}');
  v_replay := app.idempotency_begin(p_idempotency_key, 'settle_bill', v_rid);
  if v_replay is not null then return v_replay; end if;

  select * into v_b from public.bills where id = p_bill_id for update;
  if v_role = 'waiter' then
    select s.status into v_session_status from public.table_sessions s where s.id = v_b.session_id;
    if v_b.source <> 'table' or v_session_status is distinct from 'open'
       or v_b.business_date < app.current_business_date(v_rid) - 1 then
      perform app.raise_error('FORBIDDEN');
    end if;
  end if;
  return app.idempotency_finish(p_idempotency_key, app.apply_settlement(p_bill_id, p_payments, p_due));
end $$;

-- ───────────── collect_due_payment ─────────────
-- Owner: any due. Waiter (D-45): only dues of table bills whose session is still open, so a second waiter can
-- take the remaining money before the customer leaves. After the table is closed, dues are owner-only (D-44).
create or replace function public.collect_due_payment(
  p_due_id uuid, p_amount numeric, p_method public.payment_method, p_reference text, p_idempotency_key uuid,
  p_amount_tendered numeric default null
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor uuid := (select auth.uid());
  v_rid uuid;
  v_bill_id uuid;
  v_role public.membership_role;
  v_replay jsonb;
  v_b public.bills;
  v_d public.due_records;
  v_pid uuid;
  v_status public.bill_status;
  v_session_status public.table_session_status;
  v_ref text := nullif(btrim(coalesce(p_reference, '')), '');
begin
  select restaurant_id, bill_id into v_rid, v_bill_id from public.due_records where id = p_due_id;
  if not found then perform app.raise_error('DUE_NOT_FOUND'); end if;
  v_role := app.require_role(v_rid, '{owner,waiter}');
  v_replay := app.idempotency_begin(p_idempotency_key, 'collect_due_payment', v_rid);
  if v_replay is not null then return v_replay; end if;

  select * into v_b from public.bills where id = v_bill_id for update;          -- lock order: bills → due_records
  select * into v_d from public.due_records where id = p_due_id for update;
  if v_role = 'waiter' then
    select s.status into v_session_status from public.table_sessions s where s.id = v_b.session_id;
    if v_b.source <> 'table' or v_session_status is distinct from 'open' then
      perform app.raise_error('FORBIDDEN');
    end if;
  end if;
  if v_d.status <> 'open' then perform app.raise_error('DUE_NOT_OPEN'); end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    perform app.raise_error('VALIDATION_FAILED', '{"field":"amount"}');
  end if;
  if p_method is null then perform app.raise_error('VALIDATION_FAILED', '{"field":"method"}'); end if;
  if p_amount > v_d.outstanding_amount or p_amount > v_b.due_amount then
    perform app.raise_error('PAYMENT_EXCEEDS_DUE', jsonb_build_object('due_amount', v_d.outstanding_amount));
  end if;
  if p_amount_tendered is not null and (p_amount_tendered < p_amount or p_amount_tendered <> round(p_amount_tendered, 2)) then
    perform app.raise_error('VALIDATION_FAILED', '{"field":"amount_tendered"}');
  end if;
  if char_length(coalesce(v_ref, '')) > 40 then perform app.raise_error('VALIDATION_FAILED', '{"field":"reference"}'); end if;

  insert into public.payments (restaurant_id, bill_id, kind, amount, method, amount_tendered, change_given, reference,
                               remaining_due_after, collected_by, business_date)
  values (v_rid, v_bill_id, 'due_collection', p_amount, p_method, p_amount_tendered,
          case when p_amount_tendered is not null then p_amount_tendered - p_amount end, v_ref,
          v_d.outstanding_amount - p_amount, v_actor, app.current_business_date(v_rid))
  returning id into v_pid;

  update public.due_records
     set outstanding_amount = outstanding_amount - p_amount,
         status = case when outstanding_amount - p_amount = 0 then 'settled' else 'open' end::public.due_status,
         settled_at = case when outstanding_amount - p_amount = 0 then now() else settled_at end
   where id = p_due_id;
  update public.bills set paid_amount = paid_amount + p_amount, due_amount = due_amount - p_amount where id = v_bill_id;
  v_status := app.recompute_bill_status(v_bill_id);

  return app.idempotency_finish(p_idempotency_key, jsonb_build_object(
    'payment_id', v_pid, 'bill_id', v_bill_id, 'bill_status', v_status,
    'due_status', case when v_d.outstanding_amount - p_amount = 0 then 'settled' else 'open' end,
    'outstanding_amount', v_d.outstanding_amount - p_amount));
end $$;

-- ───────────── write_off_due (owner) ─────────────
create or replace function public.write_off_due(p_due_id uuid, p_reason text, p_idempotency_key uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor uuid := (select auth.uid());
  v_rid uuid;
  v_bill_id uuid;
  v_replay jsonb;
  v_d public.due_records;
  v_status public.bill_status;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  select restaurant_id, bill_id into v_rid, v_bill_id from public.due_records where id = p_due_id;
  if not found then perform app.raise_error('DUE_NOT_FOUND'); end if;
  perform app.require_role(v_rid, '{owner}');
  v_replay := app.idempotency_begin(p_idempotency_key, 'write_off_due', v_rid);
  if v_replay is not null then return v_replay; end if;
  if char_length(v_reason) < 3 or char_length(v_reason) > 200 then perform app.raise_error('REASON_REQUIRED'); end if;

  perform 1 from public.bills where id = v_bill_id for update;
  select * into v_d from public.due_records where id = p_due_id for update;
  if v_d.status <> 'open' then perform app.raise_error('DUE_NOT_OPEN'); end if;

  update public.bills
     set written_off_amount = written_off_amount + v_d.outstanding_amount,
         due_amount = due_amount - v_d.outstanding_amount
   where id = v_bill_id;
  update public.due_records
     set written_off_amount = written_off_amount + v_d.outstanding_amount, outstanding_amount = 0,
         status = 'written_off', written_off_at = now(), written_off_by = v_actor, write_off_reason = v_reason
   where id = p_due_id;
  v_status := app.recompute_bill_status(v_bill_id);
  perform app.audit('due.write_off', v_rid, 'tenant', 'due_records', p_due_id,
    jsonb_build_object('outstanding_amount', v_d.outstanding_amount), jsonb_build_object('outstanding_amount', 0),
    jsonb_build_object('reason', v_reason, 'amount', v_d.outstanding_amount, 'bill_id', v_bill_id));
  return app.idempotency_finish(p_idempotency_key, jsonb_build_object(
    'due_id', p_due_id, 'status', 'written_off', 'bill_status', v_status, 'amount', v_d.outstanding_amount));
end $$;

-- ───────────── void_payment (owner) ─────────────
create or replace function public.void_payment(p_payment_id uuid, p_reason text, p_idempotency_key uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor uuid := (select auth.uid());
  v_rid uuid;
  v_bill_id uuid;
  v_replay jsonb;
  v_b public.bills;
  v_d public.due_records;
  v_p public.payments;
  v_status public.bill_status;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  select restaurant_id, bill_id into v_rid, v_bill_id from public.payments where id = p_payment_id;
  if not found then perform app.raise_error('PAYMENT_NOT_FOUND'); end if;
  perform app.require_role(v_rid, '{owner}');
  v_replay := app.idempotency_begin(p_idempotency_key, 'void_payment', v_rid);
  if v_replay is not null then return v_replay; end if;
  if char_length(v_reason) < 3 or char_length(v_reason) > 200 then perform app.raise_error('REASON_REQUIRED'); end if;

  select * into v_b from public.bills where id = v_bill_id for update;            -- bills → due_records → payments
  select * into v_d from public.due_records where bill_id = v_bill_id for update;
  select * into v_p from public.payments where id = p_payment_id for update;
  if v_p.status <> 'valid' then perform app.raise_error('PAYMENT_ALREADY_VOID'); end if;

  update public.payments set status = 'void', voided_at = now(), voided_by = v_actor, void_reason = v_reason
   where id = p_payment_id;
  if v_d.id is not null then
    update public.due_records
       set outstanding_amount = outstanding_amount + v_p.amount, status = 'open', settled_at = null
     where id = v_d.id;
    update public.bills set paid_amount = paid_amount - v_p.amount, due_amount = due_amount + v_p.amount
     where id = v_bill_id;
  else
    -- No due record: the bill returns to "open" so it can be settled again correctly.
    update public.bills set paid_amount = paid_amount - v_p.amount, due_amount = due_amount + v_p.amount,
           settled_at = null, settled_by = null
     where id = v_bill_id;
  end if;
  v_status := app.recompute_bill_status(v_bill_id);
  perform app.audit('payment.void', v_rid, 'tenant', 'payments', p_payment_id,
    jsonb_build_object('status', 'valid'), jsonb_build_object('status', 'void'),
    jsonb_build_object('reason', v_reason, 'amount', v_p.amount, 'method', v_p.method, 'bill_id', v_bill_id,
                       'bill_no', v_b.bill_no, 'collected_by', v_p.collected_by));
  return app.idempotency_finish(p_idempotency_key, jsonb_build_object(
    'payment_id', p_payment_id, 'bill_id', v_bill_id, 'bill_status', v_status,
    'due_amount', (select due_amount from public.bills where id = v_bill_id)));
end $$;

-- ───────────── close_table_session ("টেবিল খালি / TABLE IS EMPTY NOW") ─────────────
create or replace function public.close_table_session(p_session_id uuid, p_idempotency_key uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_actor uuid := (select auth.uid());
  v_rid uuid;
  v_table_id uuid;
  v_replay jsonb;
  v_s public.table_sessions;
  v_guard jsonb;
  v_blocker jsonb;
  v_due numeric;
begin
  select restaurant_id, table_id into v_rid, v_table_id from public.table_sessions where id = p_session_id;
  if not found then perform app.raise_error('SESSION_NOT_FOUND'); end if;
  perform app.require_role(v_rid, '{waiter,owner}');
  v_replay := app.idempotency_begin(p_idempotency_key, 'close_table_session', v_rid);
  if v_replay is not null then return v_replay; end if;

  perform 1 from public.restaurant_tables where id = v_table_id for update;      -- tables → sessions
  select * into v_s from public.table_sessions where id = p_session_id for update;
  if v_s.status <> 'open' then perform app.raise_error('SESSION_NOT_OPEN'); end if;

  v_guard := app.session_close_guard(p_session_id);
  if not (v_guard ->> 'can_close')::boolean then
    v_blocker := v_guard -> 'blockers' -> 0;
    perform app.raise_error(v_blocker ->> 'code', v_blocker);
  end if;

  update public.table_sessions set status = 'closed', closed_at = now(), closed_by = v_actor where id = p_session_id;
  select coalesce(sum(due_amount), 0) into v_due from public.bills
   where session_id = p_session_id and status in ('due', 'partially_paid');
  return app.idempotency_finish(p_idempotency_key, jsonb_build_object(
    'session_id', p_session_id, 'table_id', v_table_id, 'closed_at', now(), 'outstanding_due', v_due));
end $$;
