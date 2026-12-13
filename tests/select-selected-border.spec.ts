import { test, expect } from '@playwright/test';

test('selected Ant filters keep a border after blur and restore neutral after clear', async ({ page }) => {
  await page.goto('/admin/produkty/lista');
  const status = page.locator('.ant-select[aria-label="Filtruj status"]');
  const stock = page.locator('.ant-select[aria-label="Filtruj dostępność"]');
  await expect(status).not.toHaveClass(/ant-select-disabled/);
  for (const mode of ['light', 'dark']) {
    await page.evaluate(value => { document.documentElement.dataset.theme = value; }, mode);
    const neutral = await stock.locator('.ant-select-selector').evaluate(el => getComputedStyle(el).borderTopColor);
    await status.click();
    await page.locator('.ant-select-item-option[title="Opublikowany"]').click();
    await page.keyboard.press('Tab');
    await page.mouse.move(0, 0);
    await expect.poll(() => status.locator('.ant-select-selector').evaluate(el => getComputedStyle(el).borderTopColor)).not.toBe(neutral);
    await status.hover();
    await status.locator('.ant-select-clear').click();
    await page.keyboard.press('Tab');
    await page.mouse.move(0, 0);
    await expect(status.locator('.ant-select-selection-placeholder')).toHaveText('Wszystkie statusy');
    await expect.poll(() => status.locator('.ant-select-selector').evaluate(el => getComputedStyle(el).borderTopColor)).toBe(neutral);
  }
});
