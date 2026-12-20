import { beforeAll, describe, expect, it } from 'vitest';
import { expectCode, fullFixture, placeOrder, query, rpc, sql } from './support/db';

let f: Awaited<ReturnType<typeof fullFixture>>;
beforeAll(async () => {
  f = await fullFixture();
});

describe('menu management (Module C)', () => {
  it('waiters and chefs can read but never write the menu', async () => {
    expect((await query(f.waiter1, 'select id from public.menu_items')).length).toBe(4);
    // RLS filters the rows silently: nothing is updated.
    expect(await query(f.waiter1, `update public.menu_items set price = 1 where restaurant_id = $1 returning id`, [f.r.id])).toEqual([]);
    await expectCode(query(f.waiter1, `update public.menu_items set restaurant_id = $1`, [f.r.id]), 'permission denied for table menu_items');
    await expectCode(query(f.chef, `insert into public.menu_categories (restaurant_id, name_en) values ($1, 'X')`, [f.r.id]),
      'new row violates row-level security policy for table "menu_categories"');
  });

  it('owner updates, hides (availability) and archives items; archived_by is stamped by the server', async () => {
    const id = f.menu.items.coffee.id;
    await query(f.r.owner, `update public.menu_items set is_available = false where id = $1`, [id]);
    await query(f.r.owner, `update public.menu_items set archived_at = now(), archived_by = $2 where id = $1`, [id, f.waiter1.id]);
    const [row] = await sql(`select archived_by from public.menu_items where id = $1`, [id]);
    expect(row.archived_by).toBe(f.r.owner.id);
    await query(f.r.owner, `update public.menu_items set archived_at = null, is_available = true where id = $1`, [id]);
    const [aud] = await sql(`select count(*)::int as n from public.audit_logs where entity_id = $1 and action = 'menu_items.update'`, [id]);
    expect(aud.n).toBeGreaterThanOrEqual(2);
  });

  it('owner adds a food-library dish exactly as the app sends it; customers see its photo path; waiters cannot (D-69)', async () => {
    const insertCategory = `insert into public.menu_categories (restaurant_id, name_bn, name_en, sort_order) values ($1, 'ভাত ও বিরিয়ানি', 'Rice & Biryani', 9) returning id`;
    const insertItem = `insert into public.menu_items (restaurant_id, category_id, price, is_available, sort_order, name_bn, name_en, description_bn, description_en, image_path, image_thumb_path)
      values ($1, $2, 320, true, 1, 'কাচ্চি বিরিয়ানি', 'Kacchi Biryani', 'খাসির মাংস', 'Mutton', 'library/kacchi-biryani-960.webp', 'library/kacchi-biryani-320.webp') returning id`;
    const [cat] = await query(f.r.owner, insertCategory, [f.r.id]);
    const [item] = await query(f.r.owner, insertItem, [f.r.id, cat.id]);
    const menu = await rpc('anon', 'get_public_menu', { p_menu_code: f.r.menuCode });
    const shown = menu.categories.find((c: any) => c.id === cat.id).items[0];
    expect(shown.image).toEqual({ thumb: 'library/kacchi-biryani-320.webp', full: 'library/kacchi-biryani-960.webp' });
    await expectCode(query(f.waiter1, insertItem, [f.r.id, cat.id]), 'new row violates row-level security policy for table "menu_items"');
    await query(f.r.owner, `update public.menu_items set archived_at = now() where id = $1`, [item.id]);       // leave the shared fixture as it was
    await query(f.r.owner, `update public.menu_categories set archived_at = now() where id = $1`, [cat.id]);
  });

  it('a price change never alters historical order or bill snapshots (FR-OWN-MENU-06)', async () => {
    const o = await placeOrder(f.waiter1, f.r, f.tables['01'], [{ id: f.menu.items.burger.id, qty: 2 }]);
    await query(f.r.owner, `update public.menu_items set price = 999 where id = $1`, [f.menu.items.burger.id]);
    const [it] = await sql(`select unit_price, line_total from public.order_items where order_id = $1`, [o.order_id]);
    expect(it).toEqual({ unit_price: '250.00', line_total: '500.00' });
    const bill = await rpc(f.waiter1, 'create_bill', { p_session_id: o.session_id, p_order_ids: [o.order_id], p_adjustments: null, p_approval_grant_id: null, p_idempotency_key: crypto.randomUUID() });
    expect(Number(bill.total_amount)).toBe(500);
    await query(f.r.owner, `update public.menu_items set price = 250 where id = $1`, [f.menu.items.burger.id]);
  });

  it('table labels are unique among active tables and occupied tables cannot be deactivated', async () => {
    await expect(query(f.r.owner, `insert into public.restaurant_tables (restaurant_id, label) values ($1, '01')`, [f.r.id]))
      .rejects.toThrow(/ux_tables_active_label/);
    await expectCode(query(f.r.owner, `update public.restaurant_tables set is_active = false where id = $1`, [f.tables['01']]), 'TABLE_OCCUPIED');
    await query(f.r.owner, `update public.restaurant_tables set is_active = false where id = $1`, [f.tables['03']]);
    await query(f.r.owner, `update public.restaurant_tables set is_active = true where id = $1`, [f.tables['03']]);
  });
});

