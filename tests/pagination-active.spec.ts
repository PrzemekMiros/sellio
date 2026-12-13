import { test, expect } from '@playwright/test';

test('active pagination page stays highlighted after changing page and theme', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('sellio-local-preview-v1', JSON.stringify({
      store: { id: 'local-store', external_id: 'wp_local', name: 'Test', site_url: 'https://example.invalid', credentials: { backend_url: location.origin } },
      products: Array.from({ length: 120 }, (_, i) => ({ id: String(i), name: `Produkt ${i}`, sku: `SKU-${i}`, status: 'publish', price: '10', stock_quantity: 1, images: [], categories: [] })),
    }));
  });
  await page.goto('/admin/produkty/lista');
  const pagination = page.locator('.ant-pagination').first();
  await pagination.locator('.ant-pagination-item-2').click();
  await expect(pagination.locator('.ant-pagination-item-active')).toHaveAttribute('title', '2');
  for (const mode of ['dark', 'light']) {
    await page.evaluate(value => { document.documentElement.dataset.theme = value; }, mode);
    await expect.poll(() => pagination.evaluate(node => {
      const active = getComputedStyle(node.querySelector('.ant-pagination-item-active')!);
      const other = getComputedStyle(node.querySelector('.ant-pagination-item-1')!);
      return active.backgroundColor !== other.backgroundColor && active.borderColor !== other.borderColor;
    })).toBe(true);
    await expect.poll(() => pagination.evaluate(node => {
      const active = getComputedStyle(node.querySelector('.ant-pagination-item-active a')!);
      const other = getComputedStyle(node.querySelector('.ant-pagination-item-1 a')!);
      return active.color === other.color;
    })).toBe(true);
  }
});
