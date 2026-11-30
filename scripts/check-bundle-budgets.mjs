// Fails the build when gzipped JS budgets are exceeded (SYSTEM_ARCHITECTURE §3.1, §6):
// staff app initial ≤ 200 KB gz, public menu (entry + largest template) ≤ 70 KB gz.
import { readFileSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';

const dist = 'dist';
const gz = (file) => gzipSync(readFileSync(join(dist, file))).length;
function entryScripts(html) {
  const src = readFileSync(join(dist, html), 'utf8');
  const files = new Set();
  for (const m of src.matchAll(/(?:src|href)="\/(assets\/[^"]+\.js)"/g)) files.add(m[1]);
  return [...files];
}
const kb = (b) => (b / 1024).toFixed(1) + ' KB';
const main = entryScripts('index.html').reduce((a, f) => a + gz(f), 0);
const menuEntry = entryScripts('menu.html').reduce((a, f) => a + gz(f), 0);
const templates = readdirSync(join(dist, 'assets')).filter((f) => /^(classic|modern_cards|minimal|premium_dark|bengali_heritage)-.*\.js$/.test(f));
const biggestTemplate = Math.max(0, ...templates.map((f) => gz(join('assets', f))));
const menu = menuEntry + biggestTemplate;
console.log(`staff initial JS: ${kb(main)} gz (budget 200 KB)`);
console.log(`public menu JS:   ${kb(menu)} gz incl. largest template (budget 70 KB)`);
let failed = false;
if (main > 200 * 1024) { console.error('✗ staff app over budget'); failed = true; }
if (menu > 70 * 1024) { console.error('✗ public menu over budget'); failed = true; }
if (failed) process.exit(1);
console.log('✓ bundle budgets OK');
