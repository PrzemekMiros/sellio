import { test, expect } from '@playwright/test';

test('panel headings and navigation share typography in light and dark themes', async ({ page }) => {
  for (const route of ['/admin/produkty/kontrola-magazynu/', '/admin/zamowienia/zwroty/']) {
    await page.goto(route);
    await expect(page.locator('.page-heading h1')).toBeVisible();
    for (const width of [320, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const read = async (theme: string) => page.evaluate(theme => {
        document.documentElement.dataset.theme = theme;
        return [...document.querySelectorAll('.page-heading h1, .page-heading p, .nav-label, .nav-link')].map(node => {
          const css = getComputedStyle(node);
          return [css.fontSize, css.fontWeight, css.lineHeight, css.letterSpacing];
        });
      }, theme);
      expect(await read('dark')).toEqual(await read('light'));
    }
  }
});
