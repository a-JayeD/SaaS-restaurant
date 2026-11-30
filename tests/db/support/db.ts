import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { inject } from 'vitest';

// Numeric columns come back as strings by default; tests compare money as strings or Number() explicitly.
export const pool = new pg.Pool({ connectionString: inject('databaseUrl'), max: 12 });

export type TestUser = { id: string; phone: string; name: string; sessionId: string };
export type Restaurant = { id: string; menuCode: string; owner: TestUser };

let phoneCounter = Math.floor(Math.random() * 9_000_000);
export function nextPhone(): string {
  phoneCounter += 1;
  const tail = String(10_000_000 + (phoneCounter % 89_999_999)).slice(-8);
  return `+8801${7}${tail}`;
}

/** Superuser query (fixtures only). */
export async function sql<T = any>(text: string, params: unknown[] = []): Promise<T[]> {
  const r = await pool.query(text, params);
  return r.rows as T[];
}

export class Json {
  constructor(public value: unknown) {}
}
export const json = (v: unknown) => new Json(v);

type Actor = TestUser | 'anon' | 'service';

async function withActor<T>(actor: Actor, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('begin');
    if (actor === 'anon') {
      await c.query(`select set_config('request.jwt.claims', '{"role":"anon"}', true)`);
      await c.query('set local role anon');
    } else if (actor === 'service') {
      await c.query(`select set_config('request.jwt.claims', '{"role":"service_role"}', true)`);
      await c.query('set local role service_role');
    } else {
      await c.query(`select set_config('request.jwt.claims', $1, true)`, [
        JSON.stringify({ sub: actor.id, role: 'authenticated', session_id: actor.sessionId, aal: 'aal1' }),
      ]);
      await c.query('set local role authenticated');
    }
    const result = await fn(c);
    await c.query('commit');
    return result;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

/** Run a query as an API role (RLS applies). */
export function query<T = any>(actor: Actor, text: string, params: unknown[] = []): Promise<T[]> {
  return withActor(actor, async (c) => (await c.query(text, params)).rows as T[]);
}

/** Call public.<fn>(named args) as an API role. Json-wrapped values are sent as jsonb. */
export function rpc<T = any>(actor: Actor, fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const keys = Object.keys(args);
  const params: unknown[] = [];
  const parts = keys.map((k, i) => {
    const v = args[k];
    if (v instanceof Json) {
      params.push(v.value === null ? null : JSON.stringify(v.value));
      return `${k} => $${i + 1}::jsonb`;
    }
    params.push(v);
    return `${k} => $${i + 1}`;
  });
  return withActor(actor, async (c) => {
    const r = await c.query(`select public.${fn}(${parts.join(', ')}) as r`, params);
    return r.rows[0].r as T;
  });
}

export async function expectCode(p: Promise<unknown>, code: string): Promise<void> {
  try {
    await p;
  } catch (e) {
    const msg = (e as Error).message;
    if (msg !== code) throw new Error(`Expected error ${code}, got: ${msg}`, { cause: e });
    return;
  }
  throw new Error(`Expected error ${code}, but the call succeeded`);
}

export async function createAuthUser(name?: string, phone?: string): Promise<TestUser> {
  const id = randomUUID();
  const sessionId = randomUUID();
  const p = phone ?? nextPhone();
  await sql(
    `insert into auth.users (id, email, encrypted_password, email_confirmed_at) values ($1, $2, 'x', now())`,
    [id, `${p.slice(1)}@auth.test`],
  );
  await sql(`insert into auth.sessions (id, user_id) values ($1, $2)`, [sessionId, id]);
  return { id, phone: p, name: name ?? `User ${p.slice(-4)}`, sessionId };
}

export async function createPlatformAdmin(): Promise<TestUser> {
  const u = await createAuthUser('Platform Admin');
  await sql(`insert into public.user_profiles (id, full_name, phone) values ($1, $2, $3)`, [u.id, u.name, u.phone]);
  await sql(`insert into public.platform_admins (user_id, note) values ($1, 'test')`, [u.id]);
  return u;
}

export async function provisionRestaurant(admin: TestUser, opts: { name?: string; monthlyFee?: number } = {}): Promise<Restaurant> {
  const owner = await createAuthUser('Owner ' + Math.random().toString(36).slice(2, 6));
  const res = await rpc(admin === undefined ? 'service' : 'service', 'admin_provision_restaurant', {
    p_actor: admin.id,
    p_restaurant: json({
      name: opts.name ?? 'Test Kitchen ' + Math.random().toString(36).slice(2, 7),
      owner_name: owner.name,
      owner_phone: owner.phone,
      contact_phone: '+8801711000000',
      address: 'Road 10, Mirpur 1, Dhaka',
      monthly_fee: opts.monthlyFee ?? 1500,
    }),
    p_owner_user_id: owner.id,
    p_owner_profile: json({ full_name: owner.name, must_change_password: false }),
  });
  return { id: res.restaurant_id, menuCode: res.menu_code, owner };
}

export async function addStaff(r: Restaurant, role: 'waiter' | 'chef', name?: string): Promise<TestUser & { membershipId: string }> {
  const u = await createAuthUser(name ?? `${role} ${Math.random().toString(36).slice(2, 5)}`);
  const res = await rpc('service', 'link_or_create_membership', {
    p_actor: r.owner.id,
    p_restaurant_id: r.id,
    p_user_id: u.id,
    p_role: role,
    p_short_address: 'Mirpur',
    p_profile: json({ full_name: u.name, phone: u.phone }),
  });
  return { ...u, membershipId: res.membership_id };
}

export type Menu = { categoryId: string; items: Record<string, { id: string; price: number }> };

/** Owner creates a category and items through direct (RLS-guarded) table writes, like the app does. */
export async function setupMenu(r: Restaurant, items: Record<string, number> = { burger: 250, momo: 180, water: 20, coffee: 120 }): Promise<Menu> {
  const [cat] = await query(r.owner, `insert into public.menu_categories (restaurant_id, name_bn, name_en) values ($1, 'খাবার', 'Food') returning id`, [r.id]);
  const out: Menu = { categoryId: cat.id, items: {} };
  let i = 0;
  for (const [key, price] of Object.entries(items)) {
    const [row] = await query(
      r.owner,
      `insert into public.menu_items (restaurant_id, category_id, name_bn, name_en, price, sort_order) values ($1, $2, $3, $4, $5, $6) returning id`,
      [r.id, cat.id, key + ' বাংলা', key, price, i++],
    );
    out.items[key] = { id: row.id, price };
  }
  return out;
}

export async function addTables(r: Restaurant, labels: string[] = ['01', '02', '03']): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const [i, label] of labels.entries()) {
    const [row] = await query(r.owner, `insert into public.restaurant_tables (restaurant_id, label, sort_order) values ($1, $2, $3) returning id`, [r.id, label, i]);
    out[label] = row.id;
  }
  return out;
}

