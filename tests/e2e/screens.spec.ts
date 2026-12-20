// Visual QA helper (not part of CI): SCREENS=1 npx playwright test --project=screens
// Writes phone-size screenshots of key screens (API mocked) to .tmp/screens/ (or SCREENS_OUT).
import { test, type Page } from '@playwright/test';
import { context, mockApi, publicMenu, RID, tables } from './mocks';

test.use({ serviceWorkers: 'block' });
const dir = process.env.SCREENS_OUT ?? '.tmp/screens';
const out = (n: string) => `${dir}/${n}.png`;
const now = () => new Date().toISOString();
const order = (no: number, status: string, table: string, items: Array<[string, string, number, number]>, extra: Record<string, unknown> = {}) => ({
  id: 'o' + no, order_no: no, status, note: null, subtotal: 870, session_id: 's2', table_id: 't2', table_label: table, business_date: '2026-11-30',
  created_by: 'u-w', created_by_name: 'Rahim', created_at: new Date(Date.now() - (no % 7) * 4 * 60000).toISOString(), preparing_at: status !== 'new' ? now() : null,
  preparing_by_name: null, ready_at: status === 'ready' ? now() : null, ready_by_name: null, picked_up_at: null, picked_up_by: null, picked_up_by_name: null,
  cancelled_at: null, kitchen_changed_at: null, last_status_change_at: null, last_status_change_by: null, bill_id: null, bill_no: null,
  items: items.map(([bn, en, q, oq], i) => ({ id: `oi${no}${i}`, menu_item_id: 'i' + i, item_name_bn: bn, item_name_en: en, unit_price: 250, ordered_quantity: oq, quantity: q, line_total: 250 * q,
    customizations: i === 0 ? [{ key: 'extra_spicy', bn: 'ঝাল বেশি', en: 'Extra spicy' }] : [], note: null, changed_at: null })),
  ...extra,
});
const session = {
  session: { id: 's2', status: 'open', opened_at: new Date(Date.now() - 25 * 60000).toISOString(), opened_by_name: 'Rahim' },
  table: { id: 't2', label: '02' },
  orders: [order(103, 'ready', '02', [['কাচ্চি বিরিয়ানি', 'Kacchi Biryani', 2, 2], ['বোরহানি', 'Borhani', 2, 2]]), order(104, 'new', '02', [['ফিরনি', 'Firni', 1, 1]])],
  bills: [], outstanding_due: 0, close_guard: { can_close: false, blockers: [{ code: 'SESSION_HAS_UNBILLED_ORDERS', count: 2 }] },
};
const rpcs: Record<string, unknown> = {
  get_table_overview: [...tables, { table_id: 't4', label: '04', sort_order: 4, session: { ...tables[1].session!, id: 's4', orders: { new: 0, preparing: 2, ready: 0, picked_up: 1, total: 3 } } },
    { table_id: 't5', label: '05', sort_order: 5, session: null }, { table_id: 't6', label: '06', sort_order: 6, session: null }],
  get_active_orders: { server_now: now(), orders: [order(103, 'ready', '02', [['মোমো', 'Momo', 1, 1], ['কফি', 'Coffee', 2, 2]])] },
  get_kitchen_board: { server_now: now(), late_minutes: 15, orders: [
    order(101, 'new', '04', [['চিকেন বার্গার', 'Chicken Burger', 2, 2], ['মোমো', 'Momo', 1, 1], ['চিকেন রামেন', 'Chicken Ramen', 1, 1]]),
    order(102, 'new', '02', [['কফি', 'Coffee', 2, 2]]),
    order(99, 'preparing', '01', [['কাচ্চি বিরিয়ানি', 'Kacchi Biryani', 1, 2]], { kitchen_changed_at: now() }),
  ] },
  get_open_session_for_table: (b: { p_table_id?: string }) => (b?.p_table_id === 't2' ? { table_id: 't2', label: '02', is_active: true, session_id: 's2' } : { table_id: 't1', label: '01', is_active: true, session_id: null }),
  get_session_detail: session,
  report_sales_summary: { from: '2026-11-30', to: '2026-11-30', current_business_date: '2026-11-30', billed_sales: 25000, table_sales: 20000, direct_sales: 0, bills: 41, direct_bills: 0,
    collected: 20000, settlement_collections: 19500, due_collections: 500, collected_by_method: { cash: 12000, bkash: 6000, nagad: 2000 }, new_dues: 5000, written_off: 0,
    outstanding_dues: 7200, open_dues_count: 4, orders: 58, cancelled_orders: 1, occupied_tables: 2, total_tables: 6, open_bills: 2, open_bills_amount: 1340, corrections: 1 },
  report_collections_by_collector: [['u1', 'Karim', 11500, 24], ['u2', 'Rahim', 8500, 17]].map(([id, n, c, p]) => ({ user_id: id, full_name: n, role: 'waiter', payments: p, collected: c, table_collected: c, direct_collected: 0, due_collections: 0, bills: p, by_method: { cash: 5000, bkash: 3500 } })),
  report_orders_by_creator: [],
  report_recent_activity: [
    { type: 'payment', at: now(), bill_id: 'b1', bill_no: 128, amount: 870, method: 'bkash', actor_name: 'Karim', status: 'valid', source: 'table' },
    { type: 'order', at: now(), order_no: 103, table_label: '02', amount: 360, actor_name: 'Rahim', status: 'ready' },
    { type: 'table_closed', at: now(), table_label: '05', actor_name: 'Rahim' },
  ],
  get_approval_pin_status: { is_set: true, set_at: null, locked_until: null },
  get_member_directory: [],
  get_public_menu: publicMenu(),
};
const CATS = [['c1', 'বিরিয়ানি ও ভাত', 'Biryani & Rice'], ['c2', 'কাবাব ও গ্রিল', 'Kebab & Grill'], ['c3', 'পানীয়', 'Drinks']].map(([id, bn, en], i) => ({ id, restaurant_id: RID, name_bn: bn, name_en: en, sort_order: i, is_visible: true, archived_at: null }));
const item = (id: string, cat: string, bn: string, en: string, price: number, slug: string | null, extra = {}) => ({ id, restaurant_id: RID, category_id: cat, name_bn: bn, name_en: en, description_bn: null, description_en: null, price,
  image_path: slug && `library/${slug}-960.webp`, image_thumb_path: slug && `library/${slug}-320.webp`, is_available: true, sort_order: 1, archived_at: null, ...extra });
