// Visual QA helper (not part of CI): SCREENS=1 npx playwright test --project=screens
// Writes phone-size screenshots of key screens (API mocked) to .tmp/screens/.
import { test } from '@playwright/test';
import { context, mockApi, publicMenu, tables } from './mocks';

test.use({ serviceWorkers: 'block' });
const out = (n: string) => `.tmp/screens/${n}.png`;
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
const rpcs = {
  get_table_overview: [...tables, { table_id: 't4', label: '04', sort_order: 4, session: { ...tables[1].session!, id: 's4', orders: { new: 0, preparing: 2, ready: 0, picked_up: 1, total: 3 } } },
    { table_id: 't5', label: '05', sort_order: 5, session: null }, { table_id: 't6', label: '06', sort_order: 6, session: null }],
  get_active_orders: { server_now: now(), orders: [order(103, 'ready', '02', [['মোমো', 'Momo', 1, 1], ['কফি', 'Coffee', 2, 2]])] },
  get_kitchen_board: { server_now: now(), late_minutes: 15, orders: [
    order(101, 'new', '04', [['চিকেন বার্গার', 'Chicken Burger', 2, 2], ['মোমো', 'Momo', 1, 1], ['চিকেন রামেন', 'Chicken Ramen', 1, 1]]),
    order(102, 'new', '02', [['কফি', 'Coffee', 2, 2]]),
    order(99, 'preparing', '01', [['কাচ্চি বিরিয়ানি', 'Kacchi Biryani', 1, 2]], { kitchen_changed_at: now() }),
  ] },
  report_sales_summary: { from: '2026-11-30', to: '2026-11-30', current_business_date: '2026-11-30', billed_sales: 25000, table_sales: 20000, direct_sales: 5000, bills: 41, direct_bills: 3,
    collected: 20000, settlement_collections: 19500, due_collections: 500, collected_by_method: { cash: 12000, bkash: 6000, nagad: 2000 }, new_dues: 5000, written_off: 0,
    outstanding_dues: 7200, open_dues_count: 4, orders: 58, cancelled_orders: 1, occupied_tables: 2, total_tables: 6, open_bills: 2, open_bills_amount: 1340, corrections: 1 },
  report_recent_activity: [
    { type: 'payment', at: now(), bill_id: 'b1', bill_no: 128, amount: 870, method: 'bkash', actor_name: 'Karim', status: 'valid', source: 'table' },
    { type: 'order', at: now(), order_no: 103, table_label: '02', amount: 360, actor_name: 'Rahim', status: 'ready' },
    { type: 'table_closed', at: now(), table_label: '05', actor_name: 'Rahim' },
  ],
  get_approval_pin_status: { is_set: true, set_at: null, locked_until: null },
  get_public_menu: publicMenu(),
};

for (const [kind, path, name] of [['waiter', '/waiter', 'waiter-tables'], ['chef', '/kitchen', 'kitchen'], ['owner', '/owner', 'owner-home'], ['waiter', '/waiter/ready', 'waiter-ready']] as const) {
  test(`screen ${name}`, async ({ page }) => {
    await mockApi(page, { userId: 'u-' + kind, rpcs: { ...rpcs, get_my_context: context(kind) } });
    await page.goto('/login');
    await page.getByPlaceholder('1712-345678').waitFor();
    await page.screenshot({ path: out('login') });
    await page.getByPlaceholder('1712-345678').fill('01700000003');
    await page.locator('input[type=password]').fill('123456');
    await page.getByRole('button', { name: /প্রবেশ করুন/ }).click();
    await page.waitForURL(/\/(waiter|kitchen|owner)/);
    if (path !== '/waiter' && path !== '/kitchen' && path !== '/owner') await page.goto(path);
    await page.waitForTimeout(800);
    await page.screenshot({ path: out(name), fullPage: false });
  });
}

for (const key of ['modern_cards', 'premium_dark', 'bengali_heritage', 'classic', 'minimal']) {
  test(`menu ${key}`, async ({ page }) => {
    await mockApi(page, { rpcs: { get_public_menu: publicMenu() } });
    await page.goto(`/m/k7p2qxa?template=${key}`);
    await page.waitForTimeout(800);
    await page.screenshot({ path: out(`menu-${key}`) });
  });
}
