import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  testIgnore: ['auth.spec.ts', 'login-ux.spec.ts', 'products-production.spec.ts', 'public-demo.spec.ts', 'hostinger-browser.spec.ts', 'ebay-messages.spec.ts', 'mail-channel.spec.ts', 'messages-volume.spec.ts', 'message-commerce-context.spec.ts', 'company-ai-settings.spec.ts'],
  use: { baseURL: 'http://localhost:4321', headless: true, channel: 'chromium' },
  webServer: { command: 'npm run dev', url: 'http://localhost:4321/admin', reuseExistingServer: !process.env.CI },
});
