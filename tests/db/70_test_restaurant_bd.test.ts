// Prompt 3 functional scenario: "Test Restaurant BD" with a platform admin, an owner, two waiters and a chef.
// Every workflow goes through the same RPCs / RLS paths the app uses. Totals are validated independently by
// re-deriving them from raw rows (never from the report functions themselves).
import { beforeAll, describe, expect, it } from 'vitest';
import {
  addStaff, addTables, createAuthUser, createPlatformAdmin, expectCode, json, placeOrder, provisionRestaurant, query, rpc, sql, uuid,
  withTriggersDisabled, type Restaurant, type TestUser,
} from './support/db';

let admin: TestUser;
let R: Restaurant;
let owner: TestUser;
let w1: TestUser & { membershipId: string };
let w2: TestUser & { membershipId: string };
let chef: TestUser & { membershipId: string };
let T: Record<string, string>;
const M: Record<string, string> = {};
const PRICES: Record<string, number> = { kacchi: 380, tehari: 220, roast: 180, borhani: 60, water: 20, firni: 80, polao: 120 };

const bill = (who: TestUser, sessionId: string, orderIds: string[], adjustments: unknown[] | null = null, key = uuid()) =>
  rpc(who, 'create_bill', { p_session_id: sessionId, p_order_ids: orderIds, p_adjustments: json(adjustments), p_approval_grant_id: null, p_idempotency_key: key });
const settle = (who: TestUser, billId: string, payments: unknown[], due: unknown = null, key = uuid()) =>
  rpc(who, 'settle_bill', { p_bill_id: billId, p_payments: json(payments), p_due: json(due), p_idempotency_key: key });
const itemsOf = async (orderId: string) => sql(`select id, item_name_en, quantity from public.order_items where order_id = $1 order by sort_order`, [orderId]);
async function serve(orderId: string, picker: TestUser = w1) {
  await rpc(chef, 'start_order_preparation', { p_order_id: orderId });
  await rpc(chef, 'mark_order_ready', { p_order_id: orderId });
  await rpc(picker, 'mark_order_picked_up', { p_order_id: orderId });
}
const n = (v: unknown) => Number(v);

beforeAll(async () => {
  admin = await createPlatformAdmin();
  R = await provisionRestaurant(admin, { name: 'Test Restaurant BD', monthlyFee: 2000 });
  owner = R.owner;
  w1 = await addStaff(R, 'waiter', 'Waiter 1 Rahim');
  w2 = await addStaff(R, 'waiter', 'Waiter 2 Karim');
  chef = await addStaff(R, 'chef', 'Chef Selim');
  T = await addTables(R, ['01', '02', '03', '04', '05', 'VIP-1']);
  const [cat] = await query(owner, `insert into public.menu_categories (restaurant_id, name_bn, name_en) values ($1, 'ভাত ও বিরিয়ানি', 'Rice & Biryani') returning id`, [R.id]);
  const names: Record<string, [string, string]> = {
    kacchi: ['কাচ্চি বিরিয়ানি', 'Kacchi Biryani'], tehari: ['বিফ তেহারি', 'Beef Tehari'], roast: ['চিকেন রোস্ট', 'Chicken Roast'],
    borhani: ['বোরহানি', 'Borhani'], water: ['পানির বোতল', 'Water Bottle'], firni: ['ফিরনি', 'Firni'], polao: ['সাদা পোলাও', 'Plain Polao'],
  };
  for (const [k, price] of Object.entries(PRICES)) {
    const [row] = await query(owner, `insert into public.menu_items (restaurant_id, category_id, name_bn, name_en, price) values ($1, $2, $3, $4, $5) returning id`,
      [R.id, cat.id, names[k][0], names[k][1], price]);
    M[k] = row.id;
  }
});

