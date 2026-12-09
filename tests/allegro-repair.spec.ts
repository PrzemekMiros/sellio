import { test, expect } from '@playwright/test';

test('repair dialog has no description editor and preserves content when saving GPSR', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror',error => errors.push(error.message));
  await page.addInitScript(() => localStorage.setItem('sellio-local-preview-v1', JSON.stringify({
    store: { external_id: 'wp_local' }, products: [],
    managedAllegroOffers: [{ id: '123', name: 'Szkic testowy', publication: { status: 'INACTIVE' },
      stock: { available: 2 }, sellingMode: { price: { amount: '59', currency: 'PLN' } }, version: 'v1',
      images: ['https://example.com/original.jpg'],
      description: { sections: [{ items: [{ type: 'TEXT', content: '<p>Oryginalny opis</p>' }, { type: 'IMAGE', url: 'https://example.com/original.jpg' }] }] },
      productSet: [{ product: { id: 'product-1', name: 'Produkt', parameters: [{ name: 'Producent części', values: ['Marka'] }] }, responsibleProducer: { name: 'Firma' }, safetyInformation: { description: 'Informacja' } }],
    }],
  })));
  await page.goto('/admin/allegro/oferty/');
  const original=await page.evaluate(() => JSON.parse(localStorage.getItem('sellio-local-preview-v1')!).managedAllegroOffers[0]);
  const opener=page.getByRole('button',{name:'Popraw szkic',exact:true});
  await opener.click();
  const dialog=page.locator('[data-repair-popup]');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('[name=description], [contenteditable], [data-repair-command], [data-repair-html-toggle]')).toHaveCount(0);
  await expect(dialog.locator('[data-repair-message]')).toContainText('Opis i zdjęcia oferty pozostają bez zmian');
  await dialog.getByLabel('Producent odpowiedzialny (GPSR)').fill('Nowa firma');
  await dialog.getByRole('button',{name:'Zapisz poprawki'}).click();
  await expect(dialog.locator('[data-repair-message]')).toContainText('Zapisano poprawki');
  const saved=await page.evaluate(() => JSON.parse(localStorage.getItem('sellio-local-preview-v1')!).managedAllegroOffers[0]);
  expect(saved.description).toEqual(original.description);
  expect(saved.images).toEqual(original.images);
  expect(saved.productSet[0].responsibleProducer.name).toBe('Nowa firma');
  for (const width of [320,768,1024,1440]) {
    await page.setViewportSize({width,height:900});
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().left >= 0)).toBeTruthy();
  }
  await page.screenshot({path:'test-results/allegro-repair-without-description.png'});
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  expect(errors).toEqual([]);
});
