import { test, expect } from '@playwright/test';

test('table selections persist across routes and selected borders survive loading', async ({ page }) => {
  await page.goto('/admin/produkty/lista');
  const status = page.locator('.ant-select[aria-label="Filtruj status"]');
  await expect(status).not.toHaveClass(/ant-select-disabled/);
  await status.click();
  await page.locator('.ant-select-item-option[title="Opublikowany"]').click();
  await expect(status).not.toHaveClass(/ant-select-disabled/);
  await page.mouse.move(0, 0);
  await page.keyboard.press('Tab');
  const border = await status.locator('.ant-select-selector').evaluate(el => getComputedStyle(el).borderTopColor);
  await page.evaluate(async () => {
    const path = performance.getEntriesByType('resource').map(entry => entry.name).filter(name => name.includes('/src/lib/products-table-store.ts')).at(-1)!;
    (await import(path)).productTable.update({ busy: true });
  });
  await expect(status).toHaveClass(/ant-select-disabled/);
  await expect(status.locator('.ant-select-selector')).toHaveCSS('border-top-color', border);
  await page.evaluate(async () => {
    const path = performance.getEntriesByType('resource').map(entry => entry.name).filter(name => name.includes('/src/lib/products-table-store.ts')).at(-1)!;
    (await import(path)).productTable.update({ busy: false });
  });
  await page.goto('/admin/historia-i-logi');
  await expect(page.locator('astro-island[component-url*="ActivityHistory"]')).not.toHaveAttribute('ssr', '');
  const type = page.locator('.ant-select[aria-label="Filtruj typ zdarzenia"]');
  await type.click();
  await page.locator('.ant-select-item-option[title="Błąd"]').click();
  await page.goto('/admin/produkty/lista');
  await expect(status.locator('.ant-select-selection-item')).toHaveText('Opublikowany');
  await page.goto('/admin/historia-i-logi');
  await expect(page.locator('astro-island[component-url*="ActivityHistory"]')).not.toHaveAttribute('ssr', '');
  await expect(page.locator('.ant-select-selection-item')).toHaveText('Błąd');
});
