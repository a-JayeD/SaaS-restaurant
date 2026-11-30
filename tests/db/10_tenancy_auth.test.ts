import { beforeAll, describe, expect, it } from 'vitest';
import {
  addStaff, addTables, createAuthUser, createPlatformAdmin, expectCode, json, provisionRestaurant, query, rpc,
  setupMenu, sql, uuid, type Restaurant, type TestUser,
} from './support/db';

let admin: TestUser;
let A: Restaurant;
let B: Restaurant;
let waiterA: TestUser & { membershipId: string };
let chefA: TestUser & { membershipId: string };
let menuB: Awaited<ReturnType<typeof setupMenu>>;

beforeAll(async () => {
  admin = await createPlatformAdmin();
  A = await provisionRestaurant(admin, { name: 'Restaurant A' });
  B = await provisionRestaurant(admin, { name: 'Restaurant B' });
  waiterA = await addStaff(A, 'waiter', 'Waiter A');
  chefA = await addStaff(A, 'chef', 'Chef A');
  await setupMenu(A);
  menuB = await setupMenu(B);
  await addTables(A);
  await addTables(B);
});

describe('provisioning and context (Module A/B)', () => {
  it('creates restaurant, owner profile, membership, settings, secrets and first fee record atomically', async () => {
    const [m] = await sql(`select role, status from public.restaurant_memberships where restaurant_id = $1 and user_id = $2`, [A.id, A.owner.id]);
    expect(m).toEqual({ role: 'owner', status: 'active' });
    const [s] = await sql(`select count(*)::int as n from public.restaurant_settings where restaurant_id = $1`, [A.id]);
    expect(s.n).toBe(1);
    const [f] = await sql(`select status, amount_due from public.subscription_records where restaurant_id = $1`, [A.id]);
    expect(f.status).toBe('unpaid');
    expect(f.amount_due).toBe('1500.00');
    const [a] = await sql(`select count(*)::int as n from public.audit_logs where action = 'restaurant.create' and restaurant_id = $1`, [A.id]);
    expect(a.n).toBe(1);
  });

  it('get_my_context routes the owner and lists workspaces', async () => {
    const ctx = await rpc(A.owner, 'get_my_context');
    expect(ctx.is_platform_admin).toBe(false);
    expect(ctx.workspaces).toHaveLength(1);
    expect(ctx.workspaces[0]).toMatchObject({ restaurant_id: A.id, role: 'owner', accessible: true, menu_code: A.menuCode });
    const adm = await rpc(admin, 'get_my_context');
    expect(adm.is_platform_admin).toBe(true);
    const w = await rpc(waiterA, 'get_my_context');
    expect(w.workspaces[0].role).toBe('waiter');
    expect(w.workspaces[0].menu_code).toBeNull();
  });

  it('refuses provisioning by a non-admin actor', async () => {
    const u = await createAuthUser();
    await expectCode(rpc('service', 'admin_provision_restaurant', {
      p_actor: A.owner.id, p_restaurant: json({ name: 'X', owner_name: 'Y', owner_phone: u.phone, contact_phone: '+8801711000000', address: 'Somewhere 1' }),
      p_owner_user_id: u.id, p_owner_profile: json({ full_name: 'Y Y' }),
    }), 'FORBIDDEN');
  });

  it('links an existing phone identity as owner of a second restaurant without a new account', async () => {
    const res = await rpc('service', 'admin_provision_restaurant', {
      p_actor: admin.id,
      p_restaurant: json({ name: 'Branch Two', owner_name: A.owner.name, owner_phone: A.owner.phone, contact_phone: '+8801711000000', address: 'Road 2, Uttara' }),
      p_owner_user_id: A.owner.id, p_owner_profile: json({ full_name: A.owner.name }),
    });
    expect(res.linked_existing).toBe(true);
    const ctx = await rpc(A.owner, 'get_my_context');
    expect(ctx.workspaces).toHaveLength(2);           // → workspace picker
  });

  it('prevents duplicate phone identities', async () => {
    const u = await createAuthUser();
    await expectCode(rpc('service', 'admin_provision_restaurant', {
      p_actor: admin.id,
      p_restaurant: json({ name: 'Dup', owner_name: 'Dup', owner_phone: waiterA.phone, contact_phone: '+8801711000000', address: 'Road 3, Dhanmondi' }),
      p_owner_user_id: u.id, p_owner_profile: json({ full_name: 'Dup Person' }),
    }), 'PHONE_ALREADY_REGISTERED');
  });
});

