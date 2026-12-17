import { defineConfig } from '@playwright/test';
const liveURL = process.env.HOSTINGER_TEST_BASE_URL;
export default defineConfig({
  testDir: './tests', testMatch: 'hostinger-browser.spec.ts',
  use: { baseURL: liveURL || 'http://127.0.0.1:4439', headless: true, channel: 'chromium' },
  webServer: liveURL ? undefined : {
    command: 'node dist-hostinger/static.mjs', url: 'http://127.0.0.1:4439/healthz',
    env: { WEB_ROLE: 'panel', STATIC_ROOT: 'dist-hostinger/panel/public', PORT: '4439', APP_ORIGIN: 'http://127.0.0.1:4439' },
    reuseExistingServer: false,
  },
});
