import { test, expect } from '@playwright/test';

test('editor tabs match the surface and fields remain distinct in both themes', async ({ page }) => {
  await page.goto('/admin/produkty/lista');
  await page.getByRole('button', { name: 'Produkt testowy - lampa LED', exact: true }).click();
  const modal = page.locator('.product-editor-ant-modal');
  for (const mode of ['light', 'dark']) {
    await page.evaluate(mode => { document.documentElement.dataset.theme = mode; }, mode);
    await modal.getByRole('tab', { name: 'Produkt', exact: true }).click();
    await expect.poll(() => modal.evaluate(el => {
      const bg = (selector: string) => getComputedStyle(el.querySelector(selector)!).backgroundColor;
      return bg('.ant-tabs') === bg('.ant-modal-content');
    })).toBe(true);
    await expect.poll(() => modal.evaluate(el => {
      const bg = (selector: string) => getComputedStyle(el.querySelector(selector)!).backgroundColor;
      return bg('input[name="sku"]') !== bg('.product-editor-content') && bg('input[name="sku"]') !== 'rgba(0, 0, 0, 0)';
    })).toBe(true);
    await page.screenshot({ path: test.info().outputPath(`editor-${mode}.png`) });
  }
});
