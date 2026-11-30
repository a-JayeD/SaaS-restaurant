// Prompt 3 §13 (backup & recovery): verifies the RESTORE LOGIC documented in docs/BACKUP_AND_RECOVERY.md.
// A populated database is exported table by table (the equivalent of `pg_dump --data-only` for schema public +
// auth.users), a brand-new database is built from the migrations (like a new Supabase project after `db push`), and the
// data is loaded the documented way: one transaction, session_replication_role = replica (bypasses the no-delete /
// immutability triggers and FK ordering), seeded rows replaced. Then every table is compared and the app keeps working
// (new bill numbers continue without gaps, tenant RLS still holds).
// Not covered here: the pg_dump/psql binaries themselves (not installed on the development machine) and Storage files.
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, inject } from 'vitest';
import { applySchema } from './support/global-setup';
import { createPlatformAdmin, fullFixture, json, placeOrder, rpc, uuid } from './support/db';

const srcUrl = inject('databaseUrl');
const targetUrl = srcUrl.replace(/\/[^/?]+(\?.*)?$/, '/restaurant_os_restore_test');
const serverUrl = srcUrl.replace(/\/[^/?]+(\?.*)?$/, '/postgres');
let src: pg.Pool;
let dst: pg.Pool;
let F: Awaited<ReturnType<typeof fullFixture>>;
let lastBillNo = 0;

type Dump = { table: string; columns: string[]; identity: string[]; rows: string[] };   // rows in PostgreSQL's row text format (exact, like COPY)

async function dumpTable(pool: pg.Pool, schema: string, table: string): Promise<Dump> {
  const meta = await pool.query(
    `select attname, attidentity from pg_attribute where attrelid = $1::regclass and attnum > 0 and not attisdropped and attgenerated = '' order by attnum`,
    [`${schema}.${table}`],
  );
  const rows = await pool.query(`select coalesce(array_agg(t::text), '{}') as rows from ${schema}.${table} t`);
  return {
    table: `${schema}.${table}`,
    columns: meta.rows.map((r) => r.attname as string),
    identity: meta.rows.filter((r) => r.attidentity).map((r) => r.attname as string),
    rows: rows.rows[0].rows,
  };
}

