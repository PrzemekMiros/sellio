import { test, expect } from '@playwright/test';

test('dynamic order rows use Ant Design table and retain order actions', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewportSize({ width: 1588, height: 1000 });
  await page.goto('/admin/zamowienia/lista');
  await expect(page.locator('.orders-skeleton-table')).toBeVisible();
  await expect.poll(() => page.evaluate(() => Boolean((window as Window & { __ordersTableReady?: boolean }).__ordersTableReady))).toBe(true);
  await page.evaluate(() => { const rows = [{
    order: { id: 'test-order', number: 'TEST-1', status: 'processing', total: '264.00', currency: 'PLN', created_at: '2026-11-26T10:00:00Z', modified_at: '2026-11-26T10:00:00Z', shipping_method: 'Kurier', billing: { first_name: 'Klient', last_name: 'Testowy' }, items: [{ name: 'Produkt testowy', quantity: 1 }] },
    config: { backendUrl: location.origin, storeId: 'wp_local', provider: 'woocommerce', name: 'Sklep testowy' },
    statuses: [['processing', 'W realizacji']],
  }]; (window as any).__ordersTableRows = rows; window.dispatchEvent(new CustomEvent('orders:table-update', { detail: rows })); });
  const row = page.locator('.orders-ant-table .ant-table-tbody tr.ant-table-row').first();
  await expect(row).toBeVisible();
  await expect(row.locator('td')).toHaveCount(8);
  await expect(row.locator('.orders-items-cell strong').first()).toBeVisible();
  await expect(row.locator('.orders-status-cell .ant-select')).toBeVisible();
  await expect(row.locator('.orders-date-cell small')).toBeVisible();
  await expect(row.getByRole('button', { name: 'Zapisz' })).toBeVisible();
  for (const theme of ['light', 'dark']) {
    await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
    await page.locator('.wordpress-orders').screenshot({ path: `test-results/orders-${theme}.png` });
  }
  await row.getByRole('button', { name: /Otwórz zamówienie/ }).click();
  await expect(page.locator('[data-order-dialog]')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.locator('.wordpress-orders .ant-table-content').evaluate(el => ({ local: el.scrollWidth > el.clientWidth, page: document.documentElement.scrollWidth > innerWidth }));
  expect(overflow.page).toBe(false);
  expect(errors).toEqual([]);
});
