import { test, expect } from '@playwright/test';

test('direct product list filters beyond page one and keeps the selected issue on reload', async ({ page }) => {
  await page.addInitScript(() => {
    const products = Array.from({ length: 60 }, (_, i) => ({
      id: 'item-' + i, name: 'Test ' + i, sku: i === 59 ? '' : 'SKU-' + i, status: 'publish',
    }));
    localStorage.setItem('sellio-local-preview-v2', JSON.stringify({
      store: { id: 'local-store', external_id: 'wp_local', name: 'Sklep', credentials: {} }, products,
    }));
  });
  await page.goto('/admin/produkty/lista');
  const rows = page.locator('[data-products-table] .ant-table-row:not([aria-hidden])');
  await expect(rows).toHaveCount(50);
  await expect(page.getByText('Test 59', { exact: true })).toHaveCount(0);
  await page.locator('[aria-controls="products-advanced-filters"]').click();
  await page.locator('#product-filter-issue').press('ArrowDown');
  await page.locator('.ant-select-item-option[title="Brak SKU"]').click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Test 59');
  await expect(page).toHaveURL(/issue=sku/);
  await page.reload();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Test 59');
  await page.locator('#products-advanced-filters .ant-tag-close-icon').click();
  await expect(page).not.toHaveURL(/issue=/);
  await expect(rows).toHaveCount(50);
});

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
    const counts = (await card.locator('a .ant-tag').allTextContents()).map(Number);
    expect(counts).toEqual([...counts].sort((a, b) => b - a));
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await card.getByRole('link', { name: /Brak SKU/ }).click();
    await expect(page).toHaveURL(/produkty\/lista\?issue=sku/);
    await expect(page.locator('#products-advanced-filters .ant-tag-red')).toHaveText('Brak SKU');
    await expect(page.getByText('Test 54', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Test 1', { exact: true })).toHaveCount(0);
    await expect(page.locator('[aria-controls="products-advanced-filters"]')).toHaveAttribute('aria-expanded', 'true');
    const panel = page.locator('#products-advanced-filters');
    await expect(panel.locator('#product-filter-issue')).toBeInViewport();
    await expect(panel.locator('#product-filter-stock_location')).toHaveCount(0);
    const issue = panel.locator('.ant-select').filter({ has: page.getByRole('combobox', { name: 'Braki i błędy' }) }).locator('.ant-select-selector');
    await expect(issue.getByTitle('Brak SKU', { exact: true })).toBeVisible();
    await issue.click();
    const options = page.locator('.ant-select-dropdown:visible .ant-select-item-option');
    await expect(options).toHaveCount(7);
    await options.filter({ hasText: 'Brak zdjęcia' }).click();
    await expect(page).toHaveURL(/issue=image/);
    await expect(page.getByText('Test 1', { exact: true }).first()).toBeVisible();
    await panel.getByRole('textbox', { name: 'SKU', exact: true }).fill('SKU-49');
    await expect(page.locator('.ant-table-tbody .ant-table-row')).toHaveCount(1);
    await expect(page.getByText('Test 49', { exact: true }).first()).toBeVisible();
    await panel.getByRole('button', { name: 'Wyczyść filtry zaawansowane' }).click();
    await expect(page).not.toHaveURL(/issue=/);
    await expect(page.locator('.ant-table-tbody .ant-table-row')).toHaveCount(50);
    await issue.click();
    await options.filter({ hasText: 'Brak SKU' }).click();
    await expect(page.getByText('Test 54', { exact: true }).first()).toBeVisible();
    await page.locator('.ant-tag').filter({ hasText: 'Brak SKU' }).locator('.ant-tag-close-icon').click();
    await expect(page.getByText('Test 1', { exact: true }).first()).toBeVisible();
  });
}

test('demo weight link opens and focuses the selected filter on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/demo');
  const issues = page.getByRole('list', { name: 'Problemy w produktach' });
  await expect(issues.getByRole('link')).toHaveCount(3);
  await expect(page.getByText('Bez braków', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: /Brak wagi/ }).click();
  await expect(page).toHaveURL(/demo\/produkty\/lista\?issue=weight/);
  const field = page.getByRole('combobox', { name: 'Braki i błędy' });
  await expect(field).toBeInViewport();
  await expect(field).toBeFocused();
  await expect(page.locator('#products-advanced-filters .ant-tag-red')).toHaveText('Brak wagi');
  await expect(page.locator('#products-advanced-filters .ant-select-selection-item[title="Brak wagi"]')).toBeVisible();
});
