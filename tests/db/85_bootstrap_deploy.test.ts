// Prompt 3: one-time platform-admin bootstrap (D-62) and deployment-time key handling (D-61).
import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { serverKey } from '../../supabase/functions/_shared/core';
import { createPlatformAdmin, expectCode, fullFixture, nextPhone, pool, rpc } from './support/db';

describe('bootstrap_platform_admin (one-time, service role only)', () => {
  it('is not executable by anon or authenticated users, and refuses once an admin exists', async () => {
    const f = await fullFixture(await createPlatformAdmin());
    for (const who of ['anon' as const, f.r.owner, f.waiter1]) {
      await expect(rpc(who, 'bootstrap_platform_admin', { p_identifier: 'x@y.z', p_full_name: 'Hacker', p_phone: '01712345678' })).rejects.toThrow(/permission denied for function/);
      await expect(rpc(who, 'bootstrap_platform_admin_needed')).rejects.toThrow(/permission denied for function/);
    }
    expect(await rpc('service', 'bootstrap_platform_admin_needed')).toBe(false);
    await expectCode(rpc('service', 'bootstrap_platform_admin', { p_identifier: `${f.waiter1.phone.slice(1)}@auth.test`, p_full_name: 'Second', p_phone: f.waiter1.phone }), 'BOOTSTRAP_ALREADY_DONE');
  });

  it('on an empty platform: links an existing Auth user atomically, validates the identifier, then disables itself', async () => {
    // Simulate a fresh project inside a transaction that is rolled back (admins from other suites stay untouched).
    const c = await pool.connect();
    try {
      await c.query('begin');
      await c.query('set local session_replication_role = replica');   // bypass the no-delete trigger for this simulation only
      await c.query('delete from public.platform_admins');
      await c.query('set local session_replication_role = origin');
      const phone = nextPhone();
      const id = randomUUID();
      await c.query(`insert into auth.users (id, email, encrypted_password, email_confirmed_at) values ($1, $2, 'x', now())`, [id, `${phone.slice(1)}@auth.test`]);
      await c.query('set local role service_role');
      const call = async (identifier: string, name: string, p: string) => {
        await c.query('savepoint s');
        try {
          const r = await c.query('select public.bootstrap_platform_admin($1, $2, $3) as id', [identifier, name, p]);
          await c.query('release savepoint s');
          return r.rows[0].id as string;
        } catch (e) {
          await c.query('rollback to savepoint s');
          return `ERR:${(e as Error).message}`;
        }
      };
      expect((await c.query('select public.bootstrap_platform_admin_needed() as n')).rows[0].n).toBe(true);
      expect(await call('nobody@auth.test', 'Admin Person', phone)).toBe('ERR:USER_NOT_FOUND');
      expect(await call(`${phone.slice(1)}@auth.test`, 'Admin Person', '12345')).toBe('ERR:PHONE_INVALID');
      expect(await call(`${phone.slice(1)}@auth.test`, 'A', phone)).toBe('ERR:VALIDATION_FAILED');
      expect(await call(`${phone.slice(1)}@auth.test`, 'Admin Person', nextPhone())).toBe('ERR:VALIDATION_FAILED');   // identifier ≠ phone
      expect(await call(`${phone.slice(1)}@AUTH.test`, 'Admin Person', `0${phone.slice(4)}`)).toBe(id);              // local format accepted
      const [row] = (await c.query(`select up.full_name, up.phone, pa.note from public.platform_admins pa join public.user_profiles up on up.id = pa.user_id`)).rows;
      expect(row).toEqual({ full_name: 'Admin Person', phone, note: 'bootstrap' });
      expect((await c.query(`select count(*)::int as n from public.audit_logs where action = 'platform_admin.bootstrap' and entity_id = $1`, [id])).rows[0].n).toBe(1);
      expect((await c.query('select public.bootstrap_platform_admin_needed() as n')).rows[0].n).toBe(false);
      expect(await call(`${phone.slice(1)}@auth.test`, 'Admin Person', phone)).toBe('ERR:BOOTSTRAP_ALREADY_DONE');
    } finally {
      await c.query('rollback').catch(() => {});
      c.release();
    }
  });
});

describe('Edge Function server key selection (new secret keys vs legacy service_role)', () => {
  const saved = { ...process.env };
  afterEach(() => {
    for (const k of ['SUPABASE_SECRET_KEYS', 'SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY']) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });
  it('prefers SUPABASE_SECRET_KEYS.default, then the first named key, then the single-key variables', () => {
    delete process.env.SUPABASE_SECRET_KEY;
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'legacy-jwt';
    process.env.SUPABASE_SECRET_KEYS = JSON.stringify({ other: 'sb_secret_other', default: 'sb_secret_default' });
    expect(serverKey()).toBe('sb_secret_default');
    process.env.SUPABASE_SECRET_KEYS = JSON.stringify({ edge: 'sb_secret_edge' });
    expect(serverKey()).toBe('sb_secret_edge');
    process.env.SUPABASE_SECRET_KEYS = 'not json';
    expect(serverKey()).toBe('legacy-jwt');
    delete process.env.SUPABASE_SECRET_KEYS;
    expect(serverKey()).toBe('legacy-jwt');
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    expect(serverKey()).toBeNull();
  });
});
