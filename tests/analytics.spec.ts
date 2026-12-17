import { test, expect } from '@playwright/test';

test('analytics filters demo orders and exposes chart values accessibly', async ({ page }) => {
  await page.goto('/demo/analityka/');
  await expect(page.locator('[data-analytics]')).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('[data-analytics] svg[role="img"]')).toHaveCount(2);
  await page.locator('[data-analytics] .ant-select').first().click();
  await page.getByText('Ostatnie 7 dni', { exact: true }).click();
  await expect(page.locator('[data-analytics] .ant-statistic-content').nth(1)).toHaveText('7');
  await page.getByRole('button', { name: 'Pokaż tabelę danych' }).click();
  await expect(page.locator('#analytics-data .ant-table-row')).toHaveCount(7);
  for (const width of [1440, 768, 320]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  }
});
