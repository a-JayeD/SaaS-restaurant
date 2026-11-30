// Shared staff-app fixtures for the mocked browser suites (layout audit, resilience).
import type { Page } from '@playwright/test';
import { context, mockApi, RID, tables } from './mocks';

const now = () => new Date().toISOString();
export const MENU_ITEMS = [
  { id: 'i1', restaurant_id: RID, category_id: 'c1', name_bn: 'চিকেন বার্গার উইথ এক্সট্রা চিজ এবং ফ্রেঞ্চ ফ্রাই', name_en: 'Chicken Burger with Extra Cheese and French Fries', description_bn: null, description_en: null, price: 250, image_path: null, image_thumb_path: null, is_available: true, sort_order: 1, archived_at: null },
  { id: 'i2', restaurant_id: RID, category_id: 'c1', name_bn: 'বিফ বার্গার', name_en: 'Beef Burger', description_bn: null, description_en: null, price: 1320, image_path: null, image_thumb_path: null, is_available: false, sort_order: 2, archived_at: null },
  { id: 'i3', restaurant_id: RID, category_id: 'c1', name_bn: 'কফি', name_en: 'Coffee', description_bn: null, description_en: null, price: 120, image_path: null, image_thumb_path: null, is_available: true, sort_order: 3, archived_at: null },
];
const kitchenOrder = (id: string, no: number, status: string) => ({
  id, order_no: no, status, note: 'ঝাল কম দেবেন', subtotal: null, session_id: 's2', table_id: 't2', table_label: 'VIP-12', business_date: '2026-11-30',
  created_by: 'u-w', created_by_name: 'মোহাম্মদ আব্দুর রহিম', created_at: now(), preparing_at: status === 'new' ? null : now(), preparing_by_name: null, ready_at: null, ready_by_name: null,
  picked_up_at: null, picked_up_by: null, picked_up_by_name: null, cancelled_at: null, kitchen_changed_at: null, last_status_change_at: null, last_status_change_by: null,
  bill_id: null, bill_no: null,
  items: [{ id: id + 'a', menu_item_id: 'i1', item_name_bn: 'চিকেন বার্গার উইথ এক্সট্রা চিজ', item_name_en: 'Chicken Burger with Extra Cheese', unit_price: null, ordered_quantity: 2, quantity: 2, line_total: null,
    customizations: [{ key: 'extra_cheese', bn: 'চিজ বেশি', en: 'Extra cheese' }, { key: 'less_spicy', bn: 'ঝাল কম', en: 'Less spicy' }], note: 'পেঁয়াজ ছাড়া', changed_at: null }],
});
export const RPCS = {
  get_table_overview: [...tables, ...Array.from({ length: 13 }, (_, i) => ({ table_id: `tx${i}`, label: `${i + 4}`.padStart(2, '0'), sort_order: i + 4, session: null }))],
  get_active_orders: { server_now: now(), orders: [] },
  get_open_session_for_table: { table_id: 't1', label: '01', is_active: true, session_id: null },
  get_kitchen_board: { server_now: now(), late_minutes: 15, orders: [kitchenOrder('o1', 101, 'new'), kitchenOrder('o2', 102, 'new'), kitchenOrder('o3', 103, 'preparing')] },
  report_sales_summary: { from: '2026-11-30', to: '2026-11-30', current_business_date: '2026-11-30', billed_sales: 1_250_500, table_sales: 1_000_000, direct_sales: 250_500, bills: 120, direct_bills: 2, collected: 1_100_000, settlement_collections: 1_050_000, due_collections: 50_000, collected_by_method: { cash: 800_000, bkash: 300_000 }, new_dues: 150_500, written_off: 0, outstanding_dues: 420_000, open_dues_count: 3, orders: 310, cancelled_orders: 1, occupied_tables: 1, total_tables: 16, open_bills: 1, open_bills_amount: 450, corrections: 2 },
  report_recent_activity: [],
  get_approval_pin_status: { is_set: true, set_at: null, locked_until: null },
  get_member_directory: [],
  admin_platform_summary: { restaurants: { active: 3, suspended: 1, archived: 0, total: 4 }, period_month: '2026-11-01', fees_this_month: { due: 6000, paid: 4500, outstanding: 1500, records: 4, unpaid_count: 1 }, staff: { active_memberships: 20, owners: 4 }, recent_restaurants: [], recent_activity: [] },
};

type Kind = Parameters<typeof context>[0];
export async function login(page: Page, kind: Kind, extraRpcs: Record<string, unknown> = {}) {
  await mockApi(page, { userId: 'u-' + kind, rpcs: { get_my_context: context(kind), ...RPCS, ...extraRpcs } });
  await page.route('**/rest/v1/menu_items**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MENU_ITEMS), headers: { 'access-control-allow-origin': '*' } }));
  await page.goto('/login');
  await page.getByPlaceholder('1712-345678').fill('01700000003');
  await page.locator('input[type=password]').fill('123456');
  await page.getByRole('button', { name: /প্রবেশ করুন/ }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
}