describe('staff management (Module C)', () => {
  it('refuses to add the same phone twice to one restaurant', async () => {
    await expectCode(rpc('service', 'link_or_create_membership', {
      p_actor: A.owner.id, p_restaurant_id: A.id, p_user_id: waiterA.id, p_role: 'chef', p_short_address: null,
      p_profile: json({ full_name: waiterA.name, phone: waiterA.phone }),
    }), 'PHONE_ALREADY_MEMBER');
  });

  it('only owners may create staff, and never owners', async () => {
    const u = await createAuthUser();
    await expectCode(rpc('service', 'link_or_create_membership', {
      p_actor: waiterA.id, p_restaurant_id: A.id, p_user_id: u.id, p_role: 'waiter', p_short_address: null,
      p_profile: json({ full_name: 'New Person', phone: u.phone }),
    }), 'FORBIDDEN');
    await expectCode(rpc('service', 'link_or_create_membership', {
      p_actor: A.owner.id, p_restaurant_id: A.id, p_user_id: u.id, p_role: 'owner', p_short_address: null,
      p_profile: json({ full_name: 'New Person', phone: u.phone }),
    }), 'FORBIDDEN');
  });

  it('applies the D-33 shared-account rule for password resets and identity changes', async () => {
    expect(await rpc('service', 'can_manage_account', { p_caller: A.owner.id, p_restaurant_id: A.id, p_target: waiterA.id })).toBe(true);
    // waiterA also joins restaurant B → owner A can no longer manage that account
    await rpc('service', 'link_or_create_membership', {
      p_actor: B.owner.id, p_restaurant_id: B.id, p_user_id: waiterA.id, p_role: 'waiter', p_short_address: null,
      p_profile: json({ full_name: waiterA.name, phone: waiterA.phone }),
    });
    expect(await rpc('service', 'can_manage_account', { p_caller: A.owner.id, p_restaurant_id: A.id, p_target: waiterA.id })).toBe(false);
    await expectCode(rpc('service', 'finish_password_reset', { p_actor: A.owner.id, p_target: waiterA.id, p_restaurant_id: A.id, p_must_change: false }),
      'CANNOT_MANAGE_SHARED_ACCOUNT');
    // The platform admin still can.
    expect(await rpc('service', 'can_manage_account', { p_caller: admin.id, p_restaurant_id: A.id, p_target: waiterA.id })).toBe(true);
    // Owners can never manage another owner or themselves through these paths.
    expect(await rpc('service', 'can_manage_account', { p_caller: A.owner.id, p_restaurant_id: A.id, p_target: A.owner.id })).toBe(false);
  });

  it('deactivating an employee blocks access immediately and revokes sessions when no access remains', async () => {
    const tmp = await addStaff(A, 'waiter', 'Temp Waiter');
    expect((await query(tmp, 'select id from public.restaurants')).length).toBe(1);
    await expectCode(rpc(tmp, 'set_membership_status', { p_membership_id: tmp.membershipId, p_status: 'inactive', p_reason: null }), 'FORBIDDEN');
    await rpc(A.owner, 'set_membership_status', { p_membership_id: tmp.membershipId, p_status: 'inactive', p_reason: 'left job' });
    expect(await query(tmp, 'select id from public.restaurants')).toEqual([]);
    await expectCode(rpc(tmp, 'get_table_overview', { p_restaurant_id: A.id }), 'FORBIDDEN');
    const [s] = await sql(`select count(*)::int as n from auth.sessions where user_id = $1`, [tmp.id]);
    expect(s.n).toBe(0);
    const ctx = await rpc(tmp, 'get_my_context');
    expect(ctx.workspaces[0].accessible).toBe(false);
  });

  it('a revoked session loses data access before its token expires', async () => {
    const tmp = await addStaff(A, 'chef', 'Session Chef');
    expect((await query(tmp, 'select id from public.menu_items')).length).toBeGreaterThan(0);
    await sql('delete from auth.sessions where user_id = $1', [tmp.id]);
    expect(await query(tmp, 'select id from public.menu_items')).toEqual([]);
    expect((await rpc(tmp, 'get_my_context')).session_revoked).toBe(true);
  });

  it('never removes the last active owner', async () => {
    const [m] = await sql(`select id from public.restaurant_memberships where restaurant_id = $1 and role = 'owner'`, [B.id]);
    await expectCode(rpc(admin, 'set_membership_status', { p_membership_id: m.id, p_status: 'inactive', p_reason: 'test' }), 'LAST_OWNER');
    await expectCode(rpc(B.owner, 'set_membership_status', { p_membership_id: m.id, p_status: 'inactive', p_reason: 'test' }), 'FORBIDDEN');
  });

  it('owners edit staff role (waiter ↔ chef) but cannot promote anyone to owner', async () => {
    await query(A.owner, `update public.restaurant_memberships set role = 'waiter' where id = $1`, [chefA.membershipId]);
    const [m] = await sql(`select role from public.restaurant_memberships where id = $1`, [chefA.membershipId]);
    expect(m.role).toBe('waiter');
    await query(A.owner, `update public.restaurant_memberships set role = 'chef' where id = $1`, [chefA.membershipId]);
    await expectCode(query(A.owner, `update public.restaurant_memberships set role = 'owner' where id = $1`, [chefA.membershipId]),
      'new row violates row-level security policy for table "restaurant_memberships"');
  });

  it('owner sees staff phones; waiters only see the directory (names, no phones)', async () => {
    const ownerView = await query(A.owner, `select phone from public.user_profiles where id = $1`, [chefA.id]);
    expect(ownerView).toHaveLength(1);
    const waiterView = await query(waiterA, `select phone from public.user_profiles where id = $1`, [chefA.id]);
    expect(waiterView).toEqual([]);
    const dir = await rpc(waiterA, 'get_member_directory', { p_restaurant_id: A.id });
    expect(dir.some((d: any) => d.user_id === chefA.id && d.phone === undefined)).toBe(true);
  });
});