async function publicTables(pool: pg.Pool): Promise<string[]> {
  const r = await pool.query(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
                              where n.nspname = 'public' and c.relkind = 'r' order by c.relname`);
  return r.rows.map((x) => x.relname as string);
}

async function fingerprint(pool: pg.Pool, table: string) {
  const r = await pool.query(`select count(*)::int as n, md5(coalesce(string_agg(t::text, '|' order by t::text), '')) as h from ${table} t`);
  return r.rows[0] as { n: number; h: string };
}

beforeAll(async () => {
  // 1. A restaurant with real operational and financial history in the SOURCE database.
  F = await fullFixture(await createPlatformAdmin());
  for (const [t, qty] of [['01', 2], ['02', 1], ['03', 3]] as const) {
    const o = await placeOrder(F.waiter1, F.r, F.tables[t], [{ id: F.menu.items.burger.id, qty }, { id: F.menu.items.water.id, qty: 1 }]);
    const bill = await rpc(F.waiter1, 'create_bill', { p_session_id: o.session_id, p_order_ids: [o.order_id], p_adjustments: json(null), p_approval_grant_id: null, p_idempotency_key: uuid() });
    lastBillNo = Math.max(lastBillNo, bill.bill_no);
    const total = 250 * qty + 20;
    await rpc(F.waiter2, 'settle_bill', { p_bill_id: bill.bill_id, p_payments: json([{ amount: t === '03' ? total - 100 : total, method: 'cash' }]), p_due: json(t === '03' ? { reason: 'Regular customer' } : null), p_idempotency_key: uuid() });
  }
  src = new pg.Pool({ connectionString: srcUrl, max: 2 });

  // 2. A brand-new database built only from the migrations (= new Supabase project after `supabase db push`).
  const admin = new pg.Client({ connectionString: serverUrl });
  await admin.connect();
  await admin.query('drop database if exists restaurant_os_restore_test');
  await admin.query("create database restaurant_os_restore_test encoding 'UTF8' template template0");
  await admin.end();
  await applySchema(targetUrl);
  dst = new pg.Pool({ connectionString: targetUrl, max: 2 });
});

afterAll(async () => {
  await src?.end();
  await dst?.end();
});

describe('backup → restore into a fresh project', () => {
  it('restores every public table and the login accounts exactly, and the app keeps working', async () => {
    // 3. "Backup": data of every public table + auth.users (passwords stay bcrypt hashes; sessions are not needed).
    const tables = await publicTables(src);
    expect(tables.length).toBeGreaterThan(25);
    const dumps = [await dumpTable(src, 'auth', 'users'), ...(await Promise.all(tables.map((t) => dumpTable(src, 'public', t))))];

    // 4. "Restore": exactly the documented sequence, in ONE transaction.
    const c = await dst.connect();
    try {
      await c.query('begin');
      await c.query('set local session_replication_role = replica');
      await c.query('delete from public.menu_templates');      // rows seeded by migration 0003
      await c.query('delete from public.system_settings');     // rows seeded by migration 0007
      for (const d of dumps) {
        if (!d.rows.length) continue;
        const cols = d.columns.map((x) => `"${x}"`).join(', ');
        await c.query(`insert into ${d.table} (${cols}) ${d.identity.length ? 'overriding system value' : ''}
                       select ${cols} from (select (x::${d.table}).* from unnest($1::text[]) x) s`, [d.rows]);
        for (const col of d.identity) {   // pg_dump writes setval() for these; emulate it
          await c.query(`select setval(pg_get_serial_sequence($1, $2), (select max("${col}") from ${d.table}))`, [d.table, col]);
        }
      }
      await c.query('commit');
    } catch (e) {
      await c.query('rollback');
      throw e;
    } finally {
      c.release();
    }

    // 5. Verify: identical content, table by table.
    for (const t of ['auth.users', ...tables.map((x) => `public.${x}`)]) {
      expect(await fingerprint(dst, t), t).toEqual(await fingerprint(src, t));
    }

    // 6. The restored system works: the owner logs in again (new session), sees their restaurant, and the next bill
    //    number continues from the restored counter (no duplicate or reused numbers).
    const asUser = async <T>(userId: string, fn: (q: pg.PoolClient) => Promise<T>) => {
      const q = await dst.connect();
      try {
        const session = randomUUID();
        await q.query('insert into auth.sessions (id, user_id) values ($1, $2)', [session, userId]);
        await q.query('begin');
        await q.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: userId, role: 'authenticated', session_id: session, aal: 'aal1' })]);
        await q.query('set local role authenticated');
        const r = await fn(q);
        await q.query('commit');
        return r;
      } catch (e) {
        await q.query('rollback').catch(() => {});
        throw e;
      } finally {
        q.release();
      }
    };
    const ctx = await asUser(F.r.owner.id, async (q) => (await q.query('select public.get_my_context() as r')).rows[0].r);
    expect(ctx.workspaces.map((w: { restaurant_id: string }) => w.restaurant_id)).toContain(F.r.id);

    const next = await asUser(F.waiter1.id, async (q) => {
      const o = (await q.query(`select public.place_order($1, $2, $3::jsonb, null, $4) as r`,
        [F.r.id, F.tables['01'], JSON.stringify([{ menu_item_id: F.menu.items.coffee.id, quantity: 1 }]), uuid()])).rows[0].r;
      return (await q.query(`select public.create_bill($1, array[$2]::uuid[], null, null, $3) as r`, [o.session_id, o.order_id, uuid()])).rows[0].r;
    });
    expect(next.bill_no).toBe(lastBillNo + 1);

    // Tenant isolation still holds after the restore.
    const other = await asUser(F.waiter1.id, async (q) => (await q.query('select count(*)::int as n from public.bills where restaurant_id <> $1', [F.r.id])).rows[0].n);
    expect(other).toBe(0);
  });
});
