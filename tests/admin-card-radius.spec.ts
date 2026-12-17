import { test, expect } from '@playwright/test';

const pages = [
  ['/admin/', '[data-metric]'],
  ['/admin/produkty/lista/', '.wordpress-products'],
  ['/admin/allegro/wystawianie/', '.al-catalog-card'],
  ['/admin/allegro/oferty/', '.offers-ant-panel'],
] as const;

for (const theme of ['light', 'dark']) {
  test(`admin cards follow list-radius in ${theme} theme`, async ({ page }) => {
    await page.addInitScript(theme => {
      localStorage.setItem('sellio-admin-theme', theme);
      localStorage.setItem('sellio-local-preview-v1', JSON.stringify({ store: { external_id: 'wp_local' }, products: [] }));
    }, theme);
    for (const [url, selector] of pages) {
      await page.goto(url);
      const card = page.locator(selector).first();
      await expect(card).toBeVisible();
      await expect(card).toHaveCSS('border-radius', '10px');
      await page.evaluate(() => document.documentElement.style.setProperty('--list-radius', '17px'));
      await expect(card).toHaveCSS('border-radius', '17px');
    }
  });
}
