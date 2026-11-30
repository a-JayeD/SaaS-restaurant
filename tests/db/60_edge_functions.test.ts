// Runs the REAL Edge Function handlers (supabase/functions/_shared/handlers.ts) against the real database
// functions. Only the Supabase Auth admin API is faked (users are written to auth.users with bcrypt, like GoTrue).
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { serve, type AdminLike } from '../../supabase/functions/_shared/core';
import { handlers } from '../../supabase/functions/_shared/handlers';
import { createPlatformAdmin, json, provisionRestaurant, rpc, sql, type TestUser } from './support/db';

process.env.AUTH_IDENTIFIER_DOMAIN = 'auth.test';
process.env.ALLOWED_ORIGINS = 'https://app.example.com';

const tokens = new Map<string, string>();   // fake JWT → user id
function tokenFor(userId: string) {
  const t = `tok-${randomUUID()}`;
  tokens.set(t, userId);
  return t;
}

const fakeAdmin: AdminLike = {
  rpc: async (fn, args = {}) => {
    const wrapped = Object.fromEntries(Object.entries(args).map(([k, v]) => [k, v !== null && typeof v === 'object' ? json(v) : v]));
    try {
      return { data: await rpc('service', fn, wrapped), error: null };
    } catch (e) {
      return { data: null, error: { message: (e as Error).message, details: (e as { detail?: string }).detail } };
    }
  },
  auth: {
    getUser: async (jwt) => (tokens.has(jwt) ? { data: { user: { id: tokens.get(jwt)! } }, error: null } : { data: { user: null }, error: { message: 'invalid JWT' } }),
    admin: {
      createUser: async ({ email, password, user_metadata }) => {
        const exists = await sql('select 1 from auth.users where lower(email) = lower($1)', [email]);
        if (exists.length) return { data: { user: null }, error: { message: 'A user with this email address has already been registered' } };
        const id = randomUUID();
        await sql(`insert into auth.users (id, email, encrypted_password, email_confirmed_at, raw_user_meta_data)
                   values ($1, $2, extensions.crypt($3, extensions.gen_salt('bf', 4)), now(), $4)`, [id, email, password, JSON.stringify(user_metadata ?? {})]);
        return { data: { user: { id } }, error: null };
      },
      updateUserById: async (id, attrs) => {
        if (attrs.password) await sql(`update auth.users set encrypted_password = extensions.crypt($2, extensions.gen_salt('bf', 4)) where id = $1`, [id, attrs.password]);
        if (attrs.email) await sql('update auth.users set email = $2 where id = $1', [id, attrs.email]);
        return { data: {}, error: null };
      },
      deleteUser: async (id) => {
        await sql('delete from auth.users where id = $1', [id]);
        return { data: {}, error: null };
      },
    },
  },
};

async function call(name: string, caller: string | null, body: unknown, origin = 'https://app.example.com') {
  const fn = serve(handlers[name], { admin: () => fakeAdmin });
  const headers: Record<string, string> = { 'content-type': 'application/json', origin };
  if (caller) headers.authorization = `Bearer ${tokenFor(caller)}`;
  const res = await fn(new Request(`https://edge.local/functions/v1/${name}`, { method: 'POST', headers, body: JSON.stringify(body) }));
  return { status: res.status, body: await res.json() as any, headers: res.headers };
}

async function passwordWorks(phone: string, password: string) {
  const [r] = await sql(`select encrypted_password = extensions.crypt($2, encrypted_password) as ok from auth.users where email = $1`, [`${phone.slice(1)}@auth.test`, password]);
  return !!r?.ok;
}

let admin: TestUser;
beforeAll(async () => {
  admin = await createPlatformAdmin();
});