export function placeOrder(waiter: TestUser, r: Restaurant, tableId: string, items: { id: string; qty: number; keys?: string[]; note?: string }[], key = randomUUID()) {
  return rpc(waiter, 'place_order', {
    p_restaurant_id: r.id,
    p_table_id: tableId,
    p_items: json(items.map((i) => ({ menu_item_id: i.id, quantity: i.qty, customization_keys: i.keys ?? [], note: i.note ?? null }))),
    p_note: null,
    p_idempotency_key: key,
  });
}

export const uuid = randomUUID;

/** A full fixture: restaurant + menu + tables + 2 waiters + chef. */
export async function fullFixture(admin?: TestUser) {
  const a = admin ?? (await createPlatformAdmin());
  const r = await provisionRestaurant(a);
  const menu = await setupMenu(r);
  const tables = await addTables(r);
  const waiter1 = await addStaff(r, 'waiter', 'Rahim');
  const waiter2 = await addStaff(r, 'waiter', 'Karim');
  const chef = await addStaff(r, 'chef', 'Selim');
  return { admin: a, r, menu, tables, waiter1, waiter2, chef };
}

/** Fixture surgery on one connection with triggers bypassed (session_replication_role = replica). */
export async function withTriggersDisabled(fn: (c: pg.PoolClient) => Promise<void>) {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query('set local session_replication_role = replica');
    await fn(c);
    await c.query('commit');
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
