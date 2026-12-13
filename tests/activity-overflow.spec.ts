import { test, expect } from '@playwright/test';

test('history page stays within the viewport while the table can scroll', async ({ page }) => {
  await page.goto('/admin/historia-i-logi');

  for (const width of [1440, 1024, 768, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.locator('.activity-history-ant')).toHaveCount(1);

    const overflow = await page.evaluate(() => ({
      document: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      activity: (() => {
        const element = document.querySelector<HTMLElement>('.activity-history-ant');
        return element ? element.scrollWidth - element.clientWidth : 0;
      })(),
    }));
    expect(overflow.document).toBeLessThanOrEqual(1);
    expect(overflow.activity).toBeLessThanOrEqual(1);
  }
});
