import { test, expect } from '@playwright/test';

for (const theme of ['light', 'dark']) {
  for (const provider of ['woocommerce', 'prestashop']) {
    test(`${provider}: dodanie połączenia, ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width: theme === 'light' ? 320 : 1440, height: 900 });
      await page.addInitScript(value => localStorage.setItem('sellio-admin-theme', value), theme);
      await page.route('**/src/lib/local-preview.ts*', route => route.fulfill({ contentType: 'application/javascript', body: `
        export async function previewDatabase() { return Response.json([]); }
        export async function previewRequest(url, init = {}) {
          if (init.method === 'POST') {
            window.__storeRequests = [...(window.__storeRequests || []), String(url)];
            return Response.json({store_id: 'new-store', api_token: 'test-token'});
          }
          return Response.json({connected: false});
        }
      ` }));
      await page.goto('/admin/integracje');
      await page.getByRole('button', { name: 'Dodaj integrację' }).click();
      await page.locator(`[data-integration-choice="${provider}"]`).click();
      const dialog = page.locator(provider === 'woocommerce' ? '#wordpress-setup' : '#prestashop-setup');
      await expect(dialog).toBeVisible();
      await expect(dialog.locator('[name="backend_url"]')).toHaveValue('http://localhost:4321');
      await dialog.locator('[name="name"]').fill('Mój sklep');
      await dialog.locator('[name="site_url"]').fill('https://example.invalid');
      if (provider === 'prestashop') await dialog.locator('[name="catalog_url"]').fill('https://example.invalid/module/allsellioconnector/api');
      await dialog.locator('[name="catalog_token"]').fill('test-catalog-token');
      await dialog.getByRole('button', { name: 'Utwórz połączenie' }).click();
      await expect(dialog.locator('.integration-feedback')).toContainText('Połączenie utworzone');
      expect(await page.evaluate(() => (window as any).__storeRequests)).toEqual([`http://localhost:4321/v1/admin/${provider === 'woocommerce' ? 'wordpress' : 'prestashop'}/stores`]);
      await expect(dialog.locator('[name="catalog_token"]')).toHaveValue('');
      await page.screenshot({ path: `test-results/integration-${provider}-${theme}.png` });
      await page.keyboard.press('Escape');
      await expect(dialog).not.toBeVisible();
      await page.getByRole('button', { name: 'Dodaj integrację' }).click();
      await page.locator(`[data-integration-choice="${provider}"]`).click();
      await expect(dialog.locator('[name="name"]')).toHaveValue('');
      await expect(dialog.getByRole('button', { name: 'Usuń połączenie' })).toBeHidden();
    });
  }
}