describe('admin-create-restaurant (FR-ADM-01/02)', () => {
  it('refuses unauthenticated callers, non-admins and foreign origins', async () => {
    expect((await call('admin-create-restaurant', null, {})).status).toBe(401);
    const r = await provisionRestaurant(admin);
    expect((await call('admin-create-restaurant', r.owner.id, { restaurant: {} })).body.error.code).toBe('FORBIDDEN');
    expect((await call('admin-create-restaurant', admin.id, {}, 'https://evil.example')).status).toBe(403);
  });

  it('creates restaurant + owner login + membership atomically and returns the temporary password once', async () => {
    const phone = '+8801911' + String(Math.floor(Math.random() * 1e6)).padStart(6, '0');
    const res = await call('admin-create-restaurant', admin.id, {
      restaurant: { name: 'Edge Kitchen', ownerName: 'Nusrat Jahan', ownerPhone: '0' + phone.slice(4), contactPhone: '02-9001234', address: 'Gulshan 2, Dhaka', monthlyFee: 2000 },
      ownerPassword: null,
    });
    expect(res.status).toBe(201);
    expect(res.body.menuCode).toMatch(/^[a-hj-km-np-z2-9]{7}$/);
    expect(res.body.owner).toMatchObject({ phone, linkedExisting: false });
    expect(res.body.temporaryPassword).toHaveLength(8);
    expect(await passwordWorks(phone, res.body.temporaryPassword)).toBe(true);
    const [m] = await sql(`select m.role, up.must_change_password, r.contact_phone from public.restaurant_memberships m
                            join public.user_profiles up on up.id = m.user_id join public.restaurants r on r.id = m.restaurant_id
                            where m.restaurant_id = $1`, [res.body.restaurantId]);
    expect(m).toEqual({ role: 'owner', must_change_password: true, contact_phone: '+88029001234' });
  });

  it('links an existing phone identity instead of creating a conflicting account', async () => {
    const existing = await provisionRestaurant(admin);
    const before = await sql('select count(*)::int as n from auth.users');
    const res = await call('admin-create-restaurant', admin.id, {
      restaurant: { name: 'Second Branch', ownerName: existing.owner.name, ownerPhone: existing.owner.phone, contactPhone: existing.owner.phone, address: 'Banani, Dhaka', monthlyFee: 0 },
      ownerPassword: 'ignored-password',
    });
    expect(res.status).toBe(201);
    expect(res.body.owner.linkedExisting).toBe(true);
    expect(res.body.temporaryPassword).toBeNull();
    const after = await sql('select count(*)::int as n from auth.users');
    expect(after[0].n).toBe(before[0].n);
  });

  it('compensates: a DB failure after the Auth user was created leaves no orphan login', async () => {
    const phone = '+8801922' + String(Math.floor(Math.random() * 1e6)).padStart(6, '0');
    const res = await call('admin-create-restaurant', admin.id, {
      restaurant: { name: 'Broken Date', ownerName: 'Test Owner', ownerPhone: phone, contactPhone: phone, address: 'Mohakhali, Dhaka', monthlyFee: 0, accountCreatedOn: '2026-02-30' },
    });
    expect(res.status).toBeGreaterThanOrEqual(400);
    const orphans = await sql('select 1 from auth.users where email = $1', [`${phone.slice(1)}@auth.test`]);
    expect(orphans).toEqual([]);
  });
});

