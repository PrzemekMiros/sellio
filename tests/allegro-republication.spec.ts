import { test, expect } from '@playwright/test';
test('missing previous offer requires a separate confirmation and reports the new ID', async ({ page }) => {
  await page.addInitScript(() => {
    const product = { id: 'chair', name: 'Krzesło ogrodowe balkonowe', price: '59', stock_quantity: 4, images: [], categories: [] };
    const draft = { productId: 'chair', title: product.name, price: '59', quantity: 4, categoryId: '123', ean: '5901234567890', description: 'Opis krzesła', images: ['https://example.com/image.jpg'], condition: 'new', shippingRatesId: 'ship', returnPolicyId: 'return', warrantyId: 'warranty', handlingTime: 'PT24H', responsibleProducerName: 'ACME' };
    localStorage.setItem('sellio-local-preview-v1', JSON.stringify({ store: { external_id: 'wp_local', name: 'Sklep', credentials: { backend_url: location.origin } }, products: [product], allegroDrafts: [draft], allegroPublicationPreview: { offerId: '19203702604', status: 'UNAVAILABLE' } }));
  });
  await page.goto('/admin/allegro/wystawianie');
  await page.getByRole('button', { name: 'Formularz wystawiania', exact: true }).click();
  page.on('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Wystaw oferty', exact: true }).click();
  await expect(page.locator('[data-offer-feedback]')).toContainText('19203702604');
  await expect(page.locator('[data-save-state]')).toContainText('Nowe publikacje: 0');
  await expect(page.getByRole('button', { name: 'Utwórz nową ofertę', exact: true })).toBeVisible();
  await page.screenshot({ path: 'test-results/allegro-republication.png', fullPage: true });
  await page.getByRole('button', { name: 'Utwórz nową ofertę', exact: true }).click();
  await expect(page.locator('[data-offer-feedback]')).toContainText('Nowa oferta przekazana do publikacji · Allegro ID: 22222222222');
});