describe('Admin workflows', () => {
  it('created the restaurant and assigned the owner; edits legal info; owners cannot', async () => {
    const st = await rpc(admin, 'admin_restaurant_status', { p_restaurant_id: R.id });
    expect(st.restaurant.name).toBe('Test Restaurant BD');
    expect(st.owners[0].user_id).toBe(owner.id);
    const upd = await query(admin, `update public.restaurants set address = 'House 12, Road 5, Dhanmondi, Dhaka' where id = $1 returning address`, [R.id]);
    expect(upd[0].address).toContain('Dhanmondi');
    expect(await query(owner, `update public.restaurants set name = 'Hijacked' where id = $1 returning id`, [R.id])).toEqual([]);
    await expectCode(query(owner, `update public.restaurants set menu_code = 'abcdefg' where id = $1`, [R.id]), 'permission denied for table restaurants');
  });

  it('deactivates and restores the restaurant; unauthorized callers are rejected', async () => {
    for (const who of [owner, w1, chef]) {
      await expectCode(rpc(who, 'admin_set_restaurant_status', { p_restaurant_id: R.id, p_status: 'suspended', p_reason: 'x' }), 'FORBIDDEN');
      await expectCode(rpc(who, 'admin_platform_summary'), 'FORBIDDEN');
      await expectCode(rpc(who, 'admin_generate_subscription_records', { p_period_month: '2026-11-01', p_include_suspended: false }), 'FORBIDDEN');
    }
    await expectCode(rpc(owner, 'admin_provision_restaurant', { p_actor: owner.id, p_restaurant: json({}), p_owner_user_id: owner.id, p_owner_profile: json({}) }),
      'permission denied for function admin_provision_restaurant');
    await rpc(admin, 'admin_set_restaurant_status', { p_restaurant_id: R.id, p_status: 'suspended', p_reason: 'Fee unpaid' });
    await expectCode(rpc(w1, 'get_table_overview', { p_restaurant_id: R.id }), 'RESTAURANT_INACTIVE');
    expect((await rpc('anon', 'get_public_menu', { p_menu_code: R.menuCode })).status).toBe('unavailable');
    await rpc(admin, 'admin_set_restaurant_status', { p_restaurant_id: R.id, p_status: 'active', p_reason: 'Paid' });
    expect((await rpc(w1, 'get_table_overview', { p_restaurant_id: R.id })).length).toBe(6);
  });
});

describe('Owner workflows', () => {
  it('edits, deactivates/reactivates employees and resets a password', async () => {
    await rpc('service', 'apply_identity_update', { p_actor: owner.id, p_target: w2.id, p_restaurant_id: R.id, p_full_name: 'Waiter 2 Karim Uddin', p_phone: null, p_avatar_path: null, p_clear_avatar: false });
    await query(owner, `update public.restaurant_memberships set short_address = 'Mohammadpur' where id = $1`, [w2.membershipId]);
    const [p] = await sql(`select up.full_name, m.short_address from public.user_profiles up join public.restaurant_memberships m on m.user_id = up.id where m.id = $1`, [w2.membershipId]);
    expect(p).toEqual({ full_name: 'Waiter 2 Karim Uddin', short_address: 'Mohammadpur' });
    const temp = await addStaff(R, 'waiter', 'Temp Waiter');
    await rpc(owner, 'set_membership_status', { p_membership_id: temp.membershipId, p_status: 'inactive', p_reason: 'left' });
    await expectCode(rpc(temp, 'get_table_overview', { p_restaurant_id: R.id }), 'FORBIDDEN');
    await rpc(owner, 'set_membership_status', { p_membership_id: temp.membershipId, p_status: 'active', p_reason: 'rejoined' });
    await sql('insert into auth.sessions (id, user_id) values ($1, $2)', [temp.sessionId, temp.id]);   // a fresh login after reactivation
    expect((await rpc(temp, 'get_table_overview', { p_restaurant_id: R.id })).length).toBe(6);
    await rpc('service', 'finish_password_reset', { p_actor: owner.id, p_target: temp.id, p_restaurant_id: R.id, p_must_change: true });
    expect((await sql('select must_change_password from public.user_profiles where id = $1', [temp.id]))[0].must_change_password).toBe(true);
  });

  it('changes templates and tables', async () => {
    await query(owner, `update public.restaurant_settings set menu_template_key = 'bengali_heritage' where restaurant_id = $1`, [R.id]);
    expect((await rpc('anon', 'get_public_menu', { p_menu_code: R.menuCode })).template.key).toBe('bengali_heritage');
    const [t] = await query(owner, `insert into public.restaurant_tables (restaurant_id, label) values ($1, 'Roof-1') returning id`, [R.id]);
    await query(owner, `update public.restaurant_tables set label = 'Roof-01' where id = $1`, [t.id]);
    expect((await rpc(w2, 'get_table_overview', { p_restaurant_id: R.id })).map((x: any) => x.label)).toContain('Roof-01');
  });
});

