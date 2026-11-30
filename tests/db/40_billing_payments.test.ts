import { beforeAll, describe, expect, it } from 'vitest';
import { expectCode, fullFixture, json, placeOrder, query, rpc, sql, uuid, withTriggersDisabled } from './support/db';

let f: Awaited<ReturnType<typeof fullFixture>>;
beforeAll(async () => {
  f = await fullFixture();
});

const createBill = (who: any, sessionId: string, orderIds: string[], adjustments: unknown[] | null = null, grant: string | null = null, key = uuid()) =>
  rpc(who, 'create_bill', { p_session_id: sessionId, p_order_ids: orderIds, p_adjustments: json(adjustments), p_approval_grant_id: grant, p_idempotency_key: key });
const settle = (who: any, billId: string, payments: unknown[], due: unknown = null, key = uuid()) =>
  rpc(who, 'settle_bill', { p_bill_id: billId, p_payments: json(payments), p_due: json(due), p_idempotency_key: key });
const closeTable = (who: any, sessionId: string, key = uuid()) => rpc(who, 'close_table_session', { p_session_id: sessionId, p_idempotency_key: key });
async function serve(orderId: string, waiter = f.waiter1) {
  await rpc(f.chef, 'start_order_preparation', { p_order_id: orderId });
  await rpc(f.chef, 'mark_order_ready', { p_order_id: orderId });
  await rpc(waiter, 'mark_order_picked_up', { p_order_id: orderId });
}

describe('bill generation with adjustments (water-bottle scenario)', () => {
  it('ordered 2, consumed 1: original preserved, adjustment logged, bill shows 2 → 1', async () => {
    const o1 = await placeOrder(f.waiter1, f.r, f.tables['01'], [{ id: f.menu.items.burger.id, qty: 2 }]);
    const o2 = await placeOrder(f.waiter2, f.r, f.tables['01'], [{ id: f.menu.items.water.id, qty: 2 }]);
    const [water] = await sql(`select id from public.order_items where order_id = $1`, [o2.order_id]);
    // Order still "new" → before_kitchen adjustment with reason, no PIN needed.
    const bill = await createBill(f.waiter1, o1.session_id, [o1.order_id, o2.order_id],
      [{ order_item_id: water.id, new_quantity: 1, reason: 'not_consumed' }]);
    expect(Number(bill.total_amount)).toBe(520);   // 2×250 + 1×20

    const lines = await sql(`select item_name_en, ordered_quantity, billed_quantity, line_total from public.bill_items where bill_id = $1 order by sort_order`, [bill.bill_id]);
    expect(lines).toEqual([
      { item_name_en: 'burger', ordered_quantity: 2, billed_quantity: 2, line_total: '500.00' },
      { item_name_en: 'water', ordered_quantity: 2, billed_quantity: 1, line_total: '20.00' },
    ]);
    const [adj] = await sql(`select previous_quantity, new_quantity, reason, adjusted_by, bill_id, context, stage from public.order_item_adjustments where order_item_id = $1`, [water.id]);
    expect(adj).toEqual({ previous_quantity: 2, new_quantity: 1, reason: 'not_consumed', adjusted_by: f.waiter1.id, bill_id: bill.bill_id, context: 'billing', stage: 'before_kitchen' });
    const [orig] = await sql(`select ordered_quantity from public.order_items where id = $1`, [water.id]);
    expect(orig.ordered_quantity).toBe(2);

    const detail = await rpc(f.r.owner, 'get_bill_detail', { p_bill_id: bill.bill_id });
    expect(Number(detail.original_total)).toBe(540);
    expect(detail.orders.map((o: any) => o.created_by_name).sort()).toEqual(['Karim', 'Rahim']);
    expect(detail.adjustments[0]).toMatchObject({ previous_quantity: 2, new_quantity: 1, adjusted_by_name: 'Rahim' });
    expect(detail.bill.header_snapshot.address).toBe('Road 10, Mirpur 1, Dhaka');
    expect(detail.bill.table_label_snapshot).toBe('01');

    await expectCode(createBill(f.waiter2, o1.session_id, [o1.order_id]), 'ORDER_ALREADY_BILLED');
    await expectCode(createBill(f.r.owner, o1.session_id, [o1.order_id]), 'FORBIDDEN');

    // Fully paid with split methods (cash with change helper + bKash)
    const res = await settle(f.waiter1, bill.bill_id, [
      { amount: 300, method: 'cash', amount_tendered: 500 },
      { amount: 220, method: 'bkash', reference: 'TRX123' },
    ]);
    expect(res).toMatchObject({ status: 'paid', due_amount: 0 });
    const pays = await sql(`select amount, method, change_given, remaining_due_after, collected_by from public.payments where bill_id = $1 order by collected_at, amount desc`, [bill.bill_id]);
    expect(pays.map((p: any) => [p.amount, p.method, p.change_given, p.remaining_due_after])).toEqual([
      ['300.00', 'cash', '200.00', '220.00'], ['220.00', 'bkash', null, '0.00'],
    ]);
    await expectCode(settle(f.waiter2, bill.bill_id, [{ amount: 1, method: 'cash' }]), 'BILL_NOT_OPEN');
  });

  it('VAT and service charge are computed server-side and rounded to the taka when enabled', async () => {
    await query(f.r.owner, `update public.restaurant_settings set vat_percent = 7.5, service_charge_percent = 5 where restaurant_id = $1`, [f.r.id]);
    const o = await placeOrder(f.waiter1, f.r, f.tables['02'], [{ id: f.menu.items.momo.id, qty: 1 }, { id: f.menu.items.water.id, qty: 1 }]);
    const bill = await createBill(f.waiter1, o.session_id, [o.order_id]);
    const [b] = await sql(`select subtotal, vat_amount, service_charge_amount, rounding_adjustment, total_amount from public.bills where id = $1`, [bill.bill_id]);
    // 200 + 15.00 + 10.00 = 225.00
    expect(b).toEqual({ subtotal: '200.00', vat_amount: '15.00', service_charge_amount: '10.00', rounding_adjustment: '0.00', total_amount: '225.00' });
    await query(f.r.owner, `update public.restaurant_settings set vat_percent = 0, service_charge_percent = 0 where restaurant_id = $1`, [f.r.id]);
    await rpc(f.waiter1, 'void_bill', { p_bill_id: bill.bill_id, p_reason: 'wrong bill', p_idempotency_key: uuid() });
    const [ord] = await sql(`select bill_id from public.orders where id = $1`, [o.order_id]);
    expect(ord.bill_id).toBeNull();                       // orders return to unbilled
    const n = await query(f.r.owner, `select type from public.notifications where bill_id = $1`, [bill.bill_id]);
    expect(n.map((x: any) => x.type)).toContain('bill_voided');
  });
});

