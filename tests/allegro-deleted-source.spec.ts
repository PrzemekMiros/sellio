import { test, expect } from '@playwright/test';

test('deleted source offers expose manual relinking by SKU', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('allegro-content-updates-v1', JSON.stringify([
    { id: '9001', state: 'error', message: 'Powiązany produkt został usunięty z Sellnexo.' },
    { id: '9002', state: 'error', message: 'Inny błąd aktualizacji.' },
  ])));
  await page.goto('/demo/allegro/oferty/');
  const results = page.locator('[data-update-results]');
  await expect(results).toContainText('Powiązany produkt został usunięty');
  const relink = results.getByRole('button', { name: 'Powiąż z produktem Sellnexo' });
  await expect(relink).toHaveCount(1);
  const prompt = page.waitForEvent('dialog');
  await relink.click();
  const dialog = await prompt;
  expect(dialog.type()).toBe('prompt');
  expect(dialog.message()).toContain('Wpisz dokładne SKU produktu Sellnexo');
  await dialog.dismiss();
});
