import { test, expect } from '@playwright/test';

test('creates, previews and persists an Allegro offer template', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/admin/allegro/szablony-ofert');
  await page.getByRole('button', { name: 'Nowy szablon' }).click();
  await page.getByLabel('Nazwa szablonu').fill('Akcesoria off-road');
  await page.getByLabel('Kategoria lub zastosowanie').fill('Motoryzacja / Off-road');
  await page.getByLabel('Status').selectOption('active');
  await page.locator('.at-section-card').first().getByLabel('Nagłówek sekcji').fill('Charakterystyka produktu');
  await page.locator('.at-section-card').first().getByLabel('Treść').fill('Opis dopasowany do konkretnego produktu i jego parametrów.');
  await page.getByRole('button', { name: '+ Tekst' }).click();
  await expect(page.locator('.at-section-card')).toHaveCount(4);
  await expect(page.locator('[data-template-preview]')).toContainText('Charakterystyka produktu');
  await page.getByRole('button', { name: 'Zapisz szablon' }).click();
  await expect(page.locator('[data-template-feedback]')).toContainText('został zapisany');
  await page.reload();
  await expect(page.getByRole('button', { name: /Akcesoria off-road/ })).toBeVisible();
  await page.getByRole('button', { name: /Akcesoria off-road/ }).click();
  await expect(page.getByLabel('Kategoria lub zastosowanie')).toHaveValue('Motoryzacja / Off-road');
  expect(errors).toEqual([]);
});

test('template creator has no horizontal overflow on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin/allegro/szablony-ofert');
  await page.getByRole('button', { name: 'Nowy szablon' }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
