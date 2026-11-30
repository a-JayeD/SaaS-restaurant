import { beforeAll, describe, expect, it } from 'vitest';
import { expectCode, fullFixture, json, placeOrder, pool, query, rpc, sql, uuid } from './support/db';

let f: Awaited<ReturnType<typeof fullFixture>>;
beforeAll(async () => {
  f = await fullFixture();
});

describe('place_order (Module D)', () => {
  it('opens a session on the first order, snapshots server prices and occupies the table', async () => {
    const o = await placeOrder(f.waiter1, f.r, f.tables['01'], [
      { id: f.menu.items.burger.id, qty: 2, keys: ['extra_cheese', 'no_onion'], note: 'well done' },
      { id: f.menu.items.momo.id, qty: 1 },
    ]);
    expect(o).toMatchObject({ order_no: expect.any(Number), new_session: true, status: 'new', table_label: '01' });
    expect(Number(o.subtotal)).toBe(680);
    const items = await sql(`select unit_price, customizations, note from public.order_items where order_id = $1 order by sort_order`, [o.order_id]);
    expect(items[0].customizations.map((c: any) => c.en)).toEqual(['Extra cheese', 'No onion']);
    expect(items[0].note).toBe('well done');
    const overview = await rpc(f.waiter2, 'get_table_overview', { p_restaurant_id: f.r.id });
    const t1 = overview.find((t: any) => t.label === '01');
    expect(t1.session.orders.new).toBe(1);
    const [ev] = await sql(`select from_status, to_status, actor_id from public.order_status_events where order_id = $1`, [o.order_id]);
    expect(ev).toEqual({ from_status: null, to_status: 'new', actor_id: f.waiter1.id });
  });

  it('creates separate orders (tickets) for one table in the same session, by different waiters', async () => {
    const a = await placeOrder(f.waiter1, f.r, f.tables['02'], [{ id: f.menu.items.coffee.id, qty: 2 }]);
    const b = await placeOrder(f.waiter2, f.r, f.tables['02'], [{ id: f.menu.items.water.id, qty: 1 }]);
    expect(b.session_id).toBe(a.session_id);
    expect(b.order_id).not.toBe(a.order_id);
    expect(b.order_no).toBe(a.order_no + 1);
    expect(b.new_session).toBe(false);
    const detail = await rpc(f.waiter1, 'get_session_detail', { p_session_id: a.session_id });
    expect(detail.orders.map((o: any) => o.created_by_name)).toEqual(['Rahim', 'Karim']);
  });

  it('is idempotent: a retried confirmation returns the same order and creates nothing new', async () => {
    const key = uuid();
    const first = await placeOrder(f.waiter1, f.r, f.tables['03'], [{ id: f.menu.items.water.id, qty: 3 }], key);
    const again = await placeOrder(f.waiter1, f.r, f.tables['03'], [{ id: f.menu.items.water.id, qty: 3 }], key);
    expect(again.order_id).toBe(first.order_id);
    expect(again.replayed).toBe(true);
    const [c] = await sql(`select count(*)::int as n from public.orders where session_id = $1`, [first.session_id]);
    expect(c.n).toBe(1);
    await expectCode(placeOrder(f.waiter2, f.r, f.tables['03'], [{ id: f.menu.items.water.id, qty: 3 }], key), 'IDEMPOTENCY_KEY_REUSED');
  });

  it('rejects unavailable items, bad quantities, unknown presets and non-waiter callers', async () => {
    await query(f.r.owner, `update public.menu_items set is_available = false where id = $1`, [f.menu.items.momo.id]);
    await expectCode(placeOrder(f.waiter1, f.r, f.tables['03'], [{ id: f.menu.items.momo.id, qty: 1 }]), 'ITEM_UNAVAILABLE');
    await query(f.r.owner, `update public.menu_items set is_available = true where id = $1`, [f.menu.items.momo.id]);
    await expectCode(placeOrder(f.waiter1, f.r, f.tables['03'], [{ id: f.menu.items.momo.id, qty: 100 }]), 'INVALID_QUANTITY');
    await expectCode(placeOrder(f.waiter1, f.r, f.tables['03'], [{ id: f.menu.items.momo.id, qty: 1, keys: ['gold_leaf'] }]), 'VALIDATION_FAILED');
    await expectCode(placeOrder(f.waiter1, f.r, f.tables['03'], [{ id: uuid(), qty: 1 }]), 'ITEM_NOT_FOUND');
    await expectCode(placeOrder(f.r.owner as any, f.r, f.tables['03'], [{ id: f.menu.items.momo.id, qty: 1 }]), 'FORBIDDEN');
    await expectCode(placeOrder(f.chef, f.r, f.tables['03'], [{ id: f.menu.items.momo.id, qty: 1 }]), 'FORBIDDEN');
  });

  it('ignores any price the client sends', async () => {
    const o = await rpc(f.waiter1, 'place_order', {
      p_restaurant_id: f.r.id, p_table_id: f.tables['03'], p_note: null, p_idempotency_key: uuid(),
      p_items: json([{ menu_item_id: f.menu.items.burger.id, quantity: 1, unit_price: 1, price: 1 }]),
    });
    expect(Number(o.subtotal)).toBe(250);
  });

  it('two waiters confirming the first order on one table at the same moment produce one session', async () => {
    const [t] = await query(f.r.owner, `insert into public.restaurant_tables (restaurant_id, label) values ($1, 'RACE') returning id`, [f.r.id]);
    const results = await Promise.all([
      placeOrder(f.waiter1, f.r, t.id, [{ id: f.menu.items.water.id, qty: 1 }]),
      placeOrder(f.waiter2, f.r, t.id, [{ id: f.menu.items.coffee.id, qty: 1 }]),
      placeOrder(f.waiter1, f.r, t.id, [{ id: f.menu.items.momo.id, qty: 1 }]),
    ]);
    expect(new Set(results.map((r) => r.session_id)).size).toBe(1);
    expect(results.filter((r) => r.new_session)).toHaveLength(1);
    expect(new Set(results.map((r) => r.order_no)).size).toBe(3);
  });
});

