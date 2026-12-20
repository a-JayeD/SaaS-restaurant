// Prompt 3 §5: behaviour on bad networks, server failures, double taps, lost realtime, PWA installability and
// menu speed — against the real production build (API mocked). Every assertion checks that the UI never shows a
// success that did not happen.
import { expect, test, type Page, type Route } from '@playwright/test';
import { context as ctxFor, mockApi, publicMenu } from './mocks';
import { login } from './staff-fixtures';

const ORDER_OK = { order_id: 'o9', order_no: 9, session_id: 's9', table_label: '01' };
const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body), headers: { 'access-control-allow-origin': '*' } });

async function toReview(page: Page) {
  await page.getByRole('button', { name: /টেবিল 01/ }).click();
  await page.getByRole('button', { name: /যোগ করুন/ }).first().click();
  await page.getByRole('button', { name: /দেখুন/ }).click();
  await expect(page.getByRole('button', { name: /অর্ডার নিশ্চিত/ })).toBeVisible();
}

test.describe('no false success', () => {
  test.use({ serviceWorkers: 'block' });

  test('offline: banner + last data stay visible; confirming fails honestly; works once online, exactly one order', async ({ page, context }) => {
    const calls: unknown[] = [];
    let offline = false;
    await login(page, 'waiter');
    // Route mocks answer even under offline emulation, so the mock itself refuses while "offline", like a real network.
    await page.route('**/rest/v1/**', (route) => (offline ? route.abort('internetdisconnected') : route.fallback()));
    await page.route('**/rest/v1/rpc/place_order', (route) => {
      if (offline) return route.abort('internetdisconnected');
      calls.push(route.request().postDataJSON());
      return json(route, 200, ORDER_OK);
    });
    await toReview(page);
    offline = true;
    await context.setOffline(true);
    await expect(page.getByText('ইন্টারনেট নেই — দেখছেন শেষ তথ্য')).toBeVisible();
    await page.getByRole('button', { name: /অর্ডার নিশ্চিত/ }).click();
    await expect(page.getByText('ইন্টারনেট নেই', { exact: true }).locator('visible=true').first()).toBeVisible();
    await expect(page).toHaveURL(/\/order\/review$/);
    await expect(page.getByText(/রান্নাঘরে পাঠানো হয়েছে/)).toHaveCount(0);
    expect(calls).toHaveLength(0);
    offline = false;
    await context.setOffline(false);
    await expect(page.getByText('ইন্টারনেট নেই — দেখছেন শেষ তথ্য')).toHaveCount(0);
    await page.getByRole('button', { name: /অর্ডার নিশ্চিত/ }).click();
    await expect(page.getByText(/রান্নাঘরে পাঠানো হয়েছে/)).toBeVisible();
    expect(calls).toHaveLength(1);
  });

  test('server error: shows the error, stays on the form, and the retry reuses the same idempotency key', async ({ page }) => {
    const keys: string[] = [];
    await login(page, 'waiter');
    await page.route('**/rest/v1/rpc/place_order', (route) => {
      keys.push((route.request().postDataJSON() as { p_idempotency_key: string }).p_idempotency_key);
      return keys.length === 1 ? json(route, 500, { message: 'upstream connect error', code: 'XX000' }) : json(route, 200, ORDER_OK);
    });
    await toReview(page);
    await page.getByRole('button', { name: /অর্ডার নিশ্চিত/ }).click();
    await expect(page.getByText('কিছু একটা সমস্যা হয়েছে').first()).toBeVisible();
    await expect(page).toHaveURL(/\/order\/review$/);
    await page.getByRole('button', { name: /অর্ডার নিশ্চিত/ }).click();
    await expect(page.getByText(/রান্নাঘরে পাঠানো হয়েছে/)).toBeVisible();
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);          // the server deduplicates: a lost response can never create a second order
  });

  test('slow network + double/triple tap: one request, button busy while waiting', async ({ page }) => {
    let calls = 0;
    await login(page, 'waiter');
    await page.route('**/rest/v1/rpc/place_order', async (route) => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 2500));
      return json(route, 200, ORDER_OK);
    });
    await toReview(page);
    const confirm = page.getByRole('button', { name: /অর্ডার নিশ্চিত/ });
    await confirm.dblclick();
    await confirm.click({ force: true, timeout: 1000 }).catch(() => {});   // a third impatient tap
    await expect(confirm).toBeDisabled();
    await expect(page.getByText(/রান্নাঘরে পাঠানো হয়েছে/)).toBeVisible({ timeout: 10_000 });
    expect(calls).toBe(1);
  });

  test('realtime blocked: degraded indicator is shown, and coming back online refetches immediately', async ({ page, context }) => {
    let overviewCalls = 0;
    await login(page, 'waiter');                      // mocks abort every realtime connection
    page.on('request', (r) => { if (r.url().includes('/rpc/get_table_overview')) overviewCalls += 1; });
    await expect(page.locator('[title="reconnecting"]')).toBeVisible({ timeout: 20_000 });
    const before = overviewCalls;
    await context.setOffline(true);
    await context.setOffline(false);
    await expect.poll(() => overviewCalls, { timeout: 10_000 }).toBeGreaterThan(before);
  });

  test('session expired on the server: user is told to log in again, not shown stale success', async ({ page }) => {
    await login(page, 'waiter');
    await page.route('**/rest/v1/rpc/place_order', (route) => json(route, 401, { code: 'PGRST301', message: 'JWT expired' }));
    await toReview(page);
    await page.getByRole('button', { name: /অর্ডার নিশ্চিত/ }).click();
    await expect(page.getByText('আবার লগইন করুন').first()).toBeVisible();
    await expect(page.getByText(/রান্নাঘরে পাঠানো হয়েছে/)).toHaveCount(0);
  });
});

