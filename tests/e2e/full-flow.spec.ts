// FULL business flow against a REAL backend (E2E_FULL=1). Requires: migrations + seed applied (platform admin
// 01700000001 / admin12345), Edge Functions served, and a build whose VITE_* env points at that backend.
//   supabase start && supabase functions serve --env-file supabase/functions/.env   (or: npm run local:stack)
//   npm run build && E2E_FULL=1 npx playwright test --project=full-phone
// Walks the final checklist: admin creates a restaurant → owner logs in (forced password change) → creates waiter +
// chef, table, menu → waiter orders → chef prepares → any waiter picks up → bill with audited adjustment → partial
// payment + due → table closed → owner sees attributed sales → public QR menu works without login.
import { expect, test, type Browser, type Page } from '@playwright/test';

test.describe.configure({ mode: 'serial' });
const rnd = () => String(Math.floor(Math.random() * 1e6)).padStart(6, '0');
const state: Record<string, string> = {};

async function login(page: Page, phone: string, password: string) {
  await page.goto('/login');
  await page.getByPlaceholder('1712-345678').fill(phone);
  await page.locator('input[type=password]').fill(password);
  await page.getByRole('button', { name: /প্রবেশ করুন/ }).click();
}
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  return ctx.newPage();
}

test('1 · platform admin creates a restaurant with an owner login', async ({ browser }) => {
  const page = await newPage(browser);
  await login(page, '01700000001', 'admin12345');
  await expect(page).toHaveURL(/\/(admin|workspace)$/);
  if (page.url().endsWith('/workspace')) await page.getByText('প্ল্যাটফর্ম কনসোল').click();
  await page.goto('/admin/restaurants/new');
  state.ownerPhone = '0181' + rnd() + '1';
  await page.getByLabel(/রেস্টুরেন্টের নাম/).fill('E2E Kitchen ' + rnd());
  await page.getByLabel(/মালিকের নাম/).fill('E2E Owner');
  await page.locator('input[placeholder="1712-345678"]').first().fill(state.ownerPhone);
  await page.getByLabel(/যোগাযোগ নম্বর/).fill('02-9001234');
  await page.getByLabel(/লোকেশন/).fill('Road 1, Banani, Dhaka');
  await page.getByRole('button', { name: /পাসওয়ার্ড বানান/ }).click();
  await page.getByRole('button', { name: /তৈরি করুন/ }).click();
  await expect(page.getByText('রেস্টুরেন্ট তৈরি হয়েছে').first()).toBeVisible();
  const rows = page.locator('.select-all');
  state.ownerPassword = (await rows.nth(1).innerText()).trim();
  state.menuUrl = (await rows.nth(2).innerText()).trim();
  expect(state.menuUrl).toMatch(/\/m\/[a-z0-9]{7}$/);
});

test('2 · owner logs in, must change password, sets up staff, table and menu', async ({ browser }) => {
  const page = await newPage(browser);
  await login(page, state.ownerPhone, state.ownerPassword);
  await expect(page).toHaveURL(/change-password/);
  state.ownerNewPassword = 'owner-' + rnd();
  await page.locator('input[type=password]').nth(0).fill(state.ownerNewPassword);
  await page.locator('input[type=password]').nth(1).fill(state.ownerNewPassword);
  await page.getByRole('button', { name: /সংরক্ষণ/ }).click();
  await expect(page).toHaveURL(/\/owner$/);

  for (const role of ['waiter', 'chef'] as const) {
    await page.goto('/owner/staff/new');
    if (role === 'chef') await page.getByRole('button', { name: /শেফ/ }).click();
    const phone = (role === 'waiter' ? '0182' : '0183') + rnd() + '2';
    await page.getByLabel(/^নাম/).fill(role === 'waiter' ? 'Rubel' : 'Selim');
    await page.locator('input[placeholder="1712-345678"]').fill(phone);
    await page.getByRole('button', { name: /সহজ পাসওয়ার্ড বানান/ }).click();
    await page.getByRole('button', { name: /^সংরক্ষণ/ }).click();
    await expect(page.getByText('স্টাফ যোগ হয়েছে')).toBeVisible();
    state[`${role}Phone`] = phone;
    state[`${role}Password`] = (await page.locator('.select-all').first().innerText()).trim();
  }

  await page.goto('/owner/tables/manage');
  await page.getByRole('button', { name: /টেবিল যোগ/ }).first().click();
  await page.locator('dialog[open] input').fill('01');
  await page.locator('dialog[open]').getByRole('button', { name: /সংরক্ষণ/ }).click();
  await expect(page.getByText('01').first()).toBeVisible();

  await page.goto('/owner/menu');
  await page.getByRole('button', { name: /নতুন ক্যাটাগরি/ }).first().click();
  await page.locator('dialog[open] input').first().fill('পানীয়');
  await page.locator('dialog[open]').getByRole('button', { name: /সংরক্ষণ/ }).click();
  await page.getByText('পানীয়').first().click();
  await page.getByRole('button', { name: /নিজে লিখুন/ }).first().click();
  await page.getByLabel(/খাবারের নাম \(বাংলা\)/).fill('পানির বোতল');
  await page.getByLabel(/খাবারের নাম \(English\)/).fill('Water Bottle');
  await page.locator('input[inputmode=decimal]').fill('20');
  await page.getByRole('button', { name: /^সংরক্ষণ/ }).click();
  await expect(page.getByText('পানির বোতল')).toBeVisible();
});

