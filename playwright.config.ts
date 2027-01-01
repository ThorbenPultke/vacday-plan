import { defineConfig } from '@playwright/test';

// Expects a running app with disposable data, see scripts/e2e.
export default defineConfig({
  testDir: 'e2e',
  // The tests share one app and replace its data.
  workers: 1,
  timeout: 15_000,
  forbidOnly: true,
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:8090',
    locale: 'en-GB',
    timezoneId: 'Europe/Berlin',
    trace: 'retain-on-failure',
  },
});