describe('settlement, dues and table closure', () => {
  it('partial payment creates a documented due; a second waiter collects the rest while the table is open (D-45)', async () => {
    const o = await placeOrder(f.waiter1, f.r, f.tables['03'], [{ id: f.menu.items.burger.id, qty: 4 }]);   // 1000
    const bill = await createBill(f.waiter1, o.session_id, [o.order_id]);
    await expectCode(settle(f.waiter1, bill.bill_id, [{ amount: 1200, method: 'cash' }]), 'PAYMENT_EXCEEDS_DUE');
    await expectCode(settle(f.waiter1, bill.bill_id, [{ amount: 600, method: 'cash' }]), 'DUE_REASON_REQUIRED');
    await expectCode(settle(f.waiter1, bill.bill_id, [{ amount: 1000, method: 'cash' }], { reason: 'none' }), 'DUE_NOT_ALLOWED');
    const res = await settle(f.waiter1, bill.bill_id, [{ amount: 600, method: 'cash' }],
      { reason: 'Will pay later', customer_name: 'Mr. Hasan', customer_phone: '01712345678' });
    expect(res).toMatchObject({ status: 'partially_paid', due_amount: 400 });
    const [due] = await sql(`select id, original_amount, outstanding_amount, customer_phone, status from public.due_records where bill_id = $1`, [bill.bill_id]);
    expect(due).toMatchObject({ original_amount: '400.00', outstanding_amount: '400.00', customer_phone: '+8801712345678', status: 'open' });
    const owners = await query(f.r.owner, `select payload from public.notifications where bill_id = $1 and type = 'due_created'`, [bill.bill_id]);
    expect(owners[0].payload.amount).toBe(400);

    const col = await rpc(f.waiter2, 'collect_due_payment', { p_due_id: due.id, p_amount: 400, p_method: 'nagad', p_reference: null, p_idempotency_key: uuid() });
    expect(col).toMatchObject({ bill_status: 'paid', due_status: 'settled' });
    const collectors = await sql(`select collected_by, amount from public.payments where bill_id = $1 order by collected_at`, [bill.bill_id]);
    expect(collectors.map((c: any) => c.collected_by)).toEqual([f.waiter1.id, f.waiter2.id]);   // each collector attributed

    await serve(o.order_id);
    const closed = await closeTable(f.waiter2, o.session_id);
    expect(closed.outstanding_due).toBe(0);
  });

  it('close guards: unbilled → open bill → kitchen; documented dues may remain; next guest gets a new session', async () => {
    const o = await placeOrder(f.waiter1, f.r, f.tables['02'], [{ id: f.menu.items.coffee.id, qty: 2 }]);
    const sessionId = o.session_id;
    await expectCode(closeTable(f.waiter1, sessionId), 'SESSION_HAS_UNBILLED_ORDERS');
    const unbilled = (await sql(`select id from public.orders where session_id = $1 and bill_id is null and status <> 'cancelled'`, [sessionId])).map((r: any) => r.id);
    const bill = await createBill(f.waiter1, sessionId, unbilled);
    await expectCode(closeTable(f.waiter1, sessionId), 'SESSION_HAS_OPEN_BILLS');
    const guard = (await rpc(f.waiter1, 'get_session_detail', { p_session_id: sessionId })).close_guard;
    expect(guard.can_close).toBe(false);

    const total = Number(bill.total_amount);
    await settle(f.waiter1, bill.bill_id, [], { reason: 'Regular customer', customer_name: 'Rafiq' });   // pure due
    const [b] = await sql(`select status, due_amount, paid_amount from public.bills where id = $1`, [bill.bill_id]);
    expect(b).toEqual({ status: 'due', due_amount: total.toFixed(2), paid_amount: '0.00' });
    await expectCode(closeTable(f.waiter1, sessionId), 'SESSION_HAS_KITCHEN_ORDERS');

    for (const id of unbilled) {
      const [st] = await sql(`select status from public.orders where id = $1`, [id]);
      if (st.status === 'new') await serve(id);
      else if (st.status === 'preparing') { await rpc(f.chef, 'mark_order_ready', { p_order_id: id }); await rpc(f.waiter1, 'mark_order_picked_up', { p_order_id: id }); }
      else if (st.status === 'ready') await rpc(f.waiter1, 'mark_order_picked_up', { p_order_id: id });
    }
    const key = uuid();
    const res = await closeTable(f.waiter1, sessionId, key);
    expect(res.outstanding_due).toBe(total);
    expect((await closeTable(f.waiter1, sessionId, key)).replayed).toBe(true);
    const [s] = await sql(`select status, closed_by from public.table_sessions where id = $1`, [sessionId]);
    expect(s).toEqual({ status: 'closed', closed_by: f.waiter1.id });

    // waiters can no longer collect this due (owner only after closing, D-44)
    const [due] = await sql(`select id from public.due_records where bill_id = $1`, [bill.bill_id]);
    await expectCode(rpc(f.waiter1, 'collect_due_payment', { p_due_id: due.id, p_amount: 10, p_method: 'cash', p_reference: null, p_idempotency_key: uuid() }), 'FORBIDDEN');
    const part = await rpc(f.r.owner, 'collect_due_payment', { p_due_id: due.id, p_amount: 100, p_method: 'cash', p_reference: null, p_idempotency_key: uuid() });
    expect(part).toMatchObject({ bill_status: 'partially_paid', due_status: 'open' });
    const wo = await rpc(f.r.owner, 'write_off_due', { p_due_id: due.id, p_reason: 'Customer moved away', p_idempotency_key: uuid() });
    expect(wo).toMatchObject({ status: 'written_off', bill_status: 'written_off' });
    const [b2] = await sql(`select total_amount, paid_amount, written_off_amount, due_amount from public.bills where id = $1`, [bill.bill_id]);
    expect(Number(b2.paid_amount) + Number(b2.written_off_amount)).toBe(total);
    expect(b2.due_amount).toBe('0.00');

    const next = await placeOrder(f.waiter2, f.r, f.tables['02'], [{ id: f.menu.items.water.id, qty: 1 }]);
    expect(next.new_session).toBe(true);
    expect(next.session_id).not.toBe(sessionId);
  });

  it('retries never duplicate payments; concurrent settlements → exactly one succeeds', async () => {
    const o = await placeOrder(f.waiter1, f.r, f.tables['01'], [{ id: f.menu.items.momo.id, qty: 1 }]);
    const bill = await createBill(f.waiter1, o.session_id, [o.order_id]);
    const key = uuid();
    const [a, b] = await Promise.all([
      settle(f.waiter1, bill.bill_id, [{ amount: 180, method: 'cash' }], null, key),
      settle(f.waiter1, bill.bill_id, [{ amount: 180, method: 'cash' }], null, key),
    ]);
    expect(a.payment_ids).toEqual(b.payment_ids);
    const [c] = await sql(`select count(*)::int as n from public.payments where bill_id = $1`, [bill.bill_id]);
    expect(c.n).toBe(1);

    const o2 = await placeOrder(f.waiter1, f.r, f.tables['01'], [{ id: f.menu.items.water.id, qty: 1 }]);
    const bill2 = await createBill(f.waiter1, o2.session_id, [o2.order_id]);
    const results = await Promise.allSettled([
      settle(f.waiter1, bill2.bill_id, [{ amount: 20, method: 'cash' }]),
      settle(f.waiter2, bill2.bill_id, [{ amount: 20, method: 'bkash' }]),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect((results.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason.message).toBe('BILL_NOT_OPEN');
  });

  it('owner voids a payment: fully paid bill without a due returns to open; voids are never deletes', async () => {
    const o = await placeOrder(f.waiter1, f.r, f.tables['03'], [{ id: f.menu.items.coffee.id, qty: 1 }]);
    const bill = await createBill(f.waiter1, o.session_id, [o.order_id]);
    const s = await settle(f.waiter1, bill.bill_id, [{ amount: 120, method: 'card' }]);
    await expectCode(rpc(f.waiter1, 'void_payment', { p_payment_id: s.payment_ids[0], p_reason: 'mistake', p_idempotency_key: uuid() }), 'FORBIDDEN');
    await expectCode(rpc(f.waiter1, 'void_bill', { p_bill_id: bill.bill_id, p_reason: 'mistake', p_idempotency_key: uuid() }), 'BILL_NOT_OPEN');
    const v = await rpc(f.r.owner, 'void_payment', { p_payment_id: s.payment_ids[0], p_reason: 'Entered card, was cash', p_idempotency_key: uuid() });
    expect(v.bill_status).toBe('open');
    await expectCode(rpc(f.r.owner, 'void_payment', { p_payment_id: s.payment_ids[0], p_reason: 'again', p_idempotency_key: uuid() }), 'PAYMENT_ALREADY_VOID');
    await settle(f.r.owner, bill.bill_id, [{ amount: 120, method: 'cash' }]);       // owner collects at the counter (D-24)
    const pays = await sql(`select status, method from public.payments where bill_id = $1 order by collected_at`, [bill.bill_id]);
    expect(pays).toEqual([{ status: 'void', method: 'card' }, { status: 'valid', method: 'cash' }]);
    await expectCode(sql(`delete from public.payments where bill_id = $1`, [bill.bill_id]), 'HISTORY_IS_IMMUTABLE');
    await expectCode(sql(`update public.payments set amount = 1 where bill_id = $1`, [bill.bill_id]), 'IMMUTABLE_FIELD');
  });

  it('a bill with payments cannot be voided; waiters cannot write financial tables directly', async () => {
    await expectCode(query(f.waiter1, `insert into public.payments (restaurant_id, bill_id, kind, amount, method, remaining_due_after, collected_by, business_date) values ($1, $1, 'settlement', 1, 'cash', 0, $2, now())`, [f.r.id, f.waiter1.id]),
      'permission denied for table payments');
    await expectCode(query(f.waiter1, `update public.bills set paid_amount = 0 where restaurant_id = $1`, [f.r.id]), 'permission denied for table bills');
  });
});

describe('waiter financial read window (D-34)', () => {
  it('waiters cannot read bills/payments older than the previous business day; owners can', async () => {
    const o = await placeOrder(f.waiter1, f.r, f.tables['01'], [{ id: f.menu.items.water.id, qty: 1 }]);
    const bill = await createBill(f.waiter1, o.session_id, [o.order_id]);
    const s = await settle(f.waiter1, bill.bill_id, [{ amount: 20, method: 'cash' }]);
    await withTriggersDisabled(async (c) => {   // fixture surgery only: bypass immutability triggers
      await c.query(`update public.bills set business_date = business_date - 5 where id = $1`, [bill.bill_id]);
      await c.query(`update public.payments set business_date = business_date - 5 where id = $1`, [s.payment_ids[0]]);
    });
    expect(await query(f.waiter1, `select id from public.payments where id = $1`, [s.payment_ids[0]])).toEqual([]);
    expect(await query(f.waiter1, `select id from public.bills where id = $1`, [bill.bill_id])).toEqual([]);
    await expectCode(rpc(f.waiter1, 'get_bill_detail', { p_bill_id: bill.bill_id }), 'FORBIDDEN');
    expect(await query(f.r.owner, `select id from public.payments where id = $1`, [s.payment_ids[0]])).toHaveLength(1);
    expect(await query(f.chef, `select id from public.bills`)).toEqual([]);
  });
});
