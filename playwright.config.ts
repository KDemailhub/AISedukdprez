import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright E2E smoke suite.
 *
 * Run locally:
 *   bun add -d @playwright/test
 *   bunx playwright install --with-deps chromium
 *   E2E_BASE_URL=http://localhost:8080 bunx playwright test
 *
 * Optional: set E2E_BASE_URL to point at the preview or production URL.
 */
const baseURL = process.env.E2E_BASE_URL || 'http://localhost:8080';

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  expect: { timeout: 5_000 },
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    viewport: { width: 1280, height: 800 },
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
});
