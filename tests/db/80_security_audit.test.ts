// Prompt 3 security audit: access boundaries tested with DIRECT database requests under the API roles
// (anon / authenticated with a JWT claim set / service_role) — exactly what PostgREST does for every HTTP request.
// Two restaurants (A, B) with full data; every request from A targets B's objects.
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  addStaff, createAuthUser, createPlatformAdmin, expectCode, fullFixture, json, placeOrder, provisionRestaurant, query, rpc, sql, uuid,
  type TestUser,
} from './support/db';

let A: Awaited<ReturnType<typeof fullFixture>>;
let B: Awaited<ReturnType<typeof fullFixture>>;
const b: Record<string, string> = {};   // B's object ids

beforeAll(async () => {
  const admin = await createPlatformAdmin();
  A = await fullFixture(admin);
  B = await fullFixture(admin);
  // Give B real operational + financial data.
  const o = await placeOrder(B.waiter1, B.r, B.tables['01'], [{ id: B.menu.items.burger.id, qty: 2 }]);
  b.order = o.order_id;
  b.session = o.session_id;
  const bill = await rpc(B.waiter1, 'create_bill', { p_session_id: o.session_id, p_order_ids: [o.order_id], p_adjustments: json(null), p_approval_grant_id: null, p_idempotency_key: uuid() });
  b.bill = bill.bill_id;
  const s = await rpc(B.waiter1, 'settle_bill', { p_bill_id: bill.bill_id, p_payments: json([{ amount: 300, method: 'cash' }]), p_due: json({ reason: 'Will pay later' }), p_idempotency_key: uuid() });
  b.payment = s.payment_ids[0];
  b.due = s.due_id;
  const o2 = await placeOrder(B.waiter2, B.r, B.tables['02'], [{ id: B.menu.items.momo.id, qty: 1 }]);
  b.order2 = o2.order_id;
  b.session2 = o2.session_id;
  const openBill = await rpc(B.waiter2, 'create_bill', { p_session_id: o2.session_id, p_order_ids: [o2.order_id], p_adjustments: json(null), p_approval_grant_id: null, p_idempotency_key: uuid() });
  b.openBill = openBill.bill_id;
  b.item = (await sql(`select id from public.order_items where order_id = $1`, [o2.order_id]))[0].id;
  await sql(`insert into storage.objects (bucket_id, name) values ('staff-avatars', $1), ('menu-images', $2)`, [`${B.r.id}/${B.waiter1.id}/abc.webp`, `${B.r.id}/items/x/abc-960.webp`]);
});

describe('Cross-tenant reads (BOLA / IDOR) — every resource', () => {
  const resources = [
    ['employees (memberships)', 'restaurant_memberships'], ['tables', 'restaurant_tables'], ['menu categories', 'menu_categories'], ['menu items', 'menu_items'],
    ['sessions', 'table_sessions'], ['orders', 'orders'], ['order items', 'order_items'], ['adjustments', 'order_item_adjustments'], ['bills', 'bills'],
    ['bill items', 'bill_items'], ['payments', 'payments'], ['dues', 'due_records'], ['direct sales', 'direct_sales'], ['settings', 'restaurant_settings'],
    ['fee records', 'subscription_records'], ['audit log', 'audit_logs'], ['notifications', 'notifications'], ['status events', 'order_status_events'],
  ] as const;
  for (const [label, table] of resources) {
    it(`A's owner, waiter and chef read no ${label} of B`, async () => {
      for (const who of [A.r.owner, A.waiter1, A.chef]) {
        expect(await query(who, `select 1 from public.${table} where restaurant_id = $1`, [B.r.id]), `${table} via ${who.name}`).toEqual([]);
      }
    });
  }

  it("A cannot see B's employee profiles (names/phones) or directory", async () => {
    expect(await query(A.r.owner, `select phone from public.user_profiles where id = any($1)`, [[B.waiter1.id, B.r.owner.id, B.chef.id]])).toEqual([]);
    await expectCode(rpc(A.r.owner, 'get_member_directory', { p_restaurant_id: B.r.id }), 'FORBIDDEN');
  });

  it("A cannot open B's objects by id through any RPC (IDOR)", async () => {
    const calls: Array<[TestUser, string, Record<string, unknown>]> = [
      [A.waiter1, 'get_session_detail', { p_session_id: b.session }],
      [A.r.owner, 'get_bill_detail', { p_bill_id: b.bill }],
      [A.waiter1, 'get_open_session_for_table', { p_table_id: B.tables['01'] }],
      [A.r.owner, 'get_table_overview', { p_restaurant_id: B.r.id }],
      [A.chef, 'get_kitchen_board', { p_restaurant_id: B.r.id }],
      [A.waiter1, 'get_active_orders', { p_restaurant_id: B.r.id }],
      [A.r.owner, 'report_sales_summary', { p_restaurant_id: B.r.id }],
      [A.r.owner, 'report_collections_by_collector', { p_restaurant_id: B.r.id }],
      [A.r.owner, 'report_bills', { p_restaurant_id: B.r.id }],
      [A.r.owner, 'report_dues', { p_restaurant_id: B.r.id }],
      [A.r.owner, 'report_corrections', { p_restaurant_id: B.r.id }],
      [A.r.owner, 'export_restaurant_data', { p_restaurant_id: B.r.id }],
      [A.r.owner, 'get_approval_pin_status', { p_restaurant_id: B.r.id }],
    ];
    for (const [who, fn, args] of calls) await expectCode(rpc(who, fn, args), 'FORBIDDEN');
  });
});

