import { describe, expect, it } from 'vitest';
import { sql, query, expectCode, rpc, createPlatformAdmin, provisionRestaurant } from './support/db';

describe('schema and default privileges', () => {
  it('has RLS enabled on every public table', async () => {
    const rows = await sql(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
                            where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`);
    expect(rows).toEqual([]);
  });

  it('gives anon no table privileges at all', async () => {
    const rows = await sql(`select table_name, privilege_type from information_schema.role_table_grants
                            where grantee = 'anon' and table_schema = 'public'`);
    expect(rows).toEqual([]);
  });

  it('lets anon execute only get_public_menu in public', async () => {
    const rows = await sql(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                            where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')`);
    expect(rows.map((r) => r.proname)).toEqual(['get_public_menu']);
  });

  it('never grants insert/update/delete on financial tables to authenticated', async () => {
    const rows = await sql(`select table_name, privilege_type from information_schema.role_table_grants
                            where grantee = 'authenticated' and table_schema = 'public'
                              and table_name in ('orders','order_items','bills','bill_items','payments','due_records','direct_sales',
                                                 'table_sessions','order_item_adjustments','order_status_events','audit_logs')
                              and privilege_type <> 'SELECT'`);
    expect(rows).toEqual([]);
  });

  it('keeps service-role-only functions away from authenticated', async () => {
    for (const fn of ['admin_provision_restaurant', 'link_or_create_membership', 'can_manage_account', 'finish_password_reset', 'apply_identity_update', 'lookup_phone_identity']) {
      const [r] = await sql(`select bool_or(has_function_privilege('authenticated', p.oid, 'execute')) as ok
                             from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = $1`, [fn]);
      expect(r.ok, fn).toBe(false);
    }
  });

  it('every SECURITY DEFINER function pins search_path', async () => {
    const rows = await sql(`select n.nspname || '.' || p.proname as fn from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                            where n.nspname in ('public','app') and p.prosecdef
                              and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')`);
    expect(rows).toEqual([]);
  });

  it('denies anon every table read', async () => {
    await expectCode(query('anon', 'select * from public.restaurants'), 'permission denied for table restaurants');
    await expectCode(query('anon', 'select * from public.menu_items'), 'permission denied for table menu_items');
  });

  it('blocks DELETE on history tables even for the superuser', async () => {
    const admin = await createPlatformAdmin();
    const r = await provisionRestaurant(admin);
    await expectCode(sql('delete from public.restaurants where id = $1', [r.id]), 'HISTORY_IS_IMMUTABLE');
    await expectCode(sql('delete from public.audit_logs'), 'HISTORY_IS_IMMUTABLE');
  });

  it('keeps the menu code immutable', async () => {
    const admin = await createPlatformAdmin();
    const r = await provisionRestaurant(admin);
    expect(r.menuCode).toMatch(/^[a-hj-km-np-z2-9]{7}$/);
    await expectCode(sql(`update public.restaurants set menu_code = 'abcdefg' where id = $1`, [r.id]), 'IMMUTABLE_FIELD');
  });

  it('computes business dates with the 04:00 Asia/Dhaka boundary (D-13)', async () => {
    const admin = await createPlatformAdmin();
    const r = await provisionRestaurant(admin);
    // 01:30 Dhaka on 1 Dec = 19:30 UTC on 30 Nov → belongs to business day 30 Nov.
    const [a] = await sql(`select app.business_date($1, '2026-11-30T19:30:00Z')::text as d`, [r.id]);
    expect(a.d).toBe('2026-11-30');
    // 04:30 Dhaka on 1 Dec = 22:30 UTC → business day 1 Dec.
    const [b] = await sql(`select app.business_date($1, '2026-11-30T22:30:00Z')::text as d`, [r.id]);
    expect(b.d).toBe('2026-12-01');
  });

  it('has the five menu templates seeded', async () => {
    const rows = await sql(`select key from public.menu_templates order by sort_order`);
    expect(rows.map((r) => r.key)).toEqual(['classic', 'modern_cards', 'minimal', 'premium_dark', 'bengali_heritage']);
    expect(await rpc('anon', 'get_public_menu', { p_menu_code: 'zzzzzzz' })).toEqual({ status: 'unavailable' });
  });
});
