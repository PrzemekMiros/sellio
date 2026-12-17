import { test, expect } from '@playwright/test';

for (const theme of ['light', 'dark']) {
  test(`shared field surface is distinct from panels (${theme})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.addInitScript(theme => localStorage.setItem('sellio-admin-theme', theme), theme);
    const verify = async () => {
      const fields = page.locator('.page-shell :is(.ant-input-outlined, .ant-input-number-outlined, .ant-select-outlined > .ant-select-selector, .ant-picker-outlined)');
      await expect.poll(() => fields.count()).toBeGreaterThan(0);
      const check = () => fields.evaluateAll(elements => {
        const probe = document.createElement('span');
        document.body.append(probe);
        probe.style.backgroundColor = 'var(--control-background)';
        const background = getComputedStyle(probe).backgroundColor;
        probe.style.backgroundColor = 'var(--surface)';
        const surface = getComputedStyle(probe).backgroundColor;
        probe.remove();
        const mismatches = elements.filter(el => el.checkVisibility() && !el.matches(':disabled') && !el.closest('.ant-select-disabled,.ant-input-number-disabled,.ant-picker-disabled,.ant-input-affix-wrapper-disabled'))
          .filter(el => getComputedStyle(el).backgroundColor !== background)
          .map(el => ({ class: el.className, background: getComputedStyle(el).backgroundColor }));
        return { distinct: background !== surface, mismatches };
      });
      await expect.poll(check).toEqual({ distinct: true, mismatches: [] });
    };
    await page.goto('/demo/produkty/lista');
    await expect(page.locator('[data-products-table]')).toHaveAttribute('aria-busy', 'false');
    await page.locator('[data-products-filters] button[aria-expanded]').click();
    await expect(page.locator('#products-advanced-filters')).toBeVisible();
    await verify();
    await page.locator('#product-filter-name').fill('test');
    await verify();
    await page.screenshot({ path: `${process.env.TEMP}/control-surfaces-${theme}.png`, fullPage: false });
    await page.evaluate(() => document.documentElement.dataset.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
    await verify();
    for (const path of ['/demo/zamowienia/lista', '/demo/allegro/oferty', '/demo/ustawienia/dane-konta']) {
      await page.goto(path);
      await expect(page.locator('astro-island[ssr]')).toHaveCount(0);
      await verify();
    }
  });
}