test.describe('public menu speed on throttled networks (Chrome DevTools presets)', () => {
  test.use({ serviceWorkers: 'block' });
  const presets = {
    'Fast 3G': { latency: 562.5, downloadThroughput: (1.44 * 1024 * 1024) / 8, uploadThroughput: (675 * 1024) / 8, budgetMs: 6000 },
    'Slow 3G': { latency: 2000, downloadThroughput: (400 * 1024) / 8, uploadThroughput: (400 * 1024) / 8, budgetMs: 15000 },
  } as const;
  for (const [name, p] of Object.entries(presets)) {
    test(`${name}: first menu item visible within ${p.budgetMs / 1000} s (cold load)`, async ({ page }, info) => {
      await mockApi(page, { rpcs: { get_public_menu: publicMenu('modern_cards') } });
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Network.enable');
      await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
      await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: p.latency, downloadThroughput: p.downloadThroughput, uploadThroughput: p.uploadThroughput });
      const t0 = Date.now();
      await page.goto('/m/k7p2qxa', { waitUntil: 'commit' });
      await expect(page.getByText('চিকেন বার্গার').first()).toBeVisible({ timeout: p.budgetMs + 10_000 });
      const ms = Date.now() - t0;
      const bytes = await page.evaluate(() => performance.getEntriesByType('resource').concat(performance.getEntriesByType('navigation'))
        .reduce((n, e) => n + ((e as PerformanceResourceTiming).transferSize || 0), 0));
      await info.attach('timing', { body: JSON.stringify({ preset: name, firstItemMs: ms, transferredBytes: bytes }), contentType: 'application/json' });
      console.log(`[menu-speed] ${name}: first item after ${ms} ms, ${Math.round(bytes / 1024)} KB transferred`);
      expect(ms).toBeLessThan(p.budgetMs);
    });
  }
});

test.describe('PWA installability and offline shell', () => {
  test.use({ serviceWorkers: 'allow' });

  test('manifest is complete and every icon is served', async ({ request }) => {
    const res = await request.get('/manifest.webmanifest');
    expect(res.ok()).toBe(true);
    const m = await res.json();
    expect(m).toMatchObject({ display: 'standalone', start_url: '/login', scope: '/' });
    expect(m.name).toBeTruthy();
    expect(m.short_name.length).toBeLessThanOrEqual(15);
    const sizes = m.icons.map((i: { sizes: string; purpose?: string }) => `${i.sizes}${i.purpose ? ':' + i.purpose : ''}`);
    expect(sizes).toEqual(expect.arrayContaining(['192x192', '512x512', '512x512:maskable']));
    for (const icon of m.icons) {
      const r = await request.get(icon.src);
      expect(r.ok(), icon.src).toBe(true);
      expect(r.headers()['content-type']).toContain('image/png');
    }
  });

  test('service worker activates, controls the page, and the app shell + public menu open offline', async ({ page, context }) => {
    await mockApi(context, { rpcs: { get_public_menu: publicMenu('modern_cards'), get_my_context: ctxFor('waiter') } });
    await page.goto('/login');
    expect(await page.evaluate(async () => !!(await navigator.serviceWorker.ready).active)).toBe(true);
    await page.reload();
    expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    await page.goto('/m/k7p2qxa');
    await expect(page.getByText('চিকেন বার্গার').first()).toBeVisible();

    await context.setOffline(true);
    await page.goto('/login');
    await expect(page.getByRole('button', { name: /প্রবেশ করুন/ })).toBeVisible();        // precached shell
    await page.goto('/m/k7p2qxa');
    await expect(page.getByText('চিকেন বার্গার').first()).toBeVisible();                    // cached menu data
    await context.setOffline(false);
  });
});
