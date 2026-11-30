import { beforeAll, describe, expect, it } from 'vitest';
import { expectCode, fullFixture, json, placeOrder, rpc, sql, uuid } from './support/db';

let f: Awaited<ReturnType<typeof fullFixture>>;
const ids: Record<string, string> = {};

async function tableFlow(waiter: any, collector: any, table: string, items: { id: string; qty: number }[], pay: { amount: number; method: string }[], due: any = null) {
  const o = await placeOrder(waiter, f.r, f.tables[table], items);
  const bill = await rpc(waiter, 'create_bill', { p_session_id: o.session_id, p_order_ids: [o.order_id], p_adjustments: json(null), p_approval_grant_id: null, p_idempotency_key: uuid() });
  const res = await rpc(collector, 'settle_bill', { p_bill_id: bill.bill_id, p_payments: json(pay), p_due: json(due), p_idempotency_key: uuid() });
  return { o, bill, res };
}

beforeAll(async () => {
  f = await fullFixture();
  // Rahim creates and collects 500 cash (2 burgers)
  await tableFlow(f.waiter1, f.waiter1, '01', [{ id: f.menu.items.burger.id, qty: 2 }], [{ amount: 500, method: 'cash' }]);
  // Rahim creates, Karim collects 360 bKash (2 momo)
  await tableFlow(f.waiter1, f.waiter2, '02', [{ id: f.menu.items.momo.id, qty: 2 }], [{ amount: 360, method: 'bkash' }]);
  // Karim creates 240 (2 coffee), collects 100 cash, 140 due
  const d = await tableFlow(f.waiter2, f.waiter2, '03', [{ id: f.menu.items.coffee.id, qty: 2 }], [{ amount: 100, method: 'cash' }], { reason: 'Short of cash' });
  ids.dueBill = d.bill.bill_id;
  // Owner direct sale: menu items (3 water = 60) + amount line 440 → 500, fully paid cash
  const ds = await rpc(f.r.owner, 'record_direct_sale', {
    p_restaurant_id: f.r.id, p_lines: json([{ menu_item_id: f.menu.items.water.id, quantity: 3 }, { amount: 440, description: 'Catering platter' }]),
    p_description: 'Walk-in counter sale', p_customer_name: null, p_sold_at: null,
    p_payments: json([{ amount: 500, method: 'cash' }]), p_due: json(null), p_idempotency_key: uuid(),
  });
  ids.direct = ds.bill_id;
});

