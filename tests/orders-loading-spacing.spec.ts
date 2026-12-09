import { test, expect } from '@playwright/test';

test('orders loading label keeps its lower position on desktop and mobile', async ({ page }) => {
  // Hold initialization before local fixture loading completes; no live shop calls.
  await page.route('**/*local-preview*', () => {});
  await page.goto('/admin/zamowienia/lista/', { waitUntil: 'domcontentloaded' });
  const loader = page.locator('[data-orders-loading]');
  await expect(loader).toBeVisible();
  for (const width of [320,768,1024,1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const theme of ['light','dark']) {
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
      await page.locator('.page-shell').evaluate(async element => {
        await Promise.all(element.getAnimations().map(animation => animation.finished.catch(() => {})));
      });
      const positions = await loader.evaluate(element => {
        const title = element.querySelector('.orders-loading-title')!;
        const row = element.querySelector('.orders-loading-row')!;
        return {
          inset: title.getBoundingClientRect().top - element.getBoundingClientRect().top,
          rowGap: row.getBoundingClientRect().top - title.getBoundingClientRect().bottom,
          visibleLabels: [...document.querySelectorAll('.orders-loading-title')].filter(el => el.getBoundingClientRect().height > 0).length,
        };
      });
      expect(positions.inset).toBeCloseTo(64, 0);
      expect(positions.rowGap).toBeCloseTo(12, 0);
      expect(positions.visibleLabels).toBe(1);
      await expect(page.locator('.orders-commandbar')).toBeVisible();
    }
  }
  await page.screenshot({path:'test-results/orders-loading-spacing-dark.png'});
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
  await page.screenshot({path:'test-results/orders-loading-spacing-light.png'});
  await loader.evaluate(element => { element.setAttribute('hidden', ''); });
  await expect(loader).toBeHidden();
});
