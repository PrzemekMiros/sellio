import { test, expect } from '@playwright/test';

test('eBay demo saves edits across routes and simulates publication', async ({ page }) => {
  await page.goto('/demo/ebay/wystawianie');
  await expect(page.getByRole('button', { name: 'Formularz wystawiania' }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Formularz wystawiania' }).first().click();
  await page.getByRole('button', { name: 'Edytuj ofertę', exact: true }).click();
  await page.getByLabel('Tytuł oferty').fill('Oferta eBay test zapisu');
  await page.getByRole('region', { name: 'Formularz wystawiania eBay' }).getByRole('button', { name: 'Zapisz szkice', exact: true }).click();
  await page.goto('/demo/ebay/oferty');
  await page.getByRole('textbox', { name: 'Szukaj po nazwie lub SKU' }).fill('Oferta eBay test zapisu');
  await expect(page.locator('.ant-table-tbody')).toContainText('Oferta eBay test zapisu');
  await page.reload();
  await expect(page.locator('.ant-table-tbody')).toContainText('Oferta eBay test zapisu');
  const draft = page.locator('.ant-table-tbody tr').filter({ hasText: 'Szkic' }).first();
  await draft.getByRole('checkbox').check();
  await page.getByRole('button', { name: /Akcje/ }).click();
  await page.getByRole('menuitem', { name: 'Symuluj publikację' }).click();
  await expect(page.getByText('Zasymulowano publikację', { exact: false })).toBeVisible();
});

test('eBay views fit mobile and desktop with working filters', async ({ page }) => {
  for (const width of [1440, 375]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const route of ['wystawianie', 'oferty']) {
      await page.goto(`/demo/ebay/${route}`);

      await expect(page.getByRole('textbox', { name: 'Szukaj po nazwie lub SKU' })).toBeEnabled();
      await page.getByRole('textbox', { name: 'Szukaj po nazwie lub SKU' }).fill('nieistniejacy-produkt');
      await expect(page.getByText(route === 'wystawianie' ? 'Brak produktów spełniających filtry.' : 'Brak ofert spełniających filtry.')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    }
  }
});
