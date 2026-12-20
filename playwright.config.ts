import { defineConfig, devices } from '@playwright/test';

// Two suites:
//  • smoke  — UI wiring with the Supabase API mocked at the network layer (no backend needed).
//  • full   — complete business flows against a REAL backend (`supabase start` + functions, or the local stack).
//             Enabled with E2E_FULL=1 and E2E_BASE_URL pointing at a build configured for that backend.
const full = process.env.E2E_FULL === '1';
const chrome = process.env.CI ? undefined : 'chrome';
// Prompt 3 §5 viewports: small Android, typical Android, Android tablet (landscape, kitchen), desktop.
const VIEWPORTS = {
  'android-small': { viewport: { width: 360, height: 640 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: devices['Galaxy S9+'].userAgent },
  'android-typical': { ...devices['Pixel 7'] },
  'tablet': { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.5, isMobile: true, hasTouch: true, userAgent: devices['Galaxy Tab S4 landscape'].userAgent },
  'desktop': { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false },
};
const baseURL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:4173';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 2,                  // four Chromes at once freeze an 8 GB laptop
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL,
    trace: 'retain-on-failure',
    // Chromium projects set `channel` themselves (installed Chrome locally, downloaded Chromium on CI).
    locale: 'bn-BD',
    timezoneId: 'Asia/Dhaka',
  },
  projects: [
    { name: 'smoke-phone', testMatch: /smoke\.spec\.ts/, use: { ...devices['Pixel 5'], channel: chrome } },
    ...Object.entries(VIEWPORTS).map(([name, use]) => ({ name: `layout-${name}`, testMatch: /responsive\.spec\.ts/, use: { ...use, channel: chrome } })),
    { name: 'resilience-phone', testMatch: /resilience\.spec\.ts/, use: { ...devices['Pixel 5'], channel: chrome } },
    // Browser compatibility (opt-in: COMPAT=1). Edge uses the installed browser; Firefox/WebKit need
    // `npx playwright install firefox webkit` once. WebKit is the closest automatable proxy for iOS Safari.
    ...(process.env.COMPAT === '1' ? [
      { name: 'compat-edge', testMatch: /smoke\.spec\.ts/, use: { ...devices['Pixel 5'], channel: 'msedge' } },
      { name: 'compat-firefox', testMatch: /smoke\.spec\.ts/, use: { ...devices['Desktop Firefox'], viewport: { width: 393, height: 851 } } },
      { name: 'compat-webkit', testMatch: /smoke\.spec\.ts/, use: { ...devices['iPhone 13'] } },
    ] : []),
    ...(process.env.SCREENS === '1' ? [{ name: 'screens', testMatch: /screens\.spec\.ts/, use: { ...devices['Pixel 5'], channel: 'chrome' } }] : []),
    ...(full ? [{ name: 'full-phone', testMatch: /full-flow\.spec\.ts/, use: { ...devices['Pixel 5'], channel: process.env.CI ? undefined : 'chrome' } }] : []),
  ],
  webServer: process.env.E2E_BASE_URL ? undefined : {
    command: 'npx vite preview --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173/login',
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
