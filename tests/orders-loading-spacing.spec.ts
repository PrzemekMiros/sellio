import { test, expect } from '@playwright/test';

test('orders Ant Design skeleton keeps its layout and animation', async ({ page }) => {
  // Hold initialization before local fixture loading completes; no live shop calls.
  await page.route('**/*local-preview*', () => {});
  await page.goto('/admin/zamowienia/lista/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => (window as any).__ordersTableReady);
  const loader = page.locator('.orders-skeleton-table');
  await expect(loader).toBeVisible();
  for (const width of [320,768,1024,1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const theme of ['light','dark']) {
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
      await page.locator('.page-shell').evaluate(async element => {
        await Promise.all(element.getAnimations().map(animation => animation.finished.catch(() => {})));
      });
      const positions = await loader.evaluate(element => {
        const title = element.querySelector('.ant-table-thead')!;
        const row = element.querySelector('.ant-table-tbody > tr.ant-table-row')!;
        const animated = element.querySelector('.orders-skeleton-shimmer .ant-skeleton-input')!;
        return {
          inset: title.getBoundingClientRect().top - element.getBoundingClientRect().top,
          rowGap: row.getBoundingClientRect().top - title.getBoundingClientRect().bottom,
          visibleLabels: document.querySelectorAll('.orders-skeleton-table .ant-table-thead').length,
          animation: getComputedStyle(animated).animationName,
        };
      });
      expect(positions.inset).toBe(0);
      expect(positions.rowGap).toBe(0);
      expect(positions.visibleLabels).toBe(1);
      expect(positions.animation).toBe('orders-loading-shimmer');
      await expect(page.locator('.orders-commandbar')).toHaveCount(0);
      await expect(page.locator('.orders-filters')).toBeVisible();
    }
  }
  await page.screenshot({path:'test-results/orders-loading-spacing-dark.png'});
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
  await page.screenshot({path:'test-results/orders-loading-spacing-light.png'});
  await expect(loader).toBeVisible();
});
