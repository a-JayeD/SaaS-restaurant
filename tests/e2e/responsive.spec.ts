// Prompt 3 §5: layout audit on four viewports (small Android, typical Android, tablet, desktop) over the real
// production build with the API mocked. For every screen: no horizontal overflow, interactive targets meet FR-UX-03
// (≥ 48 px hit area incl. pseudo-element extensions; inline text links exempt), Bangla font actually loaded,
// images lazy and sized. Results are attached to the report as JSON for the audit document.
import { appendFileSync, mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { mockApi, publicMenu } from './mocks';
import { login } from './staff-fixtures';

test.use({ serviceWorkers: 'block' });

type Audit = {
  screen: string; overflowX: number; offenders: string[]; smallTargets: string[]; bengaliFontLoaded: boolean;
  images: { total: number; notLazy: number; unsized: number };
};

async function audit(page: Page, screen: string): Promise<Audit> {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  // After a full reload the browser starts fetching the Bengali font only when Bangla text is laid out, which can be
  // after fonts.ready resolved. If the page shows Bangla, give the font up to 5 s; if it never loads, the check fails.
  await page.waitForFunction(
    () => !/[ঀ-৿]/.test(document.body.innerText) || Array.from(document.fonts).some((f) => /Bengali/i.test(f.family) && f.status === 'loaded'),
    null, { timeout: 5000 },
  ).catch(() => {});
  const result = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const describe = (el: Element) => `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.split(/\s+/).filter(Boolean).slice(0, 2).join('.') : ''} "${(el.textContent ?? '').trim().slice(0, 30)}"`;
    const clippedByAncestor = (el: Element) => {
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(p).overflowX)) return true;
      }
      return false;
    };
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !el.closest('dialog:not([open])');
    };
    const offenders: string[] = [];
    for (const el of Array.from(document.body.querySelectorAll('*'))) {
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      if ((r.right > vw + 1 || r.left < -1) && !clippedByAncestor(el)) offenders.push(`${describe(el)} [${Math.round(r.left)}…${Math.round(r.right)} of ${vw}]`);
    }
    const smallTargets: string[] = [];
    for (const el of Array.from(document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab], summary'))) {
      if (!visible(el)) continue;
      if (el.tagName === 'A' && getComputedStyle(el).display === 'inline') continue;        // WCAG 2.5.8 inline-link exception
      if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio') && el.closest('label')) continue;   // the label is the target
      // A control inside its <label> is activated by the whole label (e.g. switch rows): the label is the target.
      const label = el.closest('label');
      const r = label && label.getBoundingClientRect().height >= el.getBoundingClientRect().height ? label.getBoundingClientRect() : el.getBoundingClientRect();
      // Hit-area extensions via ::after/::before with negative insets count (design system §205).
      let w = r.width, h = r.height;
      for (const pseudo of ['::after', '::before']) {
        const s = getComputedStyle(el, pseudo);
        if (s.content === 'none' || s.position !== 'absolute') continue;
        const ext = (v: string) => Math.max(0, -parseFloat(v) || 0);
        h = Math.max(h, r.height + ext(s.top) + ext(s.bottom));
        w = Math.max(w, r.width + ext(s.left) + ext(s.right));
      }
      if (Math.min(w, h) < 48 - 0.5) smallTargets.push(`${describe(el)} ${Math.round(w)}×${Math.round(h)}`);
    }
    const bengaliFontLoaded = Array.from(document.fonts).some((f) => /Bengali/i.test(f.family) && f.status === 'loaded');
    const imgs = Array.from(document.images).filter(visible);
    return {
      overflowX: document.documentElement.scrollWidth - vw,
      offenders: offenders.slice(0, 12),
      smallTargets,
      bengaliFontLoaded,
      images: {
        total: imgs.length,
        notLazy: imgs.filter((i) => i.loading !== 'lazy' && !i.closest('header')).length,
        unsized: imgs.filter((i) => !(i.getAttribute('width') && i.getAttribute('height')) && getComputedStyle(i).aspectRatio === 'auto').length,
      },
    };
  });
  return { screen, ...result };
}

