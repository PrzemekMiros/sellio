import { test, expect } from '@playwright/test';

test('dynamic order rows retain table layout and separate metadata', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewportSize({ width: 1588, height: 1000 });
  await page.goto('/admin/zamowienia/lista');
  const row = page.locator('[data-orders-body] tr').first();
  await expect(row).toBeVisible();
  await expect(row.locator('td')).toHaveCount(8);
  await expect(row.locator('.order-number-cell')).toHaveCSS('display', 'table-cell');
  await expect(row.locator('.order-items strong').first()).toHaveCSS('display', 'block');
  await expect(row.locator('.order-shipping')).toHaveCSS('display', 'block');
  await expect(row.locator('.order-dates small')).toHaveCSS('display', 'block');
  await expect(row.locator('.order-status-cell .order-save-button')).toBeVisible();
  for (const theme of ['light', 'dark']) {
    await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
    await page.locator('.wordpress-orders').screenshot({ path: `test-results/orders-${theme}.png` });
  }
  await row.locator('.product-name-button').click();
  await expect(page.locator('[data-order-dialog]')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.locator('.wordpress-orders .orders-table-wrap').evaluate(el => ({ local: el.scrollWidth > el.clientWidth, page: document.documentElement.scrollWidth > innerWidth }));
  expect(overflow).toEqual({ local: true, page: false });
  expect(errors).toEqual([]);
});
