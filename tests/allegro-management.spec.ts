import { test, expect } from '@playwright/test';
test('manage offer content, preview and save without changing other data', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('sellio-local-preview-v1', JSON.stringify({ store: { external_id: 'wp_local' }, products: [], managedAllegroOffers: [{ id: '123', name: 'Krzesło ogrodowe', publication: { status: 'ACTIVE' }, sellingMode: { price: { amount: '59', currency: 'PLN' } }, version: '1', images: ['https://example.com/chair.jpg'], description: { sections: [{ items: [{ type: 'TEXT', content: '<h2>Krzesło</h2><p>Opis produktu</p>' }] }] } }] })));
  await page.goto('/admin/allegro/oferty/');
  await page.getByRole('button', { name: 'Edytuj opis i zdjęcia' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByLabel('Tekst HTML').fill('<h2>Nowy opis</h2><p>Wygodne krzesło</p>');
  await page.getByLabel('Adres nowego zdjęcia').fill('https://example.com/new.jpg');
  await page.getByRole('button', { name: 'Dodaj zdjęcie', exact: true }).click();
  await page.getByText('Podgląd przed zapisem', { exact: true }).click();
  await expect(page.locator('[data-preview]')).toContainText('Wygodne krzesło');
  page.on('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Zapisz zmiany na Allegro' }).click();
  await expect(page.locator('[data-editor-message]')).toContainText('Zapisano na Allegro');
  for (const width of [320, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.locator('dialog').evaluate(node => node.scrollWidth <= node.clientWidth)).toBeTruthy();
    expect(await page.locator('dialog').evaluate(node => node.getBoundingClientRect().left >= 0)).toBeTruthy();
  }
  await page.locator('dialog').evaluate(node => node.scrollTop = 0);
  await page.screenshot({ path: 'artifacts/allegro-management-desktop.png' });
  await page.getByRole('button', { name: 'Zamknij', exact: true }).click();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('sellio-local-preview-v1')!).managedAllegroOffers[0]);
  expect(saved.images).toHaveLength(2); expect(saved.sellingMode.price.amount).toBe('59');
});
