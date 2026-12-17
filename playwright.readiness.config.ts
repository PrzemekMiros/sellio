import { defineConfig } from '@playwright/test';

const production = process.env.READINESS_PRODUCTION === 'true';
export default defineConfig({
  testDir: './tests',
  testMatch: production ? 'products-production.spec.ts' : [
    'products-pro-table.spec.ts', 'product-editor-save.spec.ts',
    'product-bulk-ai.spec.ts', 'product-store-picker.spec.ts', 'design-system-panel.spec.ts',
  ],
  workers: 1,
  use: { baseURL: 'http://localhost:4325', headless: true, channel: 'chromium' },
  webServer: {
    command: production
      ? 'npx astro build --config astro.readiness.config.mjs && npx astro preview --config astro.readiness.config.mjs --port 4325'
      : 'npx astro dev --config astro.readiness.config.mjs --port 4325 --ignore-lock',
    url: 'http://localhost:4325/admin/produkty/lista',
    timeout: 120000,
    reuseExistingServer: false,
    env: {
      PUBLIC_SUPABASE_URL: 'https://sellio-test.supabase.co',
      PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'test-publishable-key',
      PUBLIC_LOCAL_PREVIEW: production ? 'false' : 'true',
    },
  },
});