describe('tenant isolation (T1, T2)', () => {
  const tables = ['restaurants', 'restaurant_settings', 'restaurant_memberships', 'menu_categories', 'menu_items', 'restaurant_tables',
    'table_sessions', 'orders', 'order_items', 'bills', 'bill_items', 'payments', 'due_records', 'direct_sales', 'subscription_records',
    'notifications', 'audit_logs', 'order_item_adjustments', 'order_status_events'];

  it('owner of A reads zero rows of B in every tenant table', async () => {
    for (const t of tables) {
      const rows = await query(A.owner, `select 1 from public.${t} where ${t === 'restaurants' ? 'id' : 'restaurant_id'} = $1`, [B.id]);
      expect(rows, t).toEqual([]);
    }
  });

  it('owner of A cannot write into B, even with B-owned parents', async () => {
    await expectCode(query(A.owner, `insert into public.menu_items (restaurant_id, category_id, name_en, price) values ($1, $2, 'Hack', 1)`, [B.id, menuB.categoryId]),
      'new row violates row-level security policy for table "menu_items"');
    // A-owned row pointing at B's category is rejected by the composite FK (D-41).
    await expect(query(A.owner, `insert into public.menu_items (restaurant_id, category_id, name_en, price) values ($1, $2, 'Hack', 1)`, [A.id, menuB.categoryId]))
      .rejects.toThrow(/fk_menu_items_category/);
    const r = await query(A.owner, `update public.menu_items set price = 1 where restaurant_id = $1 returning id`, [B.id]);
    expect(r).toEqual([]);
  });

  it('RPCs refuse cross-tenant targets', async () => {
    await expectCode(rpc(A.owner, 'report_sales_summary', { p_restaurant_id: B.id }), 'FORBIDDEN');
    const onlyA = await addStaff(A, 'waiter', 'Only A');   // (waiterA legitimately joined B in an earlier test)
    await expectCode(rpc(onlyA, 'get_table_overview', { p_restaurant_id: B.id }), 'FORBIDDEN');
    const [t] = await sql(`select id from public.restaurant_tables where restaurant_id = $1 limit 1`, [B.id]);
    await expectCode(rpc(onlyA, 'place_order', {
      p_restaurant_id: B.id, p_table_id: t.id, p_items: json([{ menu_item_id: menuB.items.burger.id, quantity: 1 }]), p_note: null, p_idempotency_key: uuid(),
    }), 'FORBIDDEN');
  });

  it('platform admin has no access to tenant financial tables (D-16)', async () => {
    for (const t of ['orders', 'bills', 'payments', 'due_records', 'menu_items']) {
      expect(await query(admin, `select 1 from public.${t}`), t).toEqual([]);
    }
    expect((await query(admin, `select id from public.restaurants`)).length).toBeGreaterThanOrEqual(2);
  });

  it('suspending a restaurant blocks all staff immediately; restoring resumes', async () => {
    await expectCode(rpc(A.owner, 'admin_set_restaurant_status', { p_restaurant_id: A.id, p_status: 'suspended', p_reason: 'test' }), 'FORBIDDEN');
    await rpc(admin, 'admin_set_restaurant_status', { p_restaurant_id: A.id, p_status: 'suspended', p_reason: 'Fee unpaid' });
    expect(await query(chefA, 'select id from public.menu_items')).toEqual([]);
    await expectCode(rpc(A.owner, 'report_sales_summary', { p_restaurant_id: A.id }), 'RESTAURANT_INACTIVE');
    expect(await rpc('anon', 'get_public_menu', { p_menu_code: A.menuCode })).toEqual({ status: 'unavailable' });
    await rpc(admin, 'admin_set_restaurant_status', { p_restaurant_id: A.id, p_status: 'active', p_reason: 'Paid' });
    expect((await query(chefA, 'select id from public.menu_items')).length).toBeGreaterThan(0);
  });

  it('storage policies only allow owners to write under their own restaurant prefix', async () => {
    await query(A.owner, `insert into storage.objects (bucket_id, name) values ('menu-images', $1)`, [`${A.id}/items/x/abc-960.webp`]);
    await expectCode(query(A.owner, `insert into storage.objects (bucket_id, name) values ('menu-images', $1)`, [`${B.id}/items/x/abc-960.webp`]),
      'new row violates row-level security policy for table "objects"');
    await expectCode(query(waiterA, `insert into storage.objects (bucket_id, name) values ('menu-images', $1)`, [`${A.id}/items/y/abc-960.webp`]),
      'new row violates row-level security policy for table "objects"');
    await expectCode(query(A.owner, `insert into storage.objects (bucket_id, name) values ('menu-images', 'not-a-uuid/x.webp')`),
      'new row violates row-level security policy for table "objects"');
  });
});
