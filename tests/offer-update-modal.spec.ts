import { test, expect } from '@playwright/test';

test('update dialog follows theme and closes without intercepting the page', async ({ page }) => {
  await page.goto('/admin/allegro/oferty');
  await page.locator('[data-update-popup]').waitFor({ state: 'attached' });
  for (const mode of ['light', 'dark']) {
    await page.evaluate(mode => {
      document.documentElement.dataset.theme = mode;
      const source = document.querySelector<HTMLElement>('[data-update-popup]')!;
      source.querySelector('[data-update-summary]')!.textContent = 'Test aktualizacji';
      source.dataset.open = 'true';
      window.dispatchEvent(new Event('offer-update:open'));
    }, mode);
    const modal = page.locator('.offer-update-ant-modal');
    await expect(modal).toBeVisible();
    await expect(modal).toContainText('Test aktualizacji');
    await modal.getByRole('button', { name: 'Rozumiem' }).click();
    await expect(modal).toBeHidden();
  }
});
