import { test, expect } from '@playwright/test';

for (const theme of ['light', 'dark']) {
  for (const width of [320, 768, 1024, 1440]) {
    test(`WooCommerce scroll ${theme} ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 600 });
      await page.addInitScript(value => localStorage.setItem('sellio-admin-theme', value), theme);
      await page.goto('/admin/integracje');
      await page.getByRole('button', { name: 'Dodaj integrację' }).click();
      await page.locator('[data-integration-choice="woocommerce"]').click();
      const dialog = page.locator('#wordpress-setup');
      // Reproduce the long post-connection view without using real credentials.
      await dialog.evaluate(element => {
        (element.querySelector('[data-credentials]') as HTMLElement).hidden = false;
        (element.querySelector('[data-delete-connection]') as HTMLElement).hidden = false;
        element.querySelector('[data-api-token]')!.textContent = 'test-token-not-a-secret';
      });
      const before = await dialog.boundingBox();
      const pageY = await page.evaluate(() => scrollY);
      expect(await dialog.evaluate(el => getComputedStyle(el, '::backdrop').backdropFilter)).toBe('none');
      await dialog.hover();
      await page.mouse.wheel(0, 1500);
      await expect.poll(() => dialog.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
      const after = await dialog.boundingBox();
      expect(after).toEqual(before);
      expect(await page.evaluate(() => scrollY)).toBe(pageY);
      expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      await expect(dialog.getByRole('button', { name: 'Zamknij konfigurację' })).toBeInViewport();
      await page.screenshot({ path: `test-results/shop-scroll-${theme}-${width}.png` });
      await page.keyboard.press('Escape');
      await expect(dialog).not.toBeVisible();
    });
  }
}
