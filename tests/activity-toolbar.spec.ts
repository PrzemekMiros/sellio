import { test, expect } from '@playwright/test';

test('history controls use consistent 40px sizing and fit mobile screens', async ({ page }) => {
  await page.goto('/admin/historia-i-logi');
  const toolbar = page.locator('.activity-history-ant-toolbar');
  await expect(toolbar).toHaveCount(1);
  for (const width of [1440, 768, 320]) {
    await page.setViewportSize({ width, height: 900 });
    for (const mode of ['light', 'dark']) {
      await page.evaluate(value => { document.documentElement.dataset.theme = value; }, mode);
      for (const control of await toolbar.locator('.ant-input-affix-wrapper, .ant-select-selector, .ant-btn').all()) {
        await expect(control).toHaveCSS('height', '40px');
      }
      expect(await toolbar.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      const input = toolbar.getByRole('searchbox', { name: 'Szukaj w historii' });
      await input.focus();
      await expect(input).toHaveCSS('border-top-width', '0px');
      await expect(input).toHaveCSS('outline-style', 'none');
      await expect(input).toHaveCSS('box-shadow', 'none');
      await expect(toolbar.locator('.ant-input-affix-wrapper')).toHaveCSS('border-top-width', '1px');
    }
  }
});