describe('staff accounts (FR-OWN-STAFF-01…04, D-33)', () => {
  it('owner creates a waiter and a chef; they can log in; duplicates and wrong roles are refused', async () => {
    const r = await provisionRestaurant(admin);
    const phone = '+8801533' + String(Math.floor(Math.random() * 1e6)).padStart(6, '0');
    const w = await call('staff-create', r.owner.id, { restaurantId: r.id, role: 'waiter', fullName: 'Rubel', phone, shortAddress: 'Mirpur 10' });
    expect(w.status).toBe(201);
    expect(w.body.temporaryPassword).toMatch(/^\d{6}$/);
    expect(await passwordWorks(phone, w.body.temporaryPassword)).toBe(true);
    const ctx = await rpc({ id: w.body.userId, phone, name: 'Rubel', sessionId: randomUUID() }, 'get_my_context');
    expect(ctx.workspaces[0]).toMatchObject({ role: 'waiter', restaurant_id: r.id });

    const chef = await call('staff-create', r.owner.id, { restaurantId: r.id, role: 'chef', fullName: 'Selim', phone: phone.replace('1533', '1544'), password: 'kitchen1' });
    expect(chef.status).toBe(201);
    expect(await passwordWorks(phone.replace('1533', '1544'), 'kitchen1')).toBe(true);

    expect((await call('staff-create', r.owner.id, { restaurantId: r.id, role: 'chef', fullName: 'Rubel', phone })).body.error.code).toBe('PHONE_ALREADY_MEMBER');
    expect((await call('staff-create', r.owner.id, { restaurantId: r.id, role: 'owner', fullName: 'X Y', phone: '+8801599999999' })).status).toBe(400);
    const other = await provisionRestaurant(admin);
    expect((await call('staff-create', other.owner.id, { restaurantId: r.id, role: 'waiter', fullName: 'X Y', phone: '+8801599999998' })).status).toBe(403);
    expect((await call('staff-create', r.owner.id, { restaurantId: r.id, role: 'waiter', fullName: 'X Y', phone: '12345' })).body.error.code).toBe('PHONE_INVALID');
  });

  it('owner resets a staff password (sessions revoked) and changes the login phone; shared accounts are refused', async () => {
    const r = await provisionRestaurant(admin);
    const phone = '+8801655' + String(Math.floor(Math.random() * 1e6)).padStart(6, '0');
    const w = await call('staff-create', r.owner.id, { restaurantId: r.id, role: 'waiter', fullName: 'Jamal', phone });
    await sql('insert into auth.sessions (id, user_id) values ($1, $2)', [randomUUID(), w.body.userId]);
    const reset = await call('staff-reset-password', r.owner.id, { restaurantId: r.id, userId: w.body.userId, mustChange: true });
    expect(reset.status).toBe(200);
    expect(await passwordWorks(phone, reset.body.temporaryPassword)).toBe(true);
    expect(await passwordWorks(phone, w.body.temporaryPassword)).toBe(false);
    expect((await sql('select count(*)::int as n from auth.sessions where user_id = $1', [w.body.userId]))[0].n).toBe(0);
    expect((await sql('select must_change_password from public.user_profiles where id = $1', [w.body.userId]))[0].must_change_password).toBe(true);

    const newPhone = phone.replace('1655', '1766');
    const upd = await call('staff-update-identity', r.owner.id, { restaurantId: r.id, userId: w.body.userId, phone: newPhone, fullName: 'Jamal Uddin' });
    expect(upd.status).toBe(200);
    expect(upd.body.phone_changed).toBe(true);
    expect(await passwordWorks(newPhone, reset.body.temporaryPassword)).toBe(true);
    expect((await sql('select phone, full_name from public.user_profiles where id = $1', [w.body.userId]))[0]).toEqual({ phone: newPhone, full_name: 'Jamal Uddin' });

    // The same person joins another restaurant → owner of r may no longer manage the account (D-33)
    const other = await provisionRestaurant(admin);
    await call('staff-create', other.owner.id, { restaurantId: other.id, role: 'waiter', fullName: 'Jamal Uddin', phone: newPhone });
    expect((await call('staff-reset-password', r.owner.id, { restaurantId: r.id, userId: w.body.userId })).body.error.code).toBe('CANNOT_MANAGE_SHARED_ACCOUNT');
    expect((await call('staff-update-identity', r.owner.id, { restaurantId: r.id, userId: w.body.userId, fullName: 'Hacked' })).body.error.code).toBe('CANNOT_MANAGE_SHARED_ACCOUNT');
  });
});

describe('admin-reset-owner-password (FR-ADM-07) and additional owners', () => {
  it('resets an owner password with must-change and refuses non-owner targets', async () => {
    const r = await provisionRestaurant(admin);
    const res = await call('admin-reset-owner-password', admin.id, { restaurantId: r.id, userId: r.owner.id });
    expect(res.status).toBe(200);
    expect(await passwordWorks(r.owner.phone, res.body.temporaryPassword)).toBe(true);
    expect((await sql('select must_change_password from public.user_profiles where id = $1', [r.owner.id]))[0].must_change_password).toBe(true);
    const w = await call('staff-create', r.owner.id, { restaurantId: r.id, role: 'waiter', fullName: 'Waiter X', phone: '+8801877' + String(Math.floor(Math.random() * 1e6)).padStart(6, '0') });
    expect((await call('admin-reset-owner-password', admin.id, { restaurantId: r.id, userId: w.body.userId })).status).toBe(404);
    expect((await call('admin-reset-owner-password', r.owner.id, { restaurantId: r.id, userId: r.owner.id })).status).toBe(403);
    const audit = await sql(`select count(*)::int as n from public.audit_logs where action = 'owner.password_reset' and entity_id = $1`, [r.owner.id]);
    expect(audit[0].n).toBe(1);
  });

  it('platform admin can add a second owner; owners cannot', async () => {
    const r = await provisionRestaurant(admin);
    const phone = '+8801988' + String(Math.floor(Math.random() * 1e6)).padStart(6, '0');
    const res = await call('staff-create', admin.id, { restaurantId: r.id, role: 'owner', fullName: 'Co Owner', phone });
    expect(res.status).toBe(201);
    expect(res.body.temporaryPassword).toHaveLength(8);
    const owners = await sql(`select count(*)::int as n from public.restaurant_memberships where restaurant_id = $1 and role = 'owner' and status = 'active'`, [r.id]);
    expect(owners[0].n).toBe(2);
  });
});
