import { test, expect } from '@playwright/test';

for (const width of [1440, 390]) {
  test('dashboard product issues filter the entire catalog at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.addInitScript(() => {
      sessionStorage.setItem('sellnexo:table:/admin/produkty/lista:status', JSON.stringify('draft'));
      const products = Array.from({ length: 55 }, (_, i) => ({
        id: 'check-' + i, name: 'Test ' + i, sku: i === 54 ? ' ' : 'SKU-' + i,
        price: 10, weight: '1,5', dimensions: { width: 3, length: 4, height: 5 },
        description: 'Opis', images: [], status: 'publish',
      }));
      localStorage.setItem('sellio-local-preview-v2', JSON.stringify({
        store: { id: 'local-store', external_id: 'wp_local', name: 'Sklep', credentials: {} }, products,
      }));
    });
    await page.goto('/admin');
    const card = page.locator('.ant-card').filter({ hasText: 'Braki i błędy' }).last();
    await expect(card.getByRole('link', { name: /Brak zdjęcia/ })).toContainText('55');
    await expect(card.getByRole('link', { name: /Brak SKU/ })).toContainText('1');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await card.getByRole('link', { name: /Brak SKU/ }).click();
    await expect(page).toHaveURL(/produkty\/lista\?issue=sku/);
    await expect(page.locator('.ant-tag').filter({ hasText: 'Brak SKU' })).toBeVisible();
    await expect(page.getByText('Test 54', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Test 1', { exact: true })).toHaveCount(0);
    await page.locator('.ant-tag').filter({ hasText: 'Brak SKU' }).locator('.ant-tag-close-icon').click();
    await expect(page.getByText('Test 1', { exact: true }).first()).toBeVisible();
  });
}
