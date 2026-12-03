import { test, expect } from '@playwright/test';

for (const theme of ['light', 'dark']) {
  for (const width of [320, 768, 1024, 1440]) {
    test(`admin CSS: ${theme}, ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(value => localStorage.setItem('sellio-admin-theme', value), theme);
      await page.goto('/admin/integracje');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.locator('body')).not.toHaveClass(/auth-pending/);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const dialog = page.locator('dialog.allegro-connection');
      await dialog.evaluate((element: HTMLDialogElement) => element.showModal());
      await expect(dialog).toBeVisible();
      await expect(dialog).toHaveCSS('background-color', theme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(32, 35, 51)');
      const button = dialog.locator('.button').first();
      await expect(button).toHaveCSS('border-radius', '6px');
      await expect(button).toHaveCSS('padding-top', '10px');
      const box = await dialog.boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      await page.screenshot({ path: `test-results/css-${theme}-${width}.png` });
      await page.keyboard.press('Escape');
      await expect(dialog).not.toBeVisible();
      await page.goto('/admin/produkty/lista');
      await expect(page.locator('.products-store-picker select')).toHaveCSS('min-height', '42px');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
  }
}
