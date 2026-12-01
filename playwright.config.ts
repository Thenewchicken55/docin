import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;
const BASE_URL = `http://127.0.0.1:${PORT}`;

// Playwright's bundled Chromium needs macOS 14+; on older macOS run with
// PLAYWRIGHT_CHANNEL=chrome to use the installed Google Chrome instead.
const channel = process.env.PLAYWRIGHT_CHANNEL as 'chrome' | 'msedge' | undefined;
const browser = process.env.PLAYWRIGHT_BROWSER ?? 'chromium';
if (!['chromium', 'firefox', 'webkit'].includes(browser)) throw new Error(`Unsupported PLAYWRIGHT_BROWSER: ${browser}`);
const device = browser === 'firefox' ? 'Desktop Firefox' : browser === 'webkit' ? 'Desktop Safari' : 'Desktop Chrome';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 2 : undefined,
  timeout: 30_000,
  expect: { timeout: 7_000 },
  reporter: process.env.CI
    ? [['list'], ['html', { open: 'never' }]]
    : [['list']],
  use: {
    baseURL: BASE_URL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: browser,
      use: {
        ...devices[device],
        viewport: { width: 1280, height: 800 },
        ...(browser === 'chromium' && channel ? { channel } : {}),
      },
    },
  ],
  // `bun run test:e2e` builds first; this only serves the production output on 4173.
  webServer: {
    command: `bun run preview -- --port ${PORT} --strictPort --host 127.0.0.1`,
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
