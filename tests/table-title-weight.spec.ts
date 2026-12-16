import { expect, test } from '@playwright/test';

const tables = [
  { route: '/demo/produkty/lista/', title: '.products-title-cell .ant-btn-link' },
  { route: '/demo/allegro/wystawianie/', title: '.al-catalog-product .al-product-title' },
  { route: '/demo/allegro/oferty/', title: '.offers-ant-panel .offer-title' },
  { route: '/demo/zamowienia/lista/', title: '.orders-product-title' },
];

for (const { route, title } of tables) {
  test(`table titles use medium weight: ${route}`, async ({ page }) => {
    await page.goto(route);
    const titles = page.locator(title);
    await expect(titles.first()).toBeVisible();
    for (const theme of ['light', 'dark']) {
      await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
      await expect.poll(() => titles.evaluateAll(elements => [...new Set(elements.map(element => getComputedStyle(element).fontWeight))])).toEqual(['500']);
      if (!route.includes('/zamowienia/')) {
        await expect(titles.first()).toHaveCSS('font-size', '14px');
        await expect(titles.first()).toHaveCSS('line-height', '19.6px');
        await expect(titles.first()).toHaveCSS('font-family', 'Arial, "Segoe UI", sans-serif');
        await expect(titles.first()).toHaveCSS('letter-spacing', 'normal');
      }
      await titles.first().hover();
      await expect(titles.first()).toHaveCSS('font-weight', '500');
    }
    if (route.includes('/wystawianie/')) {
      await expect(page.locator('.al-catalog-product strong')).toHaveCount(0);
      await expect(titles.first()).toHaveJSProperty('tagName', 'SPAN');
    }
  });
}