describe('kitchen lifecycle and ready notifications (Module E)', () => {
  it('New → Preparing → Ready notifies every active waiter; any waiter picks up; chef cannot pick up', async () => {
    const o = await placeOrder(f.waiter1, f.r, f.tables['01'], [{ id: f.menu.items.burger.id, qty: 1 }]);
    const board = await rpc(f.chef, 'get_kitchen_board', { p_restaurant_id: f.r.id });
    const ticket = board.orders.find((x: any) => x.id === o.order_id);
    expect(ticket.items[0].unit_price).toBeNull();               // no money on the kitchen screen
    await expectCode(rpc(f.waiter1, 'start_order_preparation', { p_order_id: o.order_id }), 'FORBIDDEN');
    await rpc(f.chef, 'start_order_preparation', { p_order_id: o.order_id });
    expect((await rpc(f.chef, 'start_order_preparation', { p_order_id: o.order_id })).status).toBe('preparing'); // same-caller retry
    await rpc(f.chef, 'mark_order_ready', { p_order_id: o.order_id });

    for (const w of [f.waiter1, f.waiter2]) {
      const n = await query(w, `select type, payload from public.notifications where order_id = $1 and resolved_at is null`, [o.order_id]);
      expect(n).toHaveLength(1);
      expect(n[0].payload).toMatchObject({ table_label: '01', created_by_name: 'Rahim' });
    }
    await expectCode(rpc(f.chef, 'mark_order_picked_up', { p_order_id: o.order_id }), 'FORBIDDEN');

    const res = await rpc(f.waiter2, 'mark_order_picked_up', { p_order_id: o.order_id });   // not the original waiter
    expect(res.picked_up_by_name).toBe('Karim');
    const n1 = await query(f.waiter1, `select resolved_at, payload from public.notifications where order_id = $1 and type = 'order_ready'`, [o.order_id]);
    expect(n1[0].resolved_at).not.toBeNull();
    expect(n1[0].payload.picked_up_by_name).toBe('Karim');
    await expectCode(rpc(f.waiter1, 'mark_order_picked_up', { p_order_id: o.order_id }), 'ORDER_ALREADY_PICKED_UP');
    expect((await rpc(f.waiter2, 'mark_order_picked_up', { p_order_id: o.order_id })).picked_up_by_name).toBe('Karim');
    const [row] = await sql(`select status, picked_up_by from public.orders where id = $1`, [o.order_id]);
    expect(row).toEqual({ status: 'picked_up', picked_up_by: f.waiter2.id });
  });

  it('kitchen undo within 15 s reverts and resolves ready alerts; other chefs cannot undo', async () => {
    const chef2 = await (await import('./support/db')).addStaff(f.r, 'chef', 'Chef Two');
    const o = await placeOrder(f.waiter1, f.r, f.tables['01'], [{ id: f.menu.items.coffee.id, qty: 1 }]);
    await rpc(f.chef, 'start_order_preparation', { p_order_id: o.order_id });
    await rpc(f.chef, 'mark_order_ready', { p_order_id: o.order_id });
    await expectCode(rpc(chef2, 'revert_order_status', { p_order_id: o.order_id }), 'UNDO_WINDOW_EXPIRED');
    expect((await rpc(f.chef, 'revert_order_status', { p_order_id: o.order_id })).status).toBe('preparing');
    const open = await sql(`select count(*)::int as n from public.notifications where order_id = $1 and type = 'order_ready' and resolved_at is null`, [o.order_id]);
    expect(open[0].n).toBe(0);
    const [ev] = await sql(`select is_undo from public.order_status_events where order_id = $1 order by id desc limit 1`, [o.order_id]);
    expect(ev.is_undo).toBe(true);
    await sql(`update public.orders set last_status_change_at = now() - interval '20 seconds' where id = $1`, [o.order_id]);
    await expectCode(rpc(f.chef, 'revert_order_status', { p_order_id: o.order_id }), 'UNDO_WINDOW_EXPIRED');
  });

  it('active orders list shows table, number, original waiter, status and picker for all waiters', async () => {
    const list = await rpc(f.waiter2, 'get_active_orders', { p_restaurant_id: f.r.id });
    expect(list.orders.length).toBeGreaterThan(0);
    const picked = list.orders.find((o: any) => o.status === 'picked_up');
    expect(picked).toMatchObject({ created_by_name: 'Rahim', picked_up_by_name: 'Karim', table_label: '01' });
  });
});

