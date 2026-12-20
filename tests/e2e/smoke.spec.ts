// Smoke suite: the real production build in a real browser (Pixel 5 viewport) with the Supabase API mocked
// at the network layer. Verifies UI wiring: public menu templates, login validation, role routing.
import { expect, test } from '@playwright/test';
import { context, mockApi, publicMenu, RID, tables } from './mocks';
import { login } from './staff-fixtures';

test.use({ serviceWorkers: 'block' });

const TEMPLATES = ['classic', 'modern_cards', 'minimal', 'premium_dark', 'bengali_heritage'];

test.describe('public QR menu (no login)', () => {
  for (const key of TEMPLATES) {
    test(`template ${key} renders real menu data`, async ({ page }) => {
      await mockApi(page, { rpcs: { get_public_menu: publicMenu('modern_cards') } });
      await page.goto(`/m/k7p2qxa?template=${key}`);
      await expect(page.getByRole('heading', { level: 1 })).toContainText('ডেমো কিচেন');
      await expect(page.getByText('প্রিভিউ · Preview')).toBeVisible();
      await expect(page.getByText('চিকেন বার্গার').first()).toBeVisible();
      await expect(page.getByText('৳ 250').first()).toBeVisible();
      await expect(page.getByText('এখন নেই').first()).toBeVisible();          // unavailable indicator
      await page.getByRole('button', { name: 'EN', exact: true }).click();
      await expect(page.getByText('Chicken Burger').first()).toBeVisible();
      await page.getByText('Chicken Burger').first().click();
      await expect(page.locator('dialog[open]')).toContainText('Crispy chicken, cheese');
    });
  }

  test('unknown or suspended code shows the friendly unavailable page', async ({ page }) => {
    await mockApi(page, { rpcs: { get_public_menu: { status: 'unavailable' } } });
    await page.goto('/m/zzzzzzz');
    await expect(page.getByText('মেনু এখন পাওয়া যাচ্ছে না')).toBeVisible();
  });
});

test.describe('universal login', () => {
  test('has phone + password only: no role choice, no registration', async ({ page }) => {
    await mockApi(page);
    await page.goto('/login');
    await expect(page.getByText('+880')).toBeVisible();
    await expect(page.getByLabel(/মোবাইল নম্বর/)).toBeVisible();      // fields have accessible names
    await expect(page.getByLabel(/পাসওয়ার্ড/).first()).toBeVisible();
    await expect(page.locator('select')).toHaveCount(0);
    await expect(page.getByText(/sign up|register|নিবন্ধন/i)).toHaveCount(0);
  });

  test('rejects an invalid Bangladeshi number and shows a generic error for wrong credentials', async ({ page }) => {
    await mockApi(page, { password: 'right-pass' });
    await page.goto('/login');
    await page.getByPlaceholder('1712-345678').fill('12345');
    await page.locator('input[type=password]').fill('whatever');
    await page.getByRole('button', { name: /প্রবেশ করুন/ }).click();
    await expect(page.getByText('সঠিক মোবাইল নম্বর দিন').first()).toBeVisible();
    await page.getByPlaceholder('1712-345678').fill('01712345678');
    await page.getByRole('button', { name: /প্রবেশ করুন/ }).click();
    await expect(page.getByText('ফোন নম্বর বা পাসওয়ার্ড ভুল')).toBeVisible();
  });

  const routes: Array<[Parameters<typeof context>[0], string, RegExp | string]> = [
    ['waiter', '/waiter', 'খালি'],
    ['chef', '/kitchen', 'রান্নাঘর'],
    ['owner', '/owner', 'আজকের বিক্রি'],
    ['admin', '/admin', 'প্ল্যাটফর্মের সারসংক্ষেপ'],
    ['multi', '/workspace', 'কোথায় কাজ করবেন?'],
    ['blocked', '/blocked', 'প্রবেশ বন্ধ আছে'],
  ];
  for (const [kind, path, text] of routes) {
    test(`routes ${kind} to ${path}`, async ({ page }) => {
      await mockApi(page, {
        userId: 'u-' + kind,
        rpcs: {
          get_my_context: context(kind),
          get_table_overview: tables,
          get_active_orders: { server_now: new Date().toISOString(), orders: [] },
          get_kitchen_board: { server_now: new Date().toISOString(), late_minutes: 15, orders: [{
            id: 'o1', order_no: 101, status: 'new', note: null, subtotal: null, session_id: 's2', table_id: 't2', table_label: '04', business_date: '2026-11-30',
            created_by: 'u-w', created_by_name: 'Rahim', created_at: new Date().toISOString(), preparing_at: null, preparing_by_name: null, ready_at: null, ready_by_name: null,
            picked_up_at: null, picked_up_by: null, picked_up_by_name: null, cancelled_at: null, kitchen_changed_at: null, last_status_change_at: null, last_status_change_by: null,
            bill_id: null, bill_no: null, items: [{ id: 'oi1', menu_item_id: 'i1', item_name_bn: 'বার্গার', item_name_en: 'Burger', unit_price: null, ordered_quantity: 2, quantity: 2, line_total: null, customizations: [{ key: 'extra_cheese', bn: 'চিজ বেশি', en: 'Extra cheese' }], note: null, changed_at: null }],
          }] },
          report_sales_summary: { from: '2026-11-30', to: '2026-11-30', current_business_date: '2026-11-30', billed_sales: 12500, table_sales: 10000, direct_sales: 2500, bills: 12, direct_bills: 2, collected: 11000, settlement_collections: 10500, due_collections: 500, collected_by_method: { cash: 8000, bkash: 3000 }, new_dues: 1500, written_off: 0, outstanding_dues: 4200, open_dues_count: 3, orders: 31, cancelled_orders: 1, occupied_tables: 1, total_tables: 3, open_bills: 1, open_bills_amount: 450, corrections: 0 },
          report_recent_activity: [],
          get_approval_pin_status: { is_set: true, set_at: null, locked_until: null },
          admin_platform_summary: { restaurants: { active: 3, suspended: 1, archived: 0, total: 4 }, period_month: '2026-11-01', fees_this_month: { due: 6000, paid: 4500, outstanding: 1500, records: 4, unpaid_count: 1 }, staff: { active_memberships: 20, owners: 4 }, recent_restaurants: [], recent_activity: [] },
        },
      });
      await page.goto('/login');
      await page.getByPlaceholder('1712-345678').fill('01700000003');
      await page.locator('input[type=password]').fill('123456');
      await page.getByRole('button', { name: /প্রবেশ করুন/ }).click();
      await expect(page).toHaveURL(new RegExp(`${path}$`));
      await expect(page.getByText(text).first()).toBeVisible();
      if (kind === 'waiter') {
        await expect(page.getByText('ব্যস্ত').first()).toBeVisible();                 // occupied table, text + icon, not colour only
        await expect(page.getByRole('button', { name: /টেবিল 01/ })).toBeVisible();
      }
      if (kind === 'chef') {
        await expect(page.getByText('#101')).toBeVisible();
        await expect(page.getByRole('button', { name: /রান্না শুরু/ })).toBeVisible();
        await expect(page.getByText('চিজ বেশি · Extra cheese')).toBeVisible();
      }
      if (kind === 'owner') await expect(page.getByText('৳ 12,500').first()).toBeVisible();
      void RID;
    });
  }
});