function check(a: Audit) {
  expect.soft(a.overflowX, `${a.screen}: page scrolls horizontally`).toBeLessThanOrEqual(0);
  expect.soft(a.offenders, `${a.screen}: elements outside the viewport`).toEqual([]);
  expect.soft(a.smallTargets, `${a.screen}: targets under 48 px (FR-UX-03)`).toEqual([]);
  // The modern_cards / minimal menu templates deliberately use the device's Bengali system font (Android ships Noto Sans
  // Bengali) to keep the customer menu light (D-48); everything else must have loaded a bundled Bengali web font.
  if (!/^menu:(modern_cards|minimal)$/.test(a.screen)) expect.soft(a.bengaliFontLoaded, `${a.screen}: Bangla web font not loaded`).toBe(true);
  expect.soft(a.images.unsized, `${a.screen}: images without reserved size (layout shift)`).toBe(0);
}

// Each audit is appended to test-results/layout-audit-<project>.jsonl (survives worker restarts after soft failures).
const results = {
  push(a: Audit) {
    mkdirSync('test-results', { recursive: true });
    appendFileSync(`test-results/layout-audit-${test.info().project.name}.jsonl`, `${JSON.stringify(a)}\n`);
    mine.push(a);
  },
  filter: (fn: (a: Audit) => boolean) => mine.filter(fn),
};
const mine: Audit[] = [];

test('public menu: all five templates', async ({ page }) => {
  await mockApi(page, { rpcs: { get_public_menu: publicMenu('modern_cards') } });
  for (const key of ['classic', 'modern_cards', 'minimal', 'premium_dark', 'bengali_heritage']) {
    await page.goto(`/m/k7p2qxa?template=${key}`);
    await expect(page.getByText('চিকেন বার্গার').first()).toBeVisible();
    const a = await audit(page, `menu:${key}`);
    expect.soft(a.images.notLazy, `menu:${key}: only the first (LCP) item image may load eagerly`).toBeLessThanOrEqual(1);
    results.push(a);
    check(a);
  }
});

test('login', async ({ page }) => {
  await mockApi(page);
  await page.goto('/login');
  const a = await audit(page, 'login');
  results.push(a);
  check(a);
});

test('waiter: tables, menu picker, order review, ready, orders', async ({ page }) => {
  await login(page, 'waiter');
  await expect(page.getByRole('button', { name: /টেবিল 01/ })).toBeVisible();
  results.push(await audit(page, 'waiter:tables'));
  await page.getByRole('button', { name: /টেবিল 01/ }).click();
  await expect(page.getByText('কফি').first()).toBeVisible();
  results.push(await audit(page, 'waiter:menu-picker'));
  await page.getByRole('button', { name: /যোগ করুন/ }).first().click();
  await page.getByRole('button', { name: /দেখুন/ }).click();
  await expect(page.getByRole('button', { name: /অর্ডার নিশ্চিত/ })).toBeVisible();
  results.push(await audit(page, 'waiter:order-review'));
  for (const path of ['/waiter/ready', '/waiter/orders', '/waiter/more']) {
    await page.goto(path);
    results.push(await audit(page, `waiter:${path.split('/').pop()}`));
  }
  results.filter((r) => r.screen.startsWith('waiter:')).forEach(check);
});

test('kitchen board', async ({ page }) => {
  await login(page, 'chef');
  await expect(page.getByText('#101')).toBeVisible();
  const a = await audit(page, 'kitchen');
  results.push(a);
  check(a);
});

test('owner: home, menu, staff, direct sale, QR, settings', async ({ page }) => {
  await login(page, 'owner');
  await expect(page.getByText('৳ 12,50,500').or(page.getByText('৳ 1,250,500')).first()).toBeVisible();
  results.push(await audit(page, 'owner:home'));
  for (const path of ['/owner/menu', '/owner/staff', '/owner/direct-sale/new', '/owner/qr', '/owner/settings', '/owner/more']) {
    await page.goto(path);
    results.push(await audit(page, `owner:${path.slice(7)}`));
  }
  results.filter((r) => r.screen.startsWith('owner:')).forEach(check);
});

test('admin: dashboard and create-restaurant form', async ({ page }) => {
  await login(page, 'admin');
  await expect(page.getByText('প্ল্যাটফর্মের সারসংক্ষেপ').first()).toBeVisible();
  results.push(await audit(page, 'admin:home'));
  await page.goto('/admin/restaurants/new');
  results.push(await audit(page, 'admin:restaurants/new'));
  results.filter((r) => r.screen.startsWith('admin:')).forEach(check);
});