describe('Cross-tenant writes and financial tampering', () => {
  it("A cannot change B's orders, bills, payments, dues or tables through RPCs", async () => {
    const k = () => uuid();
    const calls: Array<[TestUser, string, Record<string, unknown>]> = [
      [A.waiter1, 'place_order', { p_restaurant_id: B.r.id, p_table_id: B.tables['03'], p_items: json([{ menu_item_id: B.menu.items.water.id, quantity: 1 }]), p_note: null, p_idempotency_key: k() }],
      [A.waiter1, 'adjust_order_items', { p_order_id: b.order2, p_adjustments: json([{ order_item_id: b.item, new_quantity: 0, reason: 'wrong_entry' }]), p_approval_grant_id: null, p_idempotency_key: k() }],
      [A.waiter1, 'create_bill', { p_session_id: b.session2, p_order_ids: [b.order2], p_adjustments: json(null), p_approval_grant_id: null, p_idempotency_key: k() }],
      [A.waiter1, 'settle_bill', { p_bill_id: b.openBill, p_payments: json([{ amount: 1, method: 'cash' }]), p_due: json({ reason: 'xxx' }), p_idempotency_key: k() }],
      [A.r.owner, 'void_bill', { p_bill_id: b.openBill, p_reason: 'hack attempt', p_idempotency_key: k() }],
      [A.r.owner, 'void_payment', { p_payment_id: b.payment, p_reason: 'hack attempt', p_idempotency_key: k() }],
      [A.r.owner, 'collect_due_payment', { p_due_id: b.due, p_amount: 1, p_method: 'cash', p_reference: null, p_idempotency_key: k() }],
      [A.r.owner, 'write_off_due', { p_due_id: b.due, p_reason: 'hack attempt', p_idempotency_key: k() }],
      [A.waiter1, 'close_table_session', { p_session_id: b.session2, p_idempotency_key: k() }],
      [A.chef, 'start_order_preparation', { p_order_id: b.order2 }],
      [A.waiter1, 'mark_order_picked_up', { p_order_id: b.order2 }],
      [A.r.owner, 'set_membership_status', { p_membership_id: B.waiter1.membershipId, p_status: 'inactive', p_reason: 'hack' }],
      [A.r.owner, 'set_approval_pin', { p_restaurant_id: B.r.id, p_pin: '4826' }],
      [A.r.owner, 'record_direct_sale', { p_restaurant_id: B.r.id, p_lines: json([{ amount: 10, description: 'xx' }]), p_description: null, p_customer_name: null, p_sold_at: null, p_payments: json([]), p_due: json({ reason: 'xxx' }), p_idempotency_key: k() }],
      [A.waiter1, 'verify_approval_pin', { p_restaurant_id: B.r.id, p_pin: '1234' }],
    ];
    for (const [who, fn, args] of calls) await expectCode(rpc(who, fn, args), 'FORBIDDEN');
    const [bill] = await sql(`select status, paid_amount from public.bills where id = $1`, [b.openBill]);
    expect(bill).toEqual({ status: 'open', paid_amount: '0.00' });
  });

  it('A cannot write B rows directly, or move its own rows into B', async () => {
    await expectCode(query(A.r.owner, `insert into public.restaurant_tables (restaurant_id, label) values ($1, 'X')`, [B.r.id]), 'new row violates row-level security policy for table "restaurant_tables"');
    expect(await query(A.r.owner, `update public.menu_items set price = 1 where restaurant_id = $1 returning id`, [B.r.id])).toEqual([]);
    expect(await query(A.r.owner, `update public.restaurant_settings set vat_percent = 30 where restaurant_id = $1 returning 1`, [B.r.id])).toEqual([]);
    await expectCode(query(A.r.owner, `update public.restaurant_tables set restaurant_id = $1 where restaurant_id = $2`, [B.r.id, A.r.id]), 'permission denied for table restaurant_tables');
  });

  it('nobody but definer functions can write money tables (direct INSERT/UPDATE/DELETE denied for every API role)', async () => {
    for (const who of [A.r.owner, A.waiter1, 'anon' as const]) {
      for (const stmt of [
        `update public.bills set paid_amount = 0`, `update public.payments set amount = 1`, `delete from public.payments`,
        `update public.due_records set outstanding_amount = 0`, `insert into public.orders (restaurant_id) values ('${A.r.id}')`,
        `update public.order_items set quantity = 0`, `delete from public.audit_logs`,
      ]) {
        await expect(query(who, stmt), `${stmt} as ${typeof who === 'string' ? who : who.name}`).rejects.toThrow(/permission denied/);
      }
    }
  });

  it('client-supplied money is never trusted', async () => {
    const o = await placeOrder(A.waiter1, A.r, A.tables['02'], [{ id: A.menu.items.coffee.id, qty: 1 }]);
    const bill = await rpc(A.waiter1, 'create_bill', { p_session_id: o.session_id, p_order_ids: [o.order_id], p_adjustments: json(null), p_approval_grant_id: null, p_idempotency_key: uuid() });
    const pay = (payments: unknown[], due: unknown = null) => rpc(A.waiter1, 'settle_bill', { p_bill_id: bill.bill_id, p_payments: json(payments), p_due: json(due), p_idempotency_key: uuid() });
    await expectCode(pay([{ amount: -120, method: 'cash' }]), 'VALIDATION_FAILED');
    await expectCode(pay([{ amount: 0.001, method: 'cash' }]), 'VALIDATION_FAILED');
    await expectCode(pay([{ amount: 120, method: 'bitcoin' }]), 'VALIDATION_FAILED');
    await expectCode(pay([{ amount: 120, method: 'cash', amount_tendered: 100 }]), 'VALIDATION_FAILED');
    await expectCode(pay([{ amount: 121, method: 'cash' }]), 'PAYMENT_EXCEEDS_DUE');
    await expectCode(pay([{ amount: 60, method: 'cash' }, { amount: 61, method: 'bkash' }]), 'PAYMENT_EXCEEDS_DUE');
    await expectCode(pay([{ amount: 20, method: 'cash' }, { amount: 20, method: 'cash' }, { amount: 20, method: 'cash' }, { amount: 20, method: 'cash' }, { amount: 20, method: 'cash' }]), 'VALIDATION_FAILED');
    await expectCode(pay([{ amount: 100, method: 'cash' }], { reason: 'x' }), 'DUE_REASON_REQUIRED');
    const [row] = await sql(`select status, paid_amount from public.bills where id = $1`, [bill.bill_id]);
    expect(row).toEqual({ status: 'open', paid_amount: '0.00' });
  });
});

