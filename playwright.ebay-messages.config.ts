import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests', testMatch: 'ebay-messages.spec.ts', workers: 1,
  timeout: 90000,
  use: { baseURL: 'http://localhost:4326', headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'chromium' },
  webServer: {
    command: 'npm run dev -- --port 4326 --ignore-lock', url: 'http://localhost:4326', reuseExistingServer: false,
    env: { PUBLIC_LOCAL_PREVIEW: 'false', PUBLIC_SUPABASE_URL: 'https://sellio-test.supabase.co', PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'test-key' },
  },
});