test('3 · waiter orders, bills with an audited adjustment (2 → 1), partial payment + due, kitchen flow, pickup, table closed', async ({ browser }) => {
  const waiter = await newPage(browser);
  const chef = await newPage(browser);
  await login(waiter, state.waiterPhone, state.waiterPassword);
  await expect(waiter).toHaveURL(/\/waiter$/);
  await login(chef, state.chefPhone, state.chefPassword);
  await expect(chef).toHaveURL(/\/kitchen$/);

  // Order 2 water bottles on table 01.
  await waiter.getByRole('button', { name: /টেবিল 01/ }).click();
  await waiter.getByRole('button', { name: /যোগ করুন/ }).first().click();
  await waiter.getByRole('button', { name: /যোগ করুন/ }).first().click();
  await waiter.getByRole('button', { name: /দেখুন/ }).click();
  await waiter.getByRole('button', { name: /অর্ডার নিশ্চিত/ }).click();
  await expect(waiter.getByText(/রান্নাঘরে পাঠানো হয়েছে/)).toBeVisible();

  // Make bill: the customer consumed only 1 bottle → reduce 2 → 1 with a reason (order still "new" → no PIN needed).
  await waiter.getByRole('button', { name: /বিল তৈরি/ }).click();
  await waiter.getByText('পানির বোতল').first().click();
  await waiter.locator('dialog[open]').getByRole('button', { name: /সরান/ }).click();
  await waiter.locator('dialog[open]').getByRole('button', { name: /খাওয়া হয়নি/ }).click();
  await waiter.locator('dialog[open]').getByRole('button', { name: /ঠিক আছে/ }).click();
  await expect(waiter.getByText('2 → 1').first()).toBeVisible();
  await waiter.getByRole('button', { name: /বিল তৈরি/ }).last().click();
  await expect(waiter.getByText('2 → 1').first()).toBeVisible();                 // the bill shows the correction

  // Partial payment: ৳10 cash now, ৳10 due with a reason.
  await waiter.getByRole('button', { name: /টাকা গ্রহণ/ }).click();
  await waiter.getByRole('button', { name: /আংশিক পরিশোধ/ }).click();
  await waiter.locator('input[inputmode=decimal]').first().fill('10');
  await waiter.getByRole('button', { name: /পরে দেবেন/ }).click();
  await waiter.getByRole('button', { name: /নিশ্চিত করুন/ }).click();
  await expect(waiter.getByText('আংশিক').first()).toBeVisible();                // receipt stamp

  // Kitchen: separate ticket, Start Preparing → Ready.
  await chef.reload();
  await expect(chef.getByText('#1').first()).toBeVisible();
  await chef.getByRole('button', { name: /রান্না শুরু/ }).click();
  await chef.getByRole('tab', { name: /রান্না হচ্ছে/ }).click();
  await chef.getByRole('button', { name: /^তৈরি/ }).click();

  // Any waiter picks it up, then the table can be emptied (the documented due remains).
  await waiter.goto('/waiter/ready');
  await waiter.getByRole('button', { name: /নিয়ে গেছি/ }).click();
  await expect(waiter.getByText('এখন কোনো অর্ডার তৈরি নেই')).toBeVisible();
  await waiter.goto('/waiter');
  await waiter.getByRole('button', { name: /টেবিল 01/ }).click();
  await waiter.getByRole('button', { name: /টেবিল খালি/ }).click();
  await waiter.getByRole('button', { name: /হ্যাঁ, খালি/ }).click();
  await expect(waiter).toHaveURL(/\/waiter$/);
  await expect(waiter.getByRole('button', { name: /টেবিল 01, খালি/ })).toBeVisible();
});

test('4 · owner sees attributed sales and the due; public menu works without login', async ({ browser }) => {
  const page = await newPage(browser);
  await login(page, state.ownerPhone, state.ownerNewPassword);
  await expect(page.getByText('৳ 20').first()).toBeVisible();                 // billed sales today (1 × ৳20 after the correction)
  await page.goto('/owner/sales');
  await expect(page.getByText('Rubel')).toBeVisible();                         // collector attribution
  await page.goto('/owner/dues');
  await expect(page.getByText('৳ 10').first()).toBeVisible();

  const anon = await newPage(browser);
  await anon.goto(new URL(state.menuUrl).pathname);
  await expect(anon.getByText('পানির বোতল')).toBeVisible();
});