describe('Role escalation and account management', () => {
  it('users cannot elevate themselves', async () => {
    await expectCode(query(A.waiter1, `update public.user_profiles set is_active = true, must_change_password = false where id = $1`, [A.waiter1.id]), 'permission denied for table user_profiles');
    await expectCode(query(A.waiter1, `insert into public.platform_admins (user_id) values ($1)`, [A.waiter1.id]), 'permission denied for table platform_admins');
    await expectCode(query(A.waiter1, `insert into public.restaurant_memberships (restaurant_id, user_id, role) values ($1, $2, 'owner')`, [A.r.id, A.waiter1.id]), 'permission denied for table restaurant_memberships');
    expect(await query(A.waiter1, `update public.restaurant_memberships set role = 'owner' where user_id = $1 returning id`, [A.waiter1.id])).toEqual([]);
    await expectCode(query(A.r.owner, `update public.restaurant_memberships set role = 'owner' where id = $1`, [A.waiter1.membershipId]), 'new row violates row-level security policy for table "restaurant_memberships"');
    // Users may change only their own display preferences.
    const ok = await query(A.waiter1, `update public.user_profiles set ui_language = 'en', theme = 'dark' where id = $1 returning id`, [A.waiter1.id]);
    expect(ok).toHaveLength(1);
    expect(await query(A.waiter1, `update public.user_profiles set ui_language = 'en' where id = $1 returning id`, [A.waiter2.id])).toEqual([]);
  });

  it('no API role can create restaurants, owners, admins or staff; only service-role functions can (behind Edge Functions)', async () => {
    const u = await createAuthUser();
    for (const who of [A.r.owner, A.waiter1, 'anon' as const]) {
      for (const [fn, args] of [
        ['admin_provision_restaurant', { p_actor: u.id, p_restaurant: json({}), p_owner_user_id: u.id, p_owner_profile: json({}) }],
        ['link_or_create_membership', { p_actor: A.r.owner.id, p_restaurant_id: A.r.id, p_user_id: u.id, p_role: 'owner', p_short_address: null, p_profile: json({ full_name: 'X Y', phone: u.phone }) }],
        ['finish_password_reset', { p_actor: A.r.owner.id, p_target: A.waiter1.id, p_restaurant_id: A.r.id, p_must_change: false }],
        ['apply_identity_update', { p_actor: A.r.owner.id, p_target: A.waiter1.id, p_restaurant_id: A.r.id, p_full_name: 'Hacked', p_phone: null, p_avatar_path: null, p_clear_avatar: false }],
        ['can_manage_account', { p_caller: A.r.owner.id, p_restaurant_id: A.r.id, p_target: A.waiter1.id }],
      ] as const) {
        await expect(rpc(who, fn, args as Record<string, unknown>), `${fn}`).rejects.toThrow(/permission denied for function/);
      }
    }
    // Even through the service role, the functions re-check the claimed actor.
    await expectCode(rpc('service', 'link_or_create_membership', { p_actor: A.waiter1.id, p_restaurant_id: A.r.id, p_user_id: u.id, p_role: 'waiter', p_short_address: null, p_profile: json({ full_name: 'X Y', phone: u.phone }) }), 'FORBIDDEN');
    await expectCode(rpc('service', 'link_or_create_membership', { p_actor: A.r.owner.id, p_restaurant_id: B.r.id, p_user_id: u.id, p_role: 'waiter', p_short_address: null, p_profile: json({ full_name: 'X Y', phone: u.phone }) }), 'FORBIDDEN');
  });

  it('anon can execute only the public menu function and reads only public fields', async () => {
    const fns = await sql(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                           where n.nspname in ('public', 'app') and has_function_privilege('anon', p.oid, 'execute')`);
    expect(fns.map((f) => f.proname)).toEqual(['get_public_menu']);
    await expect(rpc('anon', 'get_my_context')).rejects.toThrow(/permission denied/);
    await expect(rpc('anon', 'report_sales_summary', { p_restaurant_id: A.r.id })).rejects.toThrow(/permission denied/);
    const menu = await rpc('anon', 'get_public_menu', { p_menu_code: A.r.menuCode });
    expect(Object.keys(menu.restaurant).sort()).toEqual(['address', 'contact_phone', 'cover_path', 'display_name_bn', 'display_name_en', 'logo_path', 'name', 'tagline_bn', 'tagline_en']);
  });
});

describe('Secrets, sessions and passwords', () => {
  it('never exposes secrets, grants, idempotency responses or other users\' notifications', async () => {
    await expectCode(query(A.r.owner, `select approval_pin_hash from public.restaurant_secrets`), 'permission denied for table restaurant_secrets');
    await expectCode(query(A.waiter1, `select * from public.approval_grants`), 'permission denied for table approval_grants');
    await expectCode(query(A.waiter1, `select response from public.idempotency_keys`), 'permission denied for table idempotency_keys');
    await expectCode(query(A.waiter1, `select * from public.restaurant_counters`), 'permission denied for table restaurant_counters');
    expect(await query(A.waiter2, `select 1 from public.notifications where recipient_id = $1`, [A.waiter1.id])).toEqual([]);
    expect(await query(A.waiter2, `update public.notifications set read_at = now() where recipient_id = $1 returning id`, [A.waiter1.id])).toEqual([]);
    await expectCode(query(A.waiter1, `update public.notifications set payload = '{}' where recipient_id = $1`, [A.waiter1.id]), 'permission denied for table notifications');
    // Non-public platform settings stay hidden from tenants.
    expect(await query(A.r.owner, `select key from public.system_settings where key = 'default_monthly_fee'`)).toEqual([]);
  });

  it('stores no passwords in application tables', async () => {
    const cols = await sql(`select table_name, column_name from information_schema.columns
                            where table_schema = 'public' and (column_name ilike '%password%' or column_name ilike '%secret%' or column_name ilike '%token%')`);
    expect(cols).toEqual([{ table_name: 'user_profiles', column_name: 'must_change_password' }]);
    const [pin] = await sql(`select approval_pin_hash from public.restaurant_secrets where restaurant_id = $1`, [A.r.id]);
    expect(pin.approval_pin_hash === null || pin.approval_pin_hash.startsWith('$2')).toBe(true);   // bcrypt or unset
  });

  it('a globally deactivated account and a revoked session lose access immediately', async () => {
    const tmp = await addStaff(A.r, 'waiter', 'Session Test');
    expect((await rpc(tmp, 'get_table_overview', { p_restaurant_id: A.r.id })).length).toBeGreaterThan(0);
    await sql(`update public.user_profiles set is_active = false where id = $1`, [tmp.id]);
    await expectCode(rpc(tmp, 'get_table_overview', { p_restaurant_id: A.r.id }), 'FORBIDDEN');
    await sql(`update public.user_profiles set is_active = true where id = $1`, [tmp.id]);
    await sql(`delete from auth.sessions where id = $1`, [tmp.sessionId]);
    await expectCode(rpc(tmp, 'get_table_overview', { p_restaurant_id: A.r.id }), 'FORBIDDEN');
    expect(await query(tmp, `select 1 from public.orders`)).toEqual([]);
    // A forged JWT for a user with no profile/membership gets nothing.
    const ghost = { id: randomUUID(), phone: '+8801700009999', name: 'ghost', sessionId: randomUUID() };
    expect(await query(ghost, `select 1 from public.restaurants`)).toEqual([]);
    expect((await rpc(ghost, 'get_my_context')).profile).toBeNull();
  });
});

describe('Storage boundaries', () => {
  it('avatars are private per restaurant; menu-image writes are restricted to the owner prefix', async () => {
    expect(await query(A.r.owner, `select name from storage.objects where bucket_id = 'staff-avatars' and name like $1`, [`${B.r.id}/%`])).toEqual([]);
    expect(await query('anon', `select name from storage.objects where bucket_id = 'staff-avatars'`)).toEqual([]);
    expect((await query(B.waiter2, `select name from storage.objects where bucket_id = 'staff-avatars' and name like $1`, [`${B.r.id}/%`])).length).toBe(1);
    await expectCode(query(A.r.owner, `insert into storage.objects (bucket_id, name) values ('menu-images', $1)`, [`${B.r.id}/items/evil/x-960.webp`]), 'new row violates row-level security policy for table "objects"');
    expect(await query(A.r.owner, `delete from storage.objects where bucket_id = 'menu-images' and name like $1 returning name`, [`${B.r.id}/%`])).toEqual([]);
    const [bucket] = await sql(`select public, allowed_mime_types, file_size_limit from storage.buckets where id = 'menu-images'`);
    expect(bucket.allowed_mime_types).not.toContain('image/svg+xml');
    expect(Number(bucket.file_size_limit)).toBe(1048576);
    void provisionRestaurant;
  });
});
