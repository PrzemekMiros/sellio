import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests', testMatch: 'public-demo.spec.ts',
  use: { baseURL: 'http://localhost:4322', headless: true, channel: 'chromium' },
  webServer: { command: 'npm run preview -- --port 4322', url: 'http://localhost:4322/demo/', reuseExistingServer: false },
});
