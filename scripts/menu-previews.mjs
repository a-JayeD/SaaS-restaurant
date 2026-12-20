// Takes the theme thumbnails shown to owners (public/menu-previews/<key>.webp) from the real public menu pages with a demo
// menu made of library food. Run after `npm run build`:  npm run menu:previews
// Optional: OUT=<dir> writes full-page PNGs there as well (for reviewing the designs).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium, devices } from '@playwright/test';
import { preview } from 'vite';

const KEYS = ['modern_cards', 'classic', 'bengali_heritage', 'premium_dark', 'minimal'];
const PICK = { rice: ['kacchi-biryani', 'chicken-biryani', 'bhuna-khichuri', 'plain-rice'], kebab: ['tandoori-chicken', 'sheekh-kebab', 'naan'], fast: ['beef-burger', 'fried-chicken', 'french-fries'],
  dessert: ['gulab-jamun', 'firni', 'faluda'], drink: ['borhani', 'lassi', 'milk-tea'] };
const PRICE = [320, 280, 220, 40, 180, 150, 50, 260, 340, 120, 60, 90, 160, 70, 100, 40];

const src = readFileSync('src/data/food-library.ts', 'utf8');
const foods = new Map(src.match(/const ROWS = `\n([\s\S]*?)\n`/)[1].split('\n').map((r) => { const [slug, , bn, en, dbn, den] = r.split('|'); return [slug, { bn, en, dbn, den }]; }));
const cats = [...src.matchAll(/\{ key: '(\w+)', bn: '([^']+)', en: '([^']+)' \}/g)].map(([, key, bn, en]) => ({ key, bn, en })).filter((c) => PICK[c.key]);
let n = 0;
const menu = {
  status: 'ok', menu_version: 'preview', template: { key: 'modern_cards', config: {} }, settings: { show_unavailable: true, default_language: 'bn_en', numeral_style: 'latin' },
  restaurant: { name: 'Shad Bahar', display_name_bn: 'স্বাদ বাহার', display_name_en: 'Shad Bahar', tagline_bn: 'ঘরের স্বাদ, রেস্টুরেন্টের আয়োজন', tagline_en: 'Home taste, restaurant style', logo_path: null, cover_path: null, address: 'ধানমন্ডি ২৭, ঢাকা', contact_phone: '+8801700000000' },
  categories: cats.map((c) => ({ id: c.key, name_bn: c.bn, name_en: c.en, items: PICK[c.key].map((slug) => {
    const f = foods.get(slug);
    if (!f) throw new Error(`no library food "${slug}"`);
    return { id: slug, name_bn: f.bn, name_en: f.en, description_bn: f.dbn, description_en: f.den, price: PRICE[n++], image: { thumb: `library/${slug}-320.webp`, full: `library/${slug}-960.webp` }, available: slug !== 'naan' };
  }) })),
};

const server = await preview({ preview: { host: '127.0.0.1', port: 4179, strictPort: true }, logLevel: 'error' });
const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' });
const page = await browser.newPage({ ...devices['Pixel 5'], viewport: { width: 390, height: 693 }, deviceScaleFactor: 2, serviceWorkers: 'block' });
page.on('pageerror', (e) => console.error('page error:', e.message));
await page.route('**/rest/v1/rpc/get_public_menu**', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ...menu, template: { key: current, config: {} } }) }));
let current = KEYS[0];
mkdirSync('public/menu-previews', { recursive: true });
for (const key of KEYS) {
  current = key;
  await page.goto('http://127.0.0.1:4179/m/preview1');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForSelector('h1');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(3600);
  const png = await page.screenshot();
  const webp = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = 585; c.height = Math.round(585 * img.height / img.width);
    const x = c.getContext('2d');
    x.imageSmoothingQuality = 'high';
    x.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/webp', 0.82).split(',')[1];
  }, png.toString('base64'));
  writeFileSync(`public/menu-previews/${key}.webp`, Buffer.from(webp, 'base64'));
  if (process.env.OUT) {
    mkdirSync(process.env.OUT, { recursive: true });
    for (let y = 0, i = 0; i < Number(process.env.PAGES ?? 4); i++, y += 640) {
      await page.evaluate((top) => scrollTo({ top, behavior: 'instant' }), y);
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${process.env.OUT}/${key}-${i}.png` });
    }
  }
  console.log('✓', key);
}
await browser.close();
await server.close();
