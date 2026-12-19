import { expect, test } from '@playwright/test';

for (const mode of ['light', 'dark']) {
  test(`shared controls retain their size and surface in ${mode} mode`, async ({ page }) => {
    await page.addInitScript(mode => localStorage.setItem('sellio-admin-theme', mode), mode);
    let referenceSurface = '';
    for (const [route, selector] of [
      ['/demo/produkty/lista', '[data-products-filters] .ant-input-affix-wrapper'],
      ['/demo/allegro/oferty', '.offers-ant-search-inline > .ant-input-affix-wrapper'],
      ['/demo/zamowienia/lista', '.orders-filters .ant-picker'],
    ]) {
      await page.goto(route);
      const field = page.locator(selector).first();
      await expect(field.locator('input').first()).toBeEnabled();
      await expect(field).toHaveCSS('height', '42px');
      await expect(field).toHaveCSS('border-radius', '7px');
      const surface = await field.evaluate(el => getComputedStyle(el).backgroundColor);
      if (referenceSurface) expect(surface).toBe(referenceSurface);
      referenceSurface = surface;
      for (const width of [1440, 768, 390]) {
        await page.setViewportSize({ width, height: 1000 });
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        const before = await field.boundingBox();
        await field.hover();
        await expect(field).toHaveCSS('height', '42px');
        await field.locator('input').first().focus();
        await expect(field).toHaveCSS('height', '42px');
        expect((await field.boundingBox())?.width).toBe(before?.width);
        await page.keyboard.press('Escape');
      }
    }
    // Filtering is still connected after replacing Form/Row/Col with a Tailwind grid.
    await page.getByRole('combobox', { name: 'Filtr kanału' }).click();
    await page.locator('.ant-select-item-option').filter({ hasText: /^WooCommerce$/ }).click();
    await expect(page.getByRole('button', { name: 'Wyczyść', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'Wyczyść', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Wyczyść', exact: true })).toBeDisabled();
  });
}
