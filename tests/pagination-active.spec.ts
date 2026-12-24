import { test, expect } from '@playwright/test';

for (const path of ['produkty/lista', 'allegro/wystawianie', 'allegro/oferty']) test('active pagination page stays highlighted on ' + path, async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('sellio-local-preview-v2', JSON.stringify({
      store: { id: 'local-store', external_id: 'wp_local', name: 'Test', site_url: 'https://example.invalid', credentials: { backend_url: location.origin } },
      managedAllegroOffers: Array.from({ length: 120 }, (_, i) => ({
        id: String(1000 + i), name: 'Oferta ' + i, publication: { status: 'ACTIVE' },
        stock: { available: 4 }, sellingMode: { price: { amount: '59', currency: 'PLN' } },
      })),
      products: Array.from({ length: 120 }, (_, i) => ({ id: String(i), name: `Produkt ${i}`, sku: `SKU-${i}`, status: 'publish', price: '10', stock_quantity: 1, images: [], categories: [] })),
    }));
  });
  await page.goto('/admin/' + path);
  const pagination = page.getByRole('navigation', { name: path === 'allegro/oferty' ? 'Strony ofert' : 'Strony produktów' });
  const current = pagination.locator('[aria-current="page"]');
  const prev = pagination.getByRole('button', { name: 'Poprzednia strona' });
  const next = pagination.getByRole('button', { name: 'Następna strona' });
  await expect(prev).toBeDisabled();
  await next.click();
  await expect(current).toHaveText('2');
  for (const mode of ['dark', 'light']) {
    await page.evaluate(value => { document.documentElement.dataset.theme = value; }, mode);
    await expect.poll(() => pagination.evaluate(node => {
      const active = getComputedStyle(node.querySelector('[aria-current="page"]')!);
      const other = getComputedStyle(node.querySelector('button')!);
      return active.backgroundColor !== other.backgroundColor && active.borderColor !== other.borderColor;
    })).toBe(true);
  }
  await next.click();
  await expect(current).toHaveText('3');
  await expect(next).toBeDisabled();
  await prev.click();
  await expect(current).toHaveText('2');
  const size = path === 'produkty/lista' ? '20' : '25';
  await pagination.getByRole('combobox').press('ArrowDown');
  await page.locator('.ant-select-item-option[title="' + size + '"]').click();
  await expect(current).toHaveText('1');
  await expect(pagination.locator('.ant-select-selection-item')).toHaveText(size);
  await expect(next).toBeEnabled();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(pagination).toBeInViewport();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