describe('Multi-waiter on one table', () => {
  it('two waiters ordering at the same moment get two independent tickets in one dining session', async () => {
    const [o1, o2] = await Promise.all([
      placeOrder(w1, R, T['01'], [{ id: M.kacchi, qty: 2, keys: ['extra_spicy'] }, { id: M.borhani, qty: 2 }]),
      placeOrder(w2, R, T['01'], [{ id: M.roast, qty: 1, keys: ['less_salt'], note: 'well done' }]),
    ]);
    expect(o1.session_id).toBe(o2.session_id);
    expect(o1.order_id).not.toBe(o2.order_id);
    const board = await rpc(chef, 'get_kitchen_board', { p_restaurant_id: R.id });
    const tickets = board.orders.filter((o: any) => o.session_id === o1.session_id);
    expect(tickets).toHaveLength(2);
    expect(tickets.map((t: any) => t.created_by_name).sort()).toEqual(['Waiter 1 Rahim', 'Waiter 2 Karim Uddin']);
    const visibleToW2 = await rpc(w2, 'get_active_orders', { p_restaurant_id: R.id });
    expect(visibleToW2.orders.some((o: any) => o.id === o1.order_id && o.created_by_name === 'Waiter 1 Rahim')).toBe(true);

    // Chef → ready → all active waiters notified; waiter 2 picks up waiter 1's order.
    await rpc(chef, 'start_order_preparation', { p_order_id: o1.order_id });
    await rpc(chef, 'mark_order_ready', { p_order_id: o1.order_id });
    for (const w of [w1, w2]) {
      expect(await query(w, `select 1 from public.notifications where order_id = $1 and type = 'order_ready'`, [o1.order_id])).toHaveLength(1);
    }
    const pick = await rpc(w2, 'mark_order_picked_up', { p_order_id: o1.order_id });
    expect(pick.picked_up_by).toBe(w2.id);
    const [ord] = await sql(`select created_by, picked_up_by, status from public.orders where id = $1`, [o1.order_id]);
    expect(ord).toEqual({ created_by: w1.id, picked_up_by: w2.id, status: 'picked_up' });
    const resolved = await query(w1, `select resolved_at, payload from public.notifications where order_id = $1 and type = 'order_ready'`, [o1.order_id]);
    expect(resolved[0].resolved_at).not.toBeNull();
    expect(resolved[0].payload.picked_up_by_name).toBe('Waiter 2 Karim Uddin');
    await serve(o2.order_id, w1);

    // One bill for both orders keeps each order and creator separately identifiable.
    const b = await bill(w1, o1.session_id, [o1.order_id, o2.order_id]);
    expect(n(b.total_amount)).toBe(2 * 380 + 2 * 60 + 180);   // ৳1,060
    const detail = await rpc(owner, 'get_bill_detail', { p_bill_id: b.bill_id });
    expect(detail.orders.map((o: any) => [o.order_no, o.created_by_name])).toEqual(expect.arrayContaining([[o1.order_no, 'Waiter 1 Rahim'], [o2.order_no, 'Waiter 2 Karim Uddin']]));
    expect(new Set(detail.items.map((i: any) => i.order_id))).toEqual(new Set([o1.order_id, o2.order_id]));
    const creators = await sql(`select id, created_by from public.orders where id = any($1)`, [[o1.order_id, o2.order_id]]);
    expect(Object.fromEntries(creators.map((c: any) => [c.id, c.created_by]))).toEqual({ [o1.order_id]: w1.id, [o2.order_id]: w2.id });

    // Financial test 1 · fully paid (৳1,060; cash ৳1,500 given → ৳440 change)
    const s = await settle(w1, b.bill_id, [{ amount: 1060, method: 'cash', amount_tendered: 1500 }]);
    expect(s).toMatchObject({ status: 'paid', due_amount: 0 });
    expect((await sql(`select change_given from public.payments where bill_id = $1`, [b.bill_id]))[0].change_given).toBe('440.00');

    // Financial test 9 · a new order after the earlier bill was settled → new bill; close needs both settled.
    const o3 = await placeOrder(w2, R, T['01'], [{ id: M.firni, qty: 2 }]);
    expect(o3.session_id).toBe(o1.session_id);
    await expectCode(rpc(w1, 'close_table_session', { p_session_id: o1.session_id, p_idempotency_key: uuid() }), 'SESSION_HAS_UNBILLED_ORDERS');
    const b2 = await bill(w2, o3.session_id, [o3.order_id]);
    expect(n(b2.total_amount)).toBe(160);
    await settle(w2, b2.bill_id, [{ amount: 160, method: 'bkash', reference: 'BK7Q2X91' }]);
    await serve(o3.order_id, w2);
    const closed = await rpc(w2, 'close_table_session', { p_session_id: o1.session_id, p_idempotency_key: uuid() });
    expect(closed.outstanding_due).toBe(0);
    const [sess] = await sql(`select status, closed_by from public.table_sessions where id = $1`, [o1.session_id]);
    expect(sess).toEqual({ status: 'closed', closed_by: w2.id });
  });
});