const ITEMS = [item('i1', 'c1', 'কাচ্চি বিরিয়ানি', 'Kacchi Biryani', 320, 'kacchi-biryani'), item('i2', 'c1', 'বিফ তেহারি', 'Beef Tehari', 220, 'beef-tehari'), item('i3', 'c1', 'ভুনা খিচুড়ি', 'Bhuna Khichuri', 180, 'bhuna-khichuri', { is_available: false }),
  item('i4', 'c2', 'শিক কাবাব', 'Sheekh Kebab', 160, 'sheekh-kebab'), item('i5', 'c3', 'বোরহানি', 'Borhani', 60, 'borhani')];
const PRESETS = [{ key: 'extra_spicy', bn: 'ঝাল বেশি', en: 'Extra spicy' }, { key: 'less_spicy', bn: 'ঝাল কম', en: 'Less spicy' }, { key: 'no_onion', bn: 'পেঁয়াজ ছাড়া', en: 'No onion' }];

async function enter(page: Page, kind: Parameters<typeof context>[0]) {
  await mockApi(page, { userId: 'u-' + kind, rpcs: { ...rpcs, get_my_context: context(kind) } });
  const body = (b: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(b), headers: { 'access-control-allow-origin': '*' } });
  await page.route('**/rest/v1/menu_items**', (r) => r.fulfill(body(ITEMS)));
  await page.route('**/rest/v1/menu_categories**', (r) => r.fulfill(body(CATS)));
  await page.route('**/rest/v1/restaurant_settings**', (r) => r.fulfill(body({ restaurant_id: RID, customization_presets: PRESETS, menu_template_key: 'modern_cards', vat_percent: 5, service_charge_percent: 0, default_ui_language: 'bn_en', numeral_style: 'latin', business_day_start_hour: 4, kitchen_late_minutes: 15, served_correction_policy: 'owner_pin' })));
  await page.goto('/login');
  await page.getByPlaceholder('1712-345678').fill('01700000003');
  await page.locator('input[type=password]').fill('123456');
  await page.getByRole('button', { name: /প্রবেশ করুন/ }).click();
  await page.waitForURL(/\/(waiter|kitchen|owner|admin)/);
}

const SCREENS: Array<[Parameters<typeof context>[0], Array<[string, string]>]> = [
  ['owner', [['/owner', 'owner-home'], ['/owner/menu', 'owner-menu'], ['/owner/menu/library', 'owner-library'], ['/owner/menu/categories/c1', 'owner-category'], ['/owner/menu/items/i1', 'owner-item'], ['/owner/menu/templates', 'owner-templates'],
    ['/owner/tables', 'owner-tables'], ['/owner/tables/manage', 'owner-tables-manage'], ['/owner/sales', 'owner-sales'], ['/owner/staff', 'owner-staff'], ['/owner/settings', 'owner-settings'], ['/owner/settings/presets', 'owner-presets'], ['/owner/qr', 'owner-qr']]],
  ['waiter', [['/waiter', 'waiter-tables'], ['/waiter/tables/t2', 'waiter-session'], ['/waiter/tables/t1/order', 'waiter-picker'], ['/waiter/ready', 'waiter-ready'], ['/waiter/orders', 'waiter-orders'], ['/waiter/settings', 'waiter-settings']]],
  ['chef', [['/kitchen', 'kitchen']]],
  ['admin', [['/admin/settings', 'admin-settings']]],
];
for (const [kind, list] of SCREENS) {
  test(`screens ${kind}`, async ({ page }) => {
    test.setTimeout(180_000);
    await enter(page, kind);
    for (const [path, name] of list) {
      await page.goto(path);
      await page.waitForTimeout(1300);
      await page.screenshot({ path: out(name) });
    }
  });
}
test('screen login', async ({ page }) => {
  await mockApi(page);
  await page.goto('/login');
  await page.waitForTimeout(1200);
  await page.screenshot({ path: out('login') });
});

for (const key of ['modern_cards', 'premium_dark', 'bengali_heritage', 'classic', 'minimal']) {
  test(`menu ${key}`, async ({ page }) => {
    await mockApi(page, { rpcs: { get_public_menu: publicMenu() } });
    await page.goto(`/m/k7p2qxa?template=${key}`);
    await page.waitForTimeout(800);
    await page.screenshot({ path: out(`menu-${key}`) });
  });
}