test('owner adds a library dish: tap the photo, type the price, done (D-69)', async ({ page }) => {
  await login(page, 'owner');
  const sent: Record<string, Record<string, unknown>> = {};
  for (const table of ['menu_categories', 'menu_items']) {
    await page.route(`**/rest/v1/${table}**`, (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      sent[table] = route.request().postDataJSON();
      return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ id: 'new-' + table }), headers: { 'access-control-allow-origin': '*' } });
    });
  }
  await page.getByRole('button', { name: /খাবার যোগ/ }).first().click();
  await expect(page).toHaveURL(/\/owner\/menu\/library$/);
  await page.getByRole('button', { name: 'কাচ্চি বিরিয়ানি' }).click();
  const sheet = page.locator('dialog[open]');
  await sheet.locator('input').first().fill('320');
  await sheet.getByRole('button', { name: /মেনুতে যোগ করুন/ }).click();
  await expect(page.getByText('মেনুতে যোগ হয়েছে').first()).toBeVisible();
  expect(sent.menu_categories).toMatchObject({ restaurant_id: RID, name_en: 'Rice & Biryani' });   // no matching category yet: made for them
  expect(sent.menu_items).toMatchObject({ restaurant_id: RID, category_id: 'new-menu_categories', price: 320, name_en: 'Kacchi Biryani', image_path: 'library/kacchi-biryani-960.webp' });
  expect((await page.request.get('/food/kacchi-biryani-960.webp')).headers()['content-type']).toContain('image/webp');
});

test('the owner app offers no way to take an order (D-68)', async ({ page }) => {
  await login(page, 'owner');
  for (const path of ['/owner', '/owner/tables', '/owner/tables/t1', '/owner/menu']) {
    await page.goto(path);
    await page.locator('.topbar').first().waitFor();
    await page.waitForTimeout(500);
    await expect(page.getByRole('button', { name: /অর্ডার নিন|নতুন অর্ডার|আরও অর্ডার|সরাসরি বিক্রি|বিল তৈরি/ })).toHaveCount(0);
  }
  await page.goto('/waiter/tables/t1/order');
  await expect(page).not.toHaveURL(/waiter/);
});