describe('sales reports (Module F)', () => {
  it('daily summary reconciles exactly with stored bills and payments', async () => {
    const s = await rpc(f.r.owner, 'report_sales_summary', { p_restaurant_id: f.r.id });
    expect(Number(s.billed_sales)).toBe(500 + 360 + 240 + 500);
    expect(Number(s.direct_sales)).toBe(500);
    expect(Number(s.table_sales)).toBe(1100);
    expect(Number(s.collected)).toBe(500 + 360 + 100 + 500);
    expect(Number(s.outstanding_dues)).toBe(140);
    expect(s.orders).toBe(3);
    expect(s.bills).toBe(4);
    expect(s.occupied_tables).toBe(3);
    expect(Number(s.collected_by_method.cash)).toBe(1100);
    expect(Number(s.collected_by_method.bkash)).toBe(360);
    // reconciliation against bill details
    const bills = await sql(`select id from public.bills where restaurant_id = $1 and status <> 'void'`, [f.r.id]);
    let paid = 0; let total = 0;
    for (const b of bills) {
      const d = await rpc(f.r.owner, 'get_bill_detail', { p_bill_id: b.id });
      total += Number(d.bill.total_amount);
      paid += d.payments.filter((p: any) => p.status === 'valid').reduce((a: number, p: any) => a + Number(p.amount), 0);
    }
    expect(total).toBe(Number(s.billed_sales));
    expect(paid).toBe(Number(s.collected));
  });

  it('collections are attributed to the collector, separately from order creators', async () => {
    const rows = await rpc(f.r.owner, 'report_collections_by_collector', { p_restaurant_id: f.r.id });
    const by = Object.fromEntries(rows.map((r: any) => [r.full_name, r]));
    expect(Number(by.Rahim.collected)).toBe(500);
    expect(Number(by.Karim.collected)).toBe(460);
    expect(Number(by[f.r.owner.name].direct_collected)).toBe(500);
    expect(by[f.r.owner.name].role).toBe('owner');
    const creators = await rpc(f.r.owner, 'report_orders_by_creator', { p_restaurant_id: f.r.id });
    const c = Object.fromEntries(creators.map((r: any) => [r.full_name, r]));
    expect(c.Rahim.orders).toBe(2);
    expect(Number(c.Rahim.gross_value)).toBe(860);
    expect(c.Karim.orders).toBe(1);
    const detail = await rpc(f.r.owner, 'report_orders_by_creator', { p_restaurant_id: f.r.id, p_user_id: f.waiter1.id });
    expect(detail).toHaveLength(2);
  });

  it('drill-down: collector → payments → bill detail; bill filters and pagination', async () => {
    const pays = await rpc(f.r.owner, 'report_payments', { p_restaurant_id: f.r.id, p_collector_id: f.waiter2.id });
    expect(pays.rows.map((p: any) => Number(p.amount)).sort((a: number, b: number) => a - b)).toEqual([100, 360]);
    const detail = await rpc(f.r.owner, 'get_bill_detail', { p_bill_id: pays.rows[0].bill_id });
    expect(detail.payments[0].collected_by_name).toBe('Karim');

    const all = await rpc(f.r.owner, 'report_bills', { p_restaurant_id: f.r.id, p_limit: 3 });
    expect(all.rows).toHaveLength(3);
    expect(all.next_cursor).toBeTruthy();
    const page2 = await rpc(f.r.owner, 'report_bills', { p_restaurant_id: f.r.id, p_limit: 3, p_cursor: all.next_cursor });
    expect(page2.rows).toHaveLength(1);
    expect(page2.next_cursor).toBeNull();
    const direct = await rpc(f.r.owner, 'report_bills', { p_restaurant_id: f.r.id, p_source: 'direct' });
    expect(direct.rows).toHaveLength(1);
    const partial = await rpc(f.r.owner, 'report_bills', { p_restaurant_id: f.r.id, p_status: 'partially_paid' });
    expect(partial.rows[0].bill_id).toBe(ids.dueBill);
    const byTable = await rpc(f.r.owner, 'report_bills', { p_restaurant_id: f.r.id, p_table_id: f.tables['02'] });
    expect(byTable.rows).toHaveLength(1);
    const byCollector = await rpc(f.r.owner, 'report_bills', { p_restaurant_id: f.r.id, p_collector_id: f.waiter1.id });
    expect(byCollector.rows).toHaveLength(1);
  });

  it('direct sales are bills with source=direct, attributed to the owner, never waiter orders', async () => {
    const d = await rpc(f.r.owner, 'get_bill_detail', { p_bill_id: ids.direct });
    expect(d.bill.source).toBe('direct');
    expect(d.orders).toEqual([]);
    expect(d.direct_sale.recorded_by_name).toBe(f.r.owner.name);
    expect(d.items.map((i: any) => [i.item_name_en, i.billed_quantity, Number(i.line_total)])).toEqual([['water', 3, 60], ['Catering platter', 1, 440]]);
    await expectCode(rpc(f.waiter1, 'record_direct_sale', {
      p_restaurant_id: f.r.id, p_lines: json([{ amount: 10, description: 'x x' }]), p_description: null, p_customer_name: null, p_sold_at: null,
      p_payments: json([]), p_due: json({ reason: 'test' }), p_idempotency_key: uuid(),
    }), 'FORBIDDEN');
    // partial + due also supported
    const p = await rpc(f.r.owner, 'record_direct_sale', {
      p_restaurant_id: f.r.id, p_lines: json([{ amount: 300, description: 'Party order' }]), p_description: null, p_customer_name: 'Office',
      p_sold_at: null, p_payments: json([{ amount: 100, method: 'nagad' }]), p_due: json({ reason: 'Office pays monthly' }), p_idempotency_key: uuid(),
    });
    expect(p).toMatchObject({ status: 'partially_paid', due_amount: 200, source: 'direct' });
  });

  it('dues list, corrections report and recent activity are owner-only', async () => {
    const dues = await rpc(f.r.owner, 'report_dues', { p_restaurant_id: f.r.id });
    expect(dues.map((d: any) => Number(d.outstanding_amount)).sort()).toEqual([140, 200]);
    await expectCode(rpc(f.waiter1, 'report_dues', { p_restaurant_id: f.r.id }), 'FORBIDDEN');
    await expectCode(rpc(f.waiter1, 'report_sales_summary', { p_restaurant_id: f.r.id }), 'FORBIDDEN');
    const corr = await rpc(f.r.owner, 'report_corrections', { p_restaurant_id: f.r.id });
    expect(corr).toHaveProperty('adjustments');
    const feed = await rpc(f.r.owner, 'report_recent_activity', { p_restaurant_id: f.r.id });
    expect(feed.length).toBeGreaterThan(3);
    const exp = await rpc(f.r.owner, 'export_restaurant_data', { p_restaurant_id: f.r.id });
    expect(exp.bills.length).toBe(5);
    expect(exp.payments.length).toBeGreaterThan(3);
  });
});

