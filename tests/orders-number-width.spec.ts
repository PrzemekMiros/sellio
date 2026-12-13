import { test, expect } from '@playwright/test';

test('order number remains 130px in skeleton, populated and empty tables', async ({ page }) => {
  await page.route('**/*local-preview*', () => {});
  await page.goto('/admin/zamowienia/lista/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => (window as any).__ordersTableReady);
  const header = page.locator('.orders-ant-table thead th').filter({ hasText: /^Numer$/ });
  for (const width of [768, 1440, 1920]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('orders:table-loading', { detail: true })));
    await expect(page.locator('.orders-skeleton-table')).toBeVisible();
    await expect(header).toHaveCSS('width', '130px');
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('orders:table-update', { detail: [{
      order: { id: '1', number: 'BARDZO-DLUGI-NUMER-ZAMOWIENIA-2026-123456789', total: 100, currency: 'PLN', items: [{ name: 'Produkt', quantity: 1 }] },
      config: { storeId: 'test', provider: 'woocommerce', name: 'Test' }, statuses: [],
    }] })));
    await expect(page.locator('.orders-skeleton-table')).toHaveCount(0);
    await expect(header).toHaveCSS('width', '130px');
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('orders:table-update', { detail: [] })));
    await expect(page.getByText('Brak zamówień.', { exact: true })).toBeVisible();
    await expect(header).toHaveCSS('width', '130px');
  }
});
