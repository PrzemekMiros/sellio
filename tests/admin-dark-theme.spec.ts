import { test, expect } from '@playwright/test';

test('dark brand skin remains responsive and switches back to light', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('sellio-admin-theme', 'dark'));
  for (const route of ['/admin/', '/admin/allegro/oferty/', '/admin/model-opisow-ai/']) {
    await page.goto(route);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('.sidebar')).toHaveCSS('background-color', 'rgb(11, 14, 20)');
    for (const width of [320, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), { message: `${route} at ${width}px` }).toBeTruthy();
    }
    await page.locator('.page-shell').evaluate(async node => { await Promise.all(node.getAnimations().map(animation => animation.finished)); });
    await page.screenshot({ path: `test-results/dark-brand-${route.split('/').filter(Boolean).pop()}.png` });
  }
  await page.goto('/admin/');
  await page.evaluate(() => document.documentElement.dataset.theme = 'light');
  await expect(page.locator('.sidebar')).not.toHaveCSS('background-color', 'rgb(11, 14, 20)');
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim())).toBe('#ff681f');
  await page.screenshot({ path: 'test-results/brand-light-unchanged.png' });
});