describe('Financial scenarios (BDT)', () => {
  it('2 · partial payment, 4 · payments by different waiters, 6/7 · reduced and removed items with audit', async () => {
    const o = await placeOrder(w1, R, T['02'], [{ id: M.tehari, qty: 3 }, { id: M.water, qty: 3 }, { id: M.firni, qty: 1 }]);
    const items = await itemsOf(o.order_id);
    const water = items.find((i: any) => i.item_name_en === 'Water Bottle')!;
    const firni = items.find((i: any) => i.item_name_en === 'Firni')!;
    // Before the kitchen started: 3 water → 1 (not consumed), firni removed (customer cancelled).
    const b = await bill(w1, o.session_id, [o.order_id], [
      { order_item_id: water.id, new_quantity: 1, reason: 'not_consumed' },
      { order_item_id: firni.id, new_quantity: 0, reason: 'customer_cancelled' },
    ]);
    expect(n(b.total_amount)).toBe(3 * 220 + 20);   // ৳680
    const lines = await sql(`select item_name_en, ordered_quantity, billed_quantity, line_total from public.bill_items where bill_id = $1 order by sort_order`, [b.bill_id]);
    expect(lines).toEqual([
      { item_name_en: 'Beef Tehari', ordered_quantity: 3, billed_quantity: 3, line_total: '660.00' },
      { item_name_en: 'Water Bottle', ordered_quantity: 3, billed_quantity: 1, line_total: '20.00' },
      { item_name_en: 'Firni', ordered_quantity: 1, billed_quantity: 0, line_total: '0.00' },
    ]);
    const adj = await sql(`select reason, previous_quantity, new_quantity, adjusted_by, stage from public.order_item_adjustments where order_id = $1 order by previous_quantity desc`, [o.order_id]);
    expect(adj).toEqual([
      { reason: 'not_consumed', previous_quantity: 3, new_quantity: 1, adjusted_by: w1.id, stage: 'before_kitchen' },
      { reason: 'customer_cancelled', previous_quantity: 1, new_quantity: 0, adjusted_by: w1.id, stage: 'before_kitchen' },
    ]);
    // Original order data is preserved.
    expect((await itemsOf(o.order_id)).map((i: any) => i.quantity)).toEqual([3, 1, 0]);
    expect((await sql(`select ordered_quantity from public.order_items where id = $1`, [water.id]))[0].ordered_quantity).toBe(3);

    // ৳400 now by waiter 1 (bKash), ৳280 due; waiter 2 collects ৳280 cash before the guests leave.
    const s = await settle(w1, b.bill_id, [{ amount: 400, method: 'bkash', reference: 'TX9981' }], { reason: 'পরে দেবেন / Will pay later', customer_name: 'Mr. Akash' });
    expect(s).toMatchObject({ status: 'partially_paid', due_amount: 280 });
    const [due] = await sql(`select id from public.due_records where bill_id = $1`, [b.bill_id]);
    await rpc(w2, 'collect_due_payment', { p_due_id: due.id, p_amount: 280, p_method: 'cash', p_reference: null, p_idempotency_key: uuid() });
    const pays = await sql(`select collected_by, amount, method, kind from public.payments where bill_id = $1 order by collected_at`, [b.bill_id]);
    expect(pays).toEqual([
      { collected_by: w1.id, amount: '400.00', method: 'bkash', kind: 'settlement' },
      { collected_by: w2.id, amount: '280.00', method: 'cash', kind: 'due_collection' },
    ]);
    expect((await sql(`select status from public.bills where id = $1`, [b.bill_id]))[0].status).toBe('paid');
    await serve(o.order_id, w1);
    await rpc(w1, 'close_table_session', { p_session_id: o.session_id, p_idempotency_key: uuid() });
  });

  it('3 · completely unpaid bill and 12 · due records survive table closure; owner collects later', async () => {
    const o = await placeOrder(w2, R, T['03'], [{ id: M.kacchi, qty: 1 }, { id: M.borhani, qty: 1 }]);   // ৳440
    const b = await bill(w2, o.session_id, [o.order_id]);
    await settle(w2, b.bill_id, [], { reason: 'পরিচিত কাস্টমার / Regular customer', customer_name: 'Rafiq Bhai', customer_phone: '01811223344' });
    expect((await sql(`select status, due_amount, paid_amount from public.bills where id = $1`, [b.bill_id]))[0]).toEqual({ status: 'due', due_amount: '440.00', paid_amount: '0.00' });
    await serve(o.order_id, w2);
    await rpc(w2, 'close_table_session', { p_session_id: o.session_id, p_idempotency_key: uuid() });
    const [due] = await sql(`select id, status, outstanding_amount, customer_phone from public.due_records where bill_id = $1`, [b.bill_id]);
    expect(due).toMatchObject({ status: 'open', outstanding_amount: '440.00', customer_phone: '+8801811223344' });
    await expectCode(rpc(w2, 'collect_due_payment', { p_due_id: due.id, p_amount: 40, p_method: 'cash', p_reference: null, p_idempotency_key: uuid() }), 'FORBIDDEN');
    await rpc(owner, 'collect_due_payment', { p_due_id: due.id, p_amount: 240, p_method: 'nagad', p_reference: 'NG55', p_idempotency_key: uuid() });
    await rpc(owner, 'collect_due_payment', { p_due_id: due.id, p_amount: 200, p_method: 'cash', p_reference: null, p_idempotency_key: uuid() });
    const [after] = await sql(`select d.status, d.outstanding_amount, b.status as bill_status from public.due_records d join public.bills b on b.id = d.bill_id where d.id = $1`, [due.id]);
    expect(after).toEqual({ status: 'settled', outstanding_amount: '0.00', bill_status: 'paid' });
  });

  it('5 · payment correction: owner voids a wrong-method payment and the bill is settled again', async () => {
    const o = await placeOrder(w1, R, T['04'], [{ id: M.polao, qty: 2 }, { id: M.roast, qty: 2 }]);   // ৳600
    const b = await bill(w1, o.session_id, [o.order_id]);
    const s = await settle(w1, b.bill_id, [{ amount: 600, method: 'card' }]);
    await rpc(owner, 'void_payment', { p_payment_id: s.payment_ids[0], p_reason: 'Recorded card, customer paid cash', p_idempotency_key: uuid() });
    expect((await sql(`select status, paid_amount, due_amount from public.bills where id = $1`, [b.bill_id]))[0]).toEqual({ status: 'open', paid_amount: '0.00', due_amount: '600.00' });
    await settle(owner, b.bill_id, [{ amount: 600, method: 'cash', amount_tendered: 1000 }]);
    const pays = await sql(`select method, status, void_reason from public.payments where bill_id = $1 order by collected_at`, [b.bill_id]);
    expect(pays.map((p: any) => [p.method, p.status])).toEqual([['card', 'void'], ['cash', 'valid']]);
    const corr = await rpc(owner, 'report_corrections', { p_restaurant_id: R.id });
    expect(corr.voided_payments.some((p: any) => Number(p.amount) === 600 && p.reason.includes('customer paid cash'))).toBe(true);
    await serve(o.order_id, w1);
    await rpc(w1, 'close_table_session', { p_session_id: o.session_id, p_idempotency_key: uuid() });
  });

  it('8 · direct owner sale is recorded separately and attributed to the owner', async () => {
    const ds = await rpc(owner, 'record_direct_sale', {
      p_restaurant_id: R.id,
      p_lines: json([{ menu_item_id: M.kacchi, quantity: 5 }, { amount: 1100, description: 'Office catering (5 boxes)' }]),
      p_description: 'Phone order picked up at counter', p_customer_name: 'ABC Ltd', p_sold_at: null,
      p_payments: json([{ amount: 2000, method: 'bkash', reference: 'BKX12' }]), p_due: json({ reason: 'Balance paid at month end' }), p_idempotency_key: uuid(),
    });
    expect(ds).toMatchObject({ status: 'partially_paid', due_amount: 1000, source: 'direct' });   // 5 × 380 + 1,100 = ৳3,000
    const [b] = await sql(`select source, session_id, created_by, total_amount from public.bills where id = $1`, [ds.bill_id]);
    expect(b).toEqual({ source: 'direct', session_id: null, created_by: owner.id, total_amount: '3000.00' });
  });

  it('historical prices never change previous bills', async () => {
    const before = await sql(`select bi.id, bi.unit_price, bi.line_total, b.total_amount from public.bill_items bi join public.bills b on b.id = bi.bill_id
                              where bi.menu_item_id = $1 order by bi.id`, [M.kacchi]);
    expect(before.length).toBeGreaterThan(0);
    await query(owner, `update public.menu_items set price = 420 where id = $1`, [M.kacchi]);
    const after = await sql(`select bi.id, bi.unit_price, bi.line_total, b.total_amount from public.bill_items bi join public.bills b on b.id = bi.bill_id
                             where bi.menu_item_id = $1 order by bi.id`, [M.kacchi]);
    expect(after).toEqual(before);
    const fresh = await placeOrder(w1, R, T['05'], [{ id: M.kacchi, qty: 1 }]);
    expect(n(fresh.subtotal)).toBe(420);
    // archive the item: history stays, ordering stops
    await query(owner, `update public.menu_items set archived_at = now() where id = $1`, [M.firni]);
    await expectCode(placeOrder(w1, R, T['05'], [{ id: M.firni, qty: 1 }]), 'ITEM_NOT_FOUND');
    expect((await sql(`select count(*)::int as c from public.bill_items where menu_item_id = $1`, [M.firni]))[0].c).toBeGreaterThan(0);
    await query(owner, `update public.menu_items set archived_at = null where id = $1`, [M.firni]);
    PRICES.kacchi = 420;
  });

  it('duplicate requests (double taps, retries, parallel retries) never duplicate orders, bills, payments or sales', async () => {
    const kOrder = uuid();
    const [a, b] = await Promise.all([
      placeOrder(w2, R, T['VIP-1'], [{ id: M.tehari, qty: 1 }], kOrder),
      placeOrder(w2, R, T['VIP-1'], [{ id: M.tehari, qty: 1 }], kOrder),
    ]);
    expect(a.order_id).toBe(b.order_id);
    expect((await sql(`select count(*)::int as c from public.orders where session_id = $1`, [a.session_id]))[0].c).toBe(1);
    const kBill = uuid();
    const [b1, b2] = await Promise.all([bill(w2, a.session_id, [a.order_id], null, kBill), bill(w2, a.session_id, [a.order_id], null, kBill)]);
    expect(b1.bill_id).toBe(b2.bill_id);
    const kPay = uuid();
    const results = await Promise.all([1, 2, 3].map(() => settle(w2, b1.bill_id, [{ amount: 220, method: 'cash' }], null, kPay)));
    expect(new Set(results.map((r) => r.payment_ids[0])).size).toBe(1);
    expect((await sql(`select count(*)::int as c from public.payments where bill_id = $1`, [b1.bill_id]))[0].c).toBe(1);
    const kDs = uuid();
    const args = { p_restaurant_id: R.id, p_lines: json([{ amount: 150, description: 'Tea for staff guests' }]), p_description: null, p_customer_name: null, p_sold_at: null,
      p_payments: json([{ amount: 150, method: 'cash' }]), p_due: json(null), p_idempotency_key: kDs };
    const [d1, d2] = await Promise.all([rpc(owner, 'record_direct_sale', args), rpc(owner, 'record_direct_sale', args)]);
    expect(d1.bill_id).toBe(d2.bill_id);
    await serve(a.order_id, w2);
    const kClose = uuid();
    const [c1, c2] = await Promise.all([
      rpc(w2, 'close_table_session', { p_session_id: a.session_id, p_idempotency_key: kClose }),
      rpc(w2, 'close_table_session', { p_session_id: a.session_id, p_idempotency_key: kClose }),
    ]);
    expect(c1.session_id).toBe(c2.session_id);
  });
});

