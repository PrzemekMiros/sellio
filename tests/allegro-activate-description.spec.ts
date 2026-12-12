import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const key = 'sellio-local-preview-v1';
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, JSON.stringify({
      store: { id: 'local-store', external_id: 'wp_local', name: 'Test', site_url: 'https://example.invalid' },
      products: [
        { id: 'product', name: 'Produkt testowy', sku: 'TEST', status: 'publish', description: '<p>Gwarancja: 24 miesiące</p>', images: [] },
        { id: 'empty', name: 'Pusty opis', description: '' },
      ],
      managedAllegroOffers: ['missing', 'empty', 'product'].map((sourceProductId, index) => ({
        id: String(100 + index), name: `Szkic ${index}`, sourceProductId,
        publication: { status: 'INACTIVE' }, stock: { available: 4 },
        sellingMode: { price: { amount: '59', currency: 'PLN' } }, version: '1',
        images: ['https://example.com/original.jpg'],
        description: { sections: [{ items: [{ type: 'TEXT', content: '<p>Gwarancja: 24 miesiące</p>' }] }] },
      })),
    }));
  });
});

test('save product then publish draft uses latest description without separate update', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/admin/produkty/lista/');
  await page.getByRole('button', { name: 'Produkt testowy', exact: true }).click();
  await page.getByRole('tab', { name: 'Informacje', exact: true }).click();
  await page.locator('[data-rich-editor="description"] [data-editor-visual]').fill('Nowy opis bez poprzednich warunków.');
  await page.getByRole('button', { name: 'Zapisz', exact: true }).click();
  await expect(page.locator('[data-product-editor]')).not.toBeVisible();
  await page.goto('/admin/allegro/oferty/');
  await page.getByRole('checkbox', { name: 'Zaznacz ofertę Szkic 2', exact: true }).check();
  await page.getByRole('button', { name: 'Akcje', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Wystaw szkice', exact: true }).click();
  await expect(page.locator('[data-list-message]')).toHaveText('Wysłano do publikacji: 1. Błędy: 0');
  const offer = await page.evaluate(() => JSON.parse(localStorage.getItem('sellio-local-preview-v1')!).managedAllegroOffers[2]);
  expect(offer.publication.status).toBe('ACTIVE');
  expect(offer.description.sections[0].items[0].content).toBe('<p>Nowy opis bez poprzednich warunków.</p>');
  expect(offer.images).toEqual(['https://example.com/original.jpg']);
  expect(offer.sellingMode.price.amount).toBe('59');
  expect(offer.stock.available).toBe(4);
  expect(errors).toEqual([]);
});

test('batch does not publish missing or invalid sources and continues with next draft', async ({ page }) => {
  await page.goto('/admin/allegro/oferty/');
  await page.getByLabel('Zaznacz wszystko', { exact: true }).check();
  await page.getByRole('button', { name: 'Akcje', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Wystaw szkice', exact: true }).click();
  await expect(page.locator('[data-list-message]')).toContainText('Wysłano do publikacji: 1. Błędy: 2');
  await expect(page.locator('[data-list-message]')).toContainText('Brak jednoznacznego powiązania');
  await expect(page.locator('[data-list-message]')).toContainText('Popraw opis produktu');
  const offers = await page.evaluate(() => JSON.parse(localStorage.getItem('sellio-local-preview-v1')!).managedAllegroOffers);
  expect(offers.map((offer: any) => offer.publication.status)).toEqual(['INACTIVE', 'INACTIVE', 'ACTIVE']);
});
