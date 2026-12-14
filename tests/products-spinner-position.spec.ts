import { test, expect } from '@playwright/test';

test('busy spinner follows the visible table while scrolling and resizing', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => localStorage.setItem('sellio-local-preview-v1', JSON.stringify({
    store: { id: 'local-store', external_id: 'wp_local', name: 'Test', site_url: 'https://example.invalid', credentials: { backend_url: location.origin } },
    products: Array.from({ length: 60 }, (_, i) => ({ id: String(i), name: `Produkt ${i}`, sku: `SKU-${i}`, status: 'publish', price: '10', stock_quantity: 1, images: [], categories: [] })),
  })));
  await page.goto('/admin/produkty/lista');
  await expect(page.getByRole('button', { name: 'Produkt 0', exact: true })).toBeVisible();
  await page.evaluate(async () => {
    const path = '/src/lib/products-table-store.ts';
    const { productTable } = await import(/* @vite-ignore */ path);
    productTable.update({ busy: true });
  });
  const spinner = page.locator('.products-catalog-table .ant-spin-dot').first();
  await expect(spinner).toBeVisible();
  for (const y of [0, 700, 1600, 300]) {
    await page.evaluate(value => window.scrollTo(0, value), y);
    await expect.poll(() => spinner.evaluate(el => {
      const box = el.getBoundingClientRect();
      const table = el.closest('.ant-spin-nested-loading')!.getBoundingClientRect();
      const center = (Math.max(0, table.top) + Math.min(innerHeight, table.bottom)) / 2;
      return Math.abs(box.top + box.height / 2 - center);
    })).toBeLessThan(3);
  }
  await page.setViewportSize({ width: 768, height: 650 });
  await expect.poll(() => spinner.evaluate(el => {
    const box = el.getBoundingClientRect();
    const table = el.closest('.ant-spin-nested-loading')!.getBoundingClientRect();
    return Math.abs(box.top + box.height / 2 - (Math.max(0, table.top) + Math.min(innerHeight, table.bottom)) / 2);
  })).toBeLessThan(3);
});