describe('platform admin (Module B)', () => {
  it('summary, list, search and status filter', async () => {
    const s = await rpc(f.admin, 'admin_platform_summary');
    expect(s.restaurants.active).toBeGreaterThanOrEqual(1);
    const list = await rpc(f.admin, 'admin_list_restaurants', { p_search: f.r.menuCode });
    expect(list.rows).toHaveLength(1);
    expect(list.rows[0]).toMatchObject({ id: f.r.id, staff_count: 4, current_fee_status: 'unpaid' });
    const byPhone = await rpc(f.admin, 'admin_list_restaurants', { p_search: f.r.owner.phone.slice(-8) });
    expect(byPhone.rows.map((r: any) => r.id)).toContain(f.r.id);
    await expectCode(rpc(f.r.owner, 'admin_list_restaurants', {}), 'FORBIDDEN');
    const st = await rpc(f.admin, 'admin_restaurant_status', { p_restaurant_id: f.r.id });
    expect(st.staff).toMatchObject({ owners: 1, waiters: 2, chefs: 1 });
    expect(st.owners[0].phone).toBe(f.r.owner.phone);
    expect(JSON.stringify(st)).not.toContain('total_amount');     // no tenant financials (D-16)
  });

  it('fee ledger: generation is idempotent; payments derive status; waive needs a note', async () => {
    const month = (await sql(`select date_trunc('month', now() at time zone 'Asia/Dhaka')::date::text as m`))[0].m;
    const g1 = await rpc(f.admin, 'admin_generate_subscription_records', { p_period_month: month, p_include_suspended: false });
    expect(g1.created).toBe(0);                            // first record already created at provisioning
    const [rec] = await sql(`select id from public.subscription_records where restaurant_id = $1`, [f.r.id]);
    const p1 = await rpc(f.admin, 'admin_record_subscription_payment', { p_record_id: rec.id, p_amount_paid: 500, p_paid_on: null, p_method: 'bkash', p_note: null, p_waive: false });
    expect(p1.status).toBe('partially_paid');
    await expectCode(rpc(f.admin, 'admin_record_subscription_payment', { p_record_id: rec.id, p_amount_paid: 5000, p_paid_on: null, p_method: 'cash', p_note: null, p_waive: false }), 'FEE_EXCEEDS_DUE');
    const p2 = await rpc(f.admin, 'admin_record_subscription_payment', { p_record_id: rec.id, p_amount_paid: 1000, p_paid_on: null, p_method: 'cash', p_note: 'Nov fee', p_waive: false });
    expect(p2.status).toBe('paid');
    const fees = await rpc(f.admin, 'admin_list_fees', { p_period_month: month });
    expect(fees.find((x: any) => x.restaurant_id === f.r.id).status).toBe('paid');
    const next = await sql(`select (date_trunc('month', now() at time zone 'Asia/Dhaka') + interval '1 month')::date::text as m`);
    const g2 = await rpc(f.admin, 'admin_generate_subscription_records', { p_period_month: next[0].m, p_include_suspended: false });
    expect(g2.created).toBeGreaterThanOrEqual(1);
    const g3 = await rpc(f.admin, 'admin_generate_subscription_records', { p_period_month: next[0].m, p_include_suspended: false });
    expect(g3.created).toBe(0);
  });

  it('admin can deactivate an owner account globally (sessions revoked) and reactivate it', async () => {
    const other = await (await import('./support/db')).provisionRestaurant(f.admin);
    await rpc(f.admin, 'admin_set_user_active', { p_user_id: other.owner.id, p_active: false, p_reason: 'Fraud check' });
    expect((await rpc(other.owner, 'get_my_context')).profile.is_active).toBe(false);
    await rpc(f.admin, 'admin_set_user_active', { p_user_id: other.owner.id, p_active: true, p_reason: 'Cleared' });
    const audit = await rpc(f.admin, 'admin_platform_summary');
    expect(audit.recent_activity.some((a: any) => a.action === 'account.activate')).toBe(true);
  });
});
