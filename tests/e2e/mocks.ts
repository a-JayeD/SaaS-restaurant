// Network-level mocks of the Supabase API for the smoke suite. Shapes mirror the real RPC responses.
import type { BrowserContext, Page, Route } from '@playwright/test';

const b64u = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
export function fakeJwt(sub: string) {
  const now = Math.floor(Date.now() / 1000);
  return `${b64u({ alg: 'HS256', typ: 'JWT' })}.${b64u({ sub, role: 'authenticated', aud: 'authenticated', exp: now + 3600, iat: now, session_id: 's-' + sub, email: `${sub}@auth.restaurant-os.local` })}.sig`;
}

export const RID = '11111111-1111-4111-8111-111111111111';
const settings = { default_ui_language: 'bn_en', numeral_style: 'latin', business_day_start_hour: 4, served_correction_policy: 'owner_pin', kitchen_late_minutes: 15, vat_percent: 0, service_charge_percent: 0 };
const ws = (role: string, extra: Record<string, unknown> = {}) => ({
  membership_id: 'm-' + role, restaurant_id: RID, name: 'Demo Kitchen', display_name_bn: 'ডেমো কিচেন', display_name_en: 'Demo Kitchen', logo_path: null,
  role, restaurant_status: 'active', membership_status: 'active', accessible: true, menu_code: role === 'owner' ? 'k7p2qxa' : null,
  timezone: 'Asia/Dhaka', current_business_date: '2026-11-30', settings, ...extra,
});

export function context(kind: 'waiter' | 'chef' | 'owner' | 'admin' | 'multi' | 'blocked') {
  const profile = { id: 'u-' + kind, full_name: kind === 'admin' ? 'Platform Admin' : 'Rahim', phone: '+8801700000003', avatar_path: null, ui_language: null, numeral_style: null, theme: 'system', lite_mode: 'auto', audio_assist: false, must_change_password: false, is_active: true };
  const workspaces = kind === 'admin' ? [] : kind === 'multi' ? [ws('owner'), { ...ws('waiter'), restaurant_id: '22222222-2222-4222-8222-222222222222', name: 'Second Branch', display_name_bn: 'দ্বিতীয় শাখা' }]
    : kind === 'blocked' ? [{ ...ws('waiter'), restaurant_status: 'suspended', accessible: false }] : [ws(kind)];
  return { profile, is_platform_admin: kind === 'admin', session_revoked: false, workspaces, system: { support_phone: '+8801700000000', maintenance_banner: null }, server_now: new Date().toISOString() };
}

export const tables = [
  { table_id: 't1', label: '01', sort_order: 1, session: null },
  { table_id: 't2', label: '02', sort_order: 2, session: { id: 's2', opened_at: new Date(Date.now() - 25 * 60000).toISOString(), opened_by_name: 'Rahim', orders: { new: 1, preparing: 1, ready: 1, picked_up: 0, total: 3 }, unbilled_orders: 3, running_total: 870, open_bills: 0, has_due: false, outstanding_due: 0 } },
  { table_id: 't3', label: 'VIP-1', sort_order: 3, session: null },
];

export const publicMenu = (templateKey = 'modern_cards') => ({
  status: 'ok',
  menu_version: '2026-11-30T05:00:00Z',
  restaurant: { name: 'Demo Kitchen', display_name_bn: 'ডেমো কিচেন', display_name_en: 'Demo Kitchen', tagline_bn: 'ঘরের স্বাদ', tagline_en: 'Taste of home', logo_path: null, cover_path: null, address: 'Road 10, Mirpur 1, Dhaka', contact_phone: '+8801711000000' },
  template: { key: templateKey, config: {} },
  settings: { show_unavailable: true, default_language: 'bn_en', numeral_style: 'latin' },
  categories: [
    { id: 'c1', name_bn: 'বার্গার', name_en: 'Burgers', items: [
      { id: 'i1', name_bn: 'চিকেন বার্গার', name_en: 'Chicken Burger', description_bn: 'ক্রিস্পি চিকেন, চিজ', description_en: 'Crispy chicken, cheese', price: 250, image: { thumb: `${RID}/items/i1/abc-320.webp`, full: `${RID}/items/i1/abc-960.webp` }, available: true },
      { id: 'i2', name_bn: 'বিফ বার্গার', name_en: 'Beef Burger', description_bn: null, description_en: null, price: 320, image: null, available: false },
    ] },
    { id: 'c2', name_bn: 'পানীয়', name_en: 'Drinks', items: [
      { id: 'i3', name_bn: 'কফি', name_en: 'Coffee', description_bn: null, description_en: null, price: 120, image: null, available: true },
    ] },
  ],
});

const PNG_1x1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

/** Install API mocks. `rpcs` maps RPC name → response (or function). */
export async function mockApi(page: Page | BrowserContext, opts: { rpcs?: Record<string, unknown | ((body: any) => unknown)>; password?: string; userId?: string } = {}) {
  const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body), headers: { 'access-control-allow-origin': '*' } });
  await page.route('**/auth/v1/token**', async (route) => {
    const body = route.request().postDataJSON() as { email?: string; password?: string };
    if (opts.password && body.password !== opts.password) return json(route, 400, { code: 'invalid_credentials', error: 'invalid_grant', error_description: 'Invalid login credentials', msg: 'Invalid login credentials' });
    const sub = opts.userId ?? 'u-test';
    const now = Math.floor(Date.now() / 1000);
    return json(route, 200, { access_token: fakeJwt(sub), token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, refresh_token: 'r-' + sub,
      user: { id: sub, aud: 'authenticated', role: 'authenticated', email: body.email, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } });
  });
  await page.route('**/auth/v1/logout**', (route) => route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } }));
  await page.route('**/rest/v1/rpc/**', async (route) => {
    const name = new URL(route.request().url()).pathname.split('/').pop()!;
    const handler = opts.rpcs?.[name];
    if (handler === undefined) return json(route, 404, { message: `unmocked rpc ${name}` });
    const body = route.request().postDataJSON();
    return json(route, 200, typeof handler === 'function' ? (handler as (b: any) => unknown)(body) : handler);
  });
  await page.route('**/rest/v1/notifications**', (route) => json(route, 200, []));
  await page.route('**/rest/v1/restaurant_settings**', (route) => json(route, 200, { restaurant_id: RID, customization_presets: [], menu_template_key: 'modern_cards', vat_percent: 0, service_charge_percent: 0 }));
  await page.route('**/rest/v1/restaurant_tables**', (route) => json(route, 200, [{ id: 't1', restaurant_id: RID, label: '01', sort_order: 1, is_active: true }]));
  await page.route('**/rest/v1/menu_categories**', (route) => json(route, 200, [{ id: 'c1', restaurant_id: RID, name_bn: 'বার্গার', name_en: 'Burgers', sort_order: 1, is_visible: true, archived_at: null }]));
  await page.route('**/rest/v1/menu_items**', (route) => json(route, 200, []));
  await page.route('**/rest/v1/restaurant_memberships**', (route) => json(route, 200, []));
  await page.route('**/storage/v1/object/public/**', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: PNG_1x1 }));
  await page.route('**/realtime/v1/**', (route) => route.abort());
}