describe('Reports reconcile with independently derived totals', () => {
  it('10 · daily report equals sums recomputed from raw rows', async () => {
    const s = await rpc(owner, 'report_sales_summary', { p_restaurant_id: R.id });
    const d = s.current_business_date;
    const [raw] = await sql(`
      select
        (select coalesce(sum(bi.line_total), 0) from public.bill_items bi join public.bills b on b.id = bi.bill_id
          where b.restaurant_id = $1 and b.business_date = $2 and b.status <> 'void') as billed_from_lines,
        (select coalesce(sum(amount), 0) from public.payments where restaurant_id = $1 and business_date = $2 and status = 'valid') as collected,
        (select coalesce(sum(outstanding_amount), 0) from public.due_records where restaurant_id = $1 and status = 'open') as dues,
        (select count(*) from public.orders where restaurant_id = $1 and business_date = $2 and status <> 'cancelled') as orders,
        (select coalesce(sum(b.total_amount), 0) from public.bills b where b.restaurant_id = $1 and b.business_date = $2 and b.status <> 'void' and b.source = 'direct') as direct`,
      [R.id, d]);
    expect(n(s.billed_sales)).toBe(n(raw.billed_from_lines));   // VAT/SC are 0 here, so bill totals = Σ lines
    expect(n(s.collected)).toBe(n(raw.collected));
    expect(n(s.outstanding_dues)).toBe(n(raw.dues));
    expect(s.orders).toBe(Number(raw.orders));
    expect(n(s.direct_sales)).toBe(n(raw.direct));
    // Hand-computed expectation for this scenario: 1,060 + 160 + 680 + 440 + 600 + 3,000 + 220 + 150 = ৳6,310 billed
    expect(n(s.billed_sales)).toBe(6310);
    // collected: 1,060 + 160 + 400 + 280 + 240 + 200 + 600 (cash, re-settled) + 2,000 + 220 + 150 = ৳5,310
    expect(n(s.collected)).toBe(5310);
    expect(n(s.outstanding_dues)).toBe(1000);   // only the ABC Ltd direct-sale balance remains
    const byCollector = await rpc(owner, 'report_collections_by_collector', { p_restaurant_id: R.id });
    const sum = byCollector.reduce((a: number, r: any) => a + n(r.collected), 0);
    expect(sum).toBe(n(s.collected));
    const c = Object.fromEntries(byCollector.map((r: any) => [r.full_name, n(r.collected)]));
    expect(c['Waiter 1 Rahim']).toBe(1060 + 400);
    expect(c['Waiter 2 Karim Uddin']).toBe(160 + 280 + 220);
    expect(byCollector.find((r: any) => r.user_id === owner.id).direct_collected).toBe(2150);
  });

  it('11 · monthly report includes earlier days of the month and excludes the previous month', async () => {
    const today = (await rpc(owner, 'report_sales_summary', { p_restaurant_id: R.id })).current_business_date as string;
    const monthStart = today.slice(0, 8) + '01';
    // Create two direct sales, then move one to the 1st of the month and one to the previous month (fixture surgery).
    const mk = async (amount: number) => (await rpc(owner, 'record_direct_sale', {
      p_restaurant_id: R.id, p_lines: json([{ amount, description: 'Backdated fixture' }]), p_description: null, p_customer_name: null, p_sold_at: null,
      p_payments: json([{ amount, method: 'cash' }]), p_due: json(null), p_idempotency_key: uuid(),
    })).bill_id as string;
    const inMonth = await mk(700);
    const prevMonth = await mk(900);
    const prevDay = new Date(Date.parse(monthStart + 'T00:00:00Z') - 86400_000).toISOString().slice(0, 10);
    await withTriggersDisabled(async (c) => {
      await c.query(`update public.bills set business_date = $2 where id = $1`, [inMonth, monthStart]);
      await c.query(`update public.payments set business_date = $2 where bill_id = $1`, [inMonth, monthStart]);
      await c.query(`update public.bills set business_date = $2 where id = $1`, [prevMonth, prevDay]);
      await c.query(`update public.payments set business_date = $2 where bill_id = $1`, [prevMonth, prevDay]);
    });
    const m = await rpc(owner, 'report_sales_summary', { p_restaurant_id: R.id, p_from: monthStart, p_to: today });
    const [raw] = await sql(`select coalesce(sum(total_amount), 0) as billed from public.bills where restaurant_id = $1 and status <> 'void' and business_date between $2 and $3`, [R.id, monthStart, today]);
    expect(n(m.billed_sales)).toBe(n(raw.billed));
    const day = await rpc(owner, 'report_sales_summary', { p_restaurant_id: R.id, p_from: today, p_to: today });
    expect(n(m.billed_sales) - n(day.billed_sales)).toBe(today === monthStart ? 0 : 700);
    const prev = await rpc(owner, 'report_sales_summary', { p_restaurant_id: R.id, p_from: prevDay, p_to: prevDay });
    expect(n(prev.billed_sales)).toBe(900);
  });
});

