import { test, expect } from '@playwright/test';
test('manage offer content, preview and save without changing other data', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('sellio-local-preview-v1', JSON.stringify({ store: { external_id: 'wp_local' }, products: [], managedAllegroOffers: [{ id: '123', name: 'Krzesło ogrodowe', publication: { status: 'ACTIVE' }, sellingMode: { price: { amount: '59', currency: 'PLN' } }, version: '1', images: ['https://example.com/chair.jpg'], description: { sections: [{ items: [{ type: 'TEXT', content: '<h2>Krzesło</h2><p>Opis produktu</p>' }] }] } }] })));
  await page.goto('/admin/allegro/oferty/');
  await page.getByRole('button', { name: 'Edytuj opis i zdjęcia' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByLabel('Treść opisu (tekst lub HTML)').fill('<h2>Nowy opis</h2><p>Wygodne krzesło</p>');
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
test('table filters, counts, selection, pagination and plain-text save match preview', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('sellio-local-preview-v1', JSON.stringify({ store: { external_id: 'wp_local' }, products: [], managedAllegroOffers: Array.from({ length: 53 }, (_, i) => ({ id: String(1000 + i), name: ['Krzesło ogrodowe balkonowe na balkon i taras', 'Lampa robocza LED 12V', 'Zestaw narzędzi warsztatowych'][i % 3], external: { id: `SKU-${i + 1}` }, stock: { available: 4 + i, sold: 0 }, publication: { status: i < 51 ? 'ACTIVE' : 'ENDED', startedAt: '2026-12-08T10:28:00Z' }, sellingMode: { price: { amount: String(59 + i), currency: 'PLN' } }, version: '1', images: ['https://example.com/chair.jpg'], description: { sections: [{ items: [{ type: 'TEXT', content: '<p>Opis produktu</p>' }] }] } })) }));
  });
  await page.goto('/admin/allegro/oferty/');
  await expect(page.locator('[data-offers] tr')).toHaveCount(50);
  await expect(page.locator('[data-count=ACTIVE]')).toHaveText('51');
  await page.getByRole('button', { name: 'Następna strona' }).click();
  await expect(page.locator('[data-offers] tr')).toHaveCount(3);
  await page.getByRole('button', { name: 'Zakończone' }).click();
  await expect(page.locator('[data-offers] tr')).toHaveCount(2);
  await page.getByRole('button', { name: 'Trwające' }).click();
  await page.locator('[data-select-offer]').first().check();
  await expect(page.getByRole('button', { name: 'Edytuj zaznaczoną' })).toBeEnabled();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Eksportuj CSV' }).click();
  expect((await download).suggestedFilename()).toBe('oferty-allegro.csv');
  await page.getByRole('button', { name: 'Edytuj zaznaczoną' }).click();
  await page.getByLabel('Treść opisu (tekst lub HTML)').fill('✅Specyfikacja:\n```\nMateriał: metal, technorattan\nMaksymalne obciążenie: 120 kg\n```\n✅Wymiary:\n```less\nWysokość krzesła: 72 cm\nSzerokość krzesła: 52 cm\nGłębokość krzesła: 61 cm\n\nWysokość siedziska: 43 cm\nSzerokość siedziska: 40 cm\nGłębokość siedziska: 40 cm\n```');
  await page.getByText('Podgląd przed zapisem', { exact: true }).click();
  await expect(page.locator('[data-preview] h2')).toHaveCount(2);
  await expect(page.locator('[data-preview]')).toContainText('Głębokość siedziska: 40 cm');
  page.on('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Zapisz zmiany na Allegro' }).click();
  await expect(page.locator('[data-editor-message]')).toContainText('Zapisano na Allegro');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('sellio-local-preview-v1')!).managedAllegroOffers[0].description.sections[0].items[0].content);
  expect(saved).toContain('<h2>✅Specyfikacja:</h2>'); expect(saved).not.toContain('```');
  await page.getByRole('button', { name: 'Zamknij', exact: true }).click();
  await page.getByLabel('Nazwa lub numer oferty').fill('1000');
  await page.getByRole('button', { name: 'Szukaj / odśwież' }).click();
  await expect(page.locator('[data-offers] tr')).toHaveCount(1);
  await page.getByLabel('Nazwa lub numer oferty').fill('');
  await page.getByRole('button', { name: 'Szukaj / odśwież' }).click();
  await expect(page.locator('[data-offers] tr')).toHaveCount(50);
  for (const width of [320, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.locator('[data-offer-manager]').evaluate(node => node.scrollWidth <= node.clientWidth)).toBeTruthy();
  }
  await page.evaluate(() => document.documentElement.dataset.theme = 'dark');
  await page.screenshot({ path: 'test-results/allegro-table-dark.png' });
  await page.evaluate(() => document.documentElement.dataset.theme = 'light');
  await page.screenshot({ path: 'test-results/allegro-table-light.png' });
});