describe('adjustments and served corrections (D-08)', () => {
  it('reducing a preparing order notifies the kitchen with a Changed badge', async () => {
    const o = await placeOrder(f.waiter1, f.r, f.tables['02'], [{ id: f.menu.items.burger.id, qty: 3 }]);
    await rpc(f.chef, 'start_order_preparation', { p_order_id: o.order_id });
    const [item] = await sql(`select id from public.order_items where order_id = $1`, [o.order_id]);
    await expectCode(rpc(f.waiter1, 'adjust_order_items', {
      p_order_id: o.order_id, p_adjustments: json([{ order_item_id: item.id, new_quantity: 2 }]), p_approval_grant_id: null, p_idempotency_key: uuid(),
    }), 'ADJUSTMENT_REASON_REQUIRED');
    await expectCode(rpc(f.waiter1, 'adjust_order_items', {
      p_order_id: o.order_id, p_adjustments: json([{ order_item_id: item.id, new_quantity: 4, reason: 'wrong_entry' }]), p_approval_grant_id: null, p_idempotency_key: uuid(),
    }), 'ADJUSTMENT_INVALID');
    const res = await rpc(f.waiter1, 'adjust_order_items', {
      p_order_id: o.order_id, p_adjustments: json([{ order_item_id: item.id, new_quantity: 2, reason: 'customer_cancelled' }]), p_approval_grant_id: null, p_idempotency_key: uuid(),
    });
    expect(res.cancelled).toBe(false);
    const n = await query(f.chef, `select payload from public.notifications where order_id = $1 and type = 'order_changed'`, [o.order_id]);
    expect(n[0].payload.changes[0]).toMatchObject({ from: 3, to: 2, stage: 'in_kitchen' });
    const [it] = await sql(`select ordered_quantity, quantity, changed_at is not null as changed from public.order_items where id = $1`, [item.id]);
    expect(it).toEqual({ ordered_quantity: 3, quantity: 2, changed: true });
    const [ord] = await sql(`select subtotal from public.orders where id = $1`, [o.order_id]);
    expect(ord.subtotal).toBe('500.00');
  });

  it('reducing every line to zero cancels the order and alerts the kitchen', async () => {
    const o = await placeOrder(f.waiter1, f.r, f.tables['02'], [{ id: f.menu.items.water.id, qty: 1 }]);
    const [item] = await sql(`select id from public.order_items where order_id = $1`, [o.order_id]);
    const res = await rpc(f.waiter2, 'adjust_order_items', {
      p_order_id: o.order_id, p_adjustments: json([{ order_item_id: item.id, new_quantity: 0, reason: 'other', note: 'customer left' }]),
      p_approval_grant_id: null, p_idempotency_key: uuid(),
    });
    expect(res.cancelled).toBe(true);
    const n = await query(f.chef, `select type from public.notifications where order_id = $1`, [o.order_id]);
    expect(n.map((x: any) => x.type)).toContain('order_cancelled');
  });

  it('served corrections need a single-use owner-PIN grant bound to the waiter; PIN lockout persists', async () => {
    await expectCode(rpc(f.r.owner, 'set_approval_pin', { p_restaurant_id: f.r.id, p_pin: '1234' }), 'PIN_TOO_WEAK');
    await rpc(f.r.owner, 'set_approval_pin', { p_restaurant_id: f.r.id, p_pin: '4826' });
    expect((await rpc(f.r.owner, 'get_approval_pin_status', { p_restaurant_id: f.r.id })).is_set).toBe(true);

    const o = await placeOrder(f.waiter1, f.r, f.tables['02'], [{ id: f.menu.items.water.id, qty: 2 }]);
    await rpc(f.chef, 'start_order_preparation', { p_order_id: o.order_id });
    await rpc(f.chef, 'mark_order_ready', { p_order_id: o.order_id });
    const [item] = await sql(`select id from public.order_items where order_id = $1`, [o.order_id]);
    const adj = (grant: string | null, who = f.waiter1) => rpc(who, 'adjust_order_items', {
      p_order_id: o.order_id, p_adjustments: json([{ order_item_id: item.id, new_quantity: 1, reason: 'not_consumed' }]),
      p_approval_grant_id: grant, p_idempotency_key: uuid(),
    });
    await expectCode(adj(null), 'APPROVAL_REQUIRED');

    const wrong = await rpc(f.waiter1, 'verify_approval_pin', { p_restaurant_id: f.r.id, p_pin: '0000' });
    expect(wrong).toMatchObject({ ok: false, reason: 'WRONG_PIN', attempts_left: 4 });
    const other = await rpc(f.waiter2, 'verify_approval_pin', { p_restaurant_id: f.r.id, p_pin: '4826' });
    expect(other.ok).toBe(true);
    await expectCode(adj(other.grant_id), 'APPROVAL_INVALID');           // grant bound to waiter2
    const mine = await rpc(f.waiter1, 'verify_approval_pin', { p_restaurant_id: f.r.id, p_pin: '4826' });
    await adj(mine.grant_id);
    const [a] = await sql(`select stage, approval_method, approval_grant_id from public.order_item_adjustments where order_item_id = $1`, [item.id]);
    expect(a).toEqual({ stage: 'served', approval_method: 'owner_pin', approval_grant_id: mine.grant_id });
    const owners = await query(f.r.owner, `select payload from public.notifications where order_id = $1 and type = 'served_correction'`, [o.order_id]);
    expect(owners[0].payload).toMatchObject({ approval_method: 'owner_pin', adjusted_by_name: 'Rahim' });

    // grant reuse
    const o2 = await placeOrder(f.waiter1, f.r, f.tables['02'], [{ id: f.menu.items.water.id, qty: 2 }]);
    await rpc(f.chef, 'start_order_preparation', { p_order_id: o2.order_id });
    await rpc(f.chef, 'mark_order_ready', { p_order_id: o2.order_id });
    const [item2] = await sql(`select id from public.order_items where order_id = $1`, [o2.order_id]);
    await expectCode(rpc(f.waiter1, 'adjust_order_items', {
      p_order_id: o2.order_id, p_adjustments: json([{ order_item_id: item2.id, new_quantity: 1, reason: 'not_consumed' }]),
      p_approval_grant_id: mine.grant_id, p_idempotency_key: uuid(),
    }), 'APPROVAL_INVALID');

    // lockout after 5 consecutive failures, persisted across calls
    for (let i = 0; i < 4; i++) await rpc(f.waiter1, 'verify_approval_pin', { p_restaurant_id: f.r.id, p_pin: '1111' });
    const locked = await rpc(f.waiter1, 'verify_approval_pin', { p_restaurant_id: f.r.id, p_pin: '1111' });
    expect(locked.reason).toBe('LOCKED');
    const stillLocked = await rpc(f.waiter1, 'verify_approval_pin', { p_restaurant_id: f.r.id, p_pin: '4826' });
    expect(stillLocked.reason).toBe('LOCKED');
    await sql(`update public.restaurant_secrets set pin_locked_until = null where restaurant_id = $1`, [f.r.id]);

    // reason_only policy: the owner may relax it
    await query(f.r.owner, `update public.restaurant_settings set served_correction_policy = 'reason_only' where restaurant_id = $1`, [f.r.id]);
    await rpc(f.waiter1, 'adjust_order_items', {
      p_order_id: o2.order_id, p_adjustments: json([{ order_item_id: item2.id, new_quantity: 1, reason: 'not_consumed' }]),
      p_approval_grant_id: null, p_idempotency_key: uuid(),
    });
    await query(f.r.owner, `update public.restaurant_settings set served_correction_policy = 'owner_pin' where restaurant_id = $1`, [f.r.id]);
  });

  it('adjustment rows are append-only', async () => {
    await expectCode(sql(`update public.order_item_adjustments set new_quantity = 0`), 'HISTORY_IS_IMMUTABLE');
    await expectCode(sql(`update public.order_items set unit_price = 1 where restaurant_id = $1`, [f.r.id]), 'IMMUTABLE_FIELD');
  });
});

void pool;