describe('Global financial invariants (independent re-derivation over every row in the test database)', () => {
  it('bill totals, payments, dues, order subtotals and numbering are all consistent', async () => {
    const bad = await sql(`
      select 'bill_totals' as rule, b.id from public.bills b
        where b.total_amount <> b.subtotal + b.vat_amount + b.service_charge_amount + b.rounding_adjustment
      union all select 'bill_subtotal', b.id from public.bills b
        where b.subtotal <> coalesce((select sum(bi.line_total) from public.bill_items bi where bi.bill_id = b.id), 0)
      union all select 'bill_paid', b.id from public.bills b
        where b.paid_amount <> coalesce((select sum(p.amount) from public.payments p where p.bill_id = b.id and p.status = 'valid'), 0)
      union all select 'bill_due', b.id from public.bills b where b.due_amount <> b.total_amount - b.paid_amount - b.written_off_amount
      union all select 'void_with_payments', b.id from public.bills b where b.status = 'void' and b.paid_amount <> 0
      union all select 'due_record_matches_bill', d.id from public.due_records d join public.bills b on b.id = d.bill_id
        where b.status <> 'void' and d.outstanding_amount <> b.due_amount
      union all select 'order_subtotal', o.id from public.orders o
        where o.subtotal <> coalesce((select sum(oi.line_total) from public.order_items oi where oi.order_id = o.id), 0)
      union all select 'closed_session_incomplete', s.id from public.table_sessions s where s.status = 'closed' and (
        exists (select 1 from public.orders o where o.session_id = s.id and o.status <> 'cancelled' and o.bill_id is null)
        or exists (select 1 from public.orders o where o.session_id = s.id and o.status in ('new', 'preparing', 'ready'))
        or exists (select 1 from public.bills b where b.session_id = s.id and b.status = 'open'))
      union all select 'payment_remaining_negative', p.id from public.payments p where p.remaining_due_after < 0
      union all select 'status_mismatch', b.id from public.bills b where b.status <> (case
          when b.voided_at is not null then 'void' when b.settled_at is null then 'open'
          when b.due_amount = 0 and b.written_off_amount = 0 then 'paid' when b.due_amount = 0 then 'written_off'
          when b.paid_amount > 0 then 'partially_paid' else 'due' end)::public.bill_status`);
    expect(bad).toEqual([]);
    // Bill numbers are gapless per restaurant (D-28).
    const gaps = await sql(`select restaurant_id from public.bills group by restaurant_id having max(bill_no) <> count(*)`);
    expect(gaps).toEqual([]);
  });

  it('owner review screens see the scenario data (sales, payments, dues, adjustments)', async () => {
    const bills = await rpc(owner, 'report_bills', { p_restaurant_id: R.id, p_limit: 100 });
    expect(bills.rows.length).toBeGreaterThanOrEqual(8);
    const payments = await rpc(owner, 'report_payments', { p_restaurant_id: R.id, p_limit: 100 });
    expect(payments.rows.some((p: any) => p.status === 'void')).toBe(true);
    const dues = await rpc(owner, 'report_dues', { p_restaurant_id: R.id, p_status: null });
    expect(dues.map((d: any) => d.status).sort()).toEqual(['open', 'settled', 'settled']);
    const corr = await rpc(owner, 'report_corrections', { p_restaurant_id: R.id });
    expect(corr.adjustments.length).toBeGreaterThanOrEqual(2);
    void createAuthUser;
  });
});