describe('public menu (Module G, D-39)', () => {
  it('serves only public data for an active restaurant to anon', async () => {
    const m = await rpc('anon', 'get_public_menu', { p_menu_code: f.r.menuCode });
    expect(m.status).toBe('ok');
    expect(m.template.key).toBe('modern_cards');
    expect(m.categories[0].items.map((i: any) => i.name_en)).toEqual(['burger', 'momo', 'water', 'coffee']);
    const text = JSON.stringify(m);
    for (const forbidden of ['owner_phone', 'owner_name', 'monthly_fee', 'menu_code', 'restaurant_id', 'created_by', f.r.owner.phone]) {
      expect(text.includes(forbidden), forbidden).toBe(false);
    }
  });

  it('shows unavailable items greyed only when the owner allows it; hides archived and hidden categories', async () => {
    await query(f.r.owner, `update public.menu_items set is_available = false where id = $1`, [f.menu.items.momo.id]);
    let m = await rpc('anon', 'get_public_menu', { p_menu_code: f.r.menuCode });
    expect(m.categories[0].items.find((i: any) => i.name_en === 'momo').available).toBe(false);
    await query(f.r.owner, `update public.restaurant_settings set show_unavailable_on_public_menu = false where restaurant_id = $1`, [f.r.id]);
    m = await rpc('anon', 'get_public_menu', { p_menu_code: f.r.menuCode });
    expect(m.categories[0].items.some((i: any) => i.name_en === 'momo')).toBe(false);
    await query(f.r.owner, `update public.menu_categories set is_visible = false where id = $1`, [f.menu.categoryId]);
    m = await rpc('anon', 'get_public_menu', { p_menu_code: f.r.menuCode });
    expect(m.categories).toEqual([]);
    await query(f.r.owner, `update public.menu_categories set is_visible = true where id = $1`, [f.menu.categoryId]);
    await query(f.r.owner, `update public.restaurant_settings set show_unavailable_on_public_menu = true where restaurant_id = $1`, [f.r.id]);
    await query(f.r.owner, `update public.menu_items set is_available = true where id = $1`, [f.menu.items.momo.id]);
  });

  it('switching templates changes no menu rows and never the URL code', async () => {
    const [before] = await sql(`select md5(string_agg(t::text, ',' order by id)) as h from public.menu_items t where restaurant_id = $1`, [f.r.id]);
    for (const key of ['classic', 'minimal', 'premium_dark', 'bengali_heritage', 'modern_cards']) {
      await query(f.r.owner, `update public.restaurant_settings set menu_template_key = $2 where restaurant_id = $1`, [f.r.id, key]);
      const m = await rpc('anon', 'get_public_menu', { p_menu_code: f.r.menuCode });
      expect(m.template.key).toBe(key);
    }
    const [after] = await sql(`select md5(string_agg(t::text, ',' order by id)) as h from public.menu_items t where restaurant_id = $1`, [f.r.id]);
    expect(after.h).toBe(before.h);
    await expect(query(f.r.owner, `update public.restaurant_settings set menu_template_key = 'nope' where restaurant_id = $1`, [f.r.id])).rejects.toThrow(/foreign key/);
  });

  it('returns the same "unavailable" shape for malformed codes', async () => {
    expect(await rpc('anon', 'get_public_menu', { p_menu_code: "'; drop table x;--" })).toEqual({ status: 'unavailable' });
  });
});
