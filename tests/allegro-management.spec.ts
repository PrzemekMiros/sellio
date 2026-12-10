import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('sellio-local-preview-v1', JSON.stringify({
    store: { external_id: 'wp_local' },
    products: [{ id: 'chair', description: '<h2>Specyfikacja</h2><p>Metal, technorattan</p>', images: [{ src: 'https://example.com/new.jpg' }] }],
    managedAllegroOffers: Array.from({ length: 53 }, (_, i) => ({
      id: String(1000 + i), name: 'Krzesło ogrodowe ' + i, sourceProductId: i === 1 ? undefined : 'chair',
      publication: { status: i < 51 ? 'ACTIVE' : 'ENDED' }, stock: { available: 4 },
      sellingMode: { price: { amount: '59', currency: 'PLN' } }, version: '1',
      images: ['https://example.com/old.jpg'], description: { sections: [{ items: [{ type: 'TEXT', content: '<p>Stary opis</p>' }] }] }
    }))
  })));
});

test('selection updates source content, continues after missing link, and removes manual editor', async ({ page }) => {
  await page.goto('/admin/allegro/oferty/');
  await expect(page.locator('[data-offers] tr')).toHaveCount(50);
  await expect(page.locator('.ao-edit, [data-editor], [data-edit-selected]')).toHaveCount(0);
  const actions = page.getByRole('button', { name: /Akcje/ });
  await actions.click();
  const update = page.getByRole('button', { name: 'Zaktualizuj', exact: true });
  await expect(update).toBeDisabled();
  for (const index of [0, 1, 2]) await page.locator('[data-select-offer]').nth(index).check();
  await actions.click();
  await expect(update).toBeEnabled();
  page.once('dialog', dialog => dialog.dismiss());
  await update.click();
  await expect(page.locator('[data-update-results] li')).toHaveCount(0);
  page.once('dialog', dialog => dialog.accept());
  await update.click();
  await expect(page.locator('[data-update-results] [data-state=done]')).toHaveCount(2);
  await expect(page.locator('[data-update-results] [data-state=error]')).toHaveCount(1);
  const popup = page.locator('[data-update-popup]');
  await expect(popup).toBeVisible();
  await expect(popup).toContainText('Liczba ofert: 2');
  await expect(popup).toContainText('Nie udało się zaktualizować: 1');
  await expect(page.locator('[data-update-dismiss]')).toBeFocused();
  for (const width of [320, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await popup.evaluate(node => node.scrollWidth <= node.clientWidth && node.getBoundingClientRect().left >= 0)).toBeTruthy();
  }
  await page.evaluate(() => document.documentElement.dataset.theme = 'dark');
  await page.screenshot({ path: 'test-results/allegro-update-popup-dark.png' });
  await page.keyboard.press('Escape');
  await expect(popup).not.toBeVisible();
  await expect(actions).toBeVisible();
  expect(await page.locator('[data-results-panel]').evaluate(node => !!(node.compareDocumentPosition(document.querySelector('.ao-board')!) & Node.DOCUMENT_POSITION_PRECEDING))).toBeTruthy();
  const offers = await page.evaluate(() => JSON.parse(localStorage.getItem('sellio-local-preview-v1')!).managedAllegroOffers);
  expect(offers[0].images).toEqual(['https://example.com/new.jpg']);
  expect(offers[0].description.sections[0].items[0].content).toContain('technorattan');
  expect(offers[0].sellingMode.price.amount).toBe('59');
  expect(offers[0].stock.available).toBe(4);
  expect(offers[1].images).toEqual(['https://example.com/old.jpg']);
  await page.reload();
  await expect(page.locator('[data-update-results] li')).toHaveCount(3);
  for (const width of [320, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  }
  await page.locator('.page-shell').evaluate(async node => { await Promise.all(node.getAnimations().map(animation => animation.finished)); });
  await page.screenshot({ path: 'test-results/allegro-updates.png' });
});

test('counts, pagination, filters and CSV remain available', async ({ page }) => {
  await page.goto('/admin/allegro/oferty/');
  await expect(page.locator('[data-count=ACTIVE]')).toHaveText('51');
  await page.getByRole('button', { name: 'Następna strona' }).click();
  await expect(page.locator('[data-offers] tr')).toHaveCount(3);
  await page.getByRole('button', { name: 'Zakończone' }).click();
  await expect(page.locator('[data-offers] tr')).toHaveCount(2);
  await page.getByLabel('Zaznacz wszystko').check();
  await expect(page.locator('[data-selected-count]')).toHaveText('Wybrano: 2');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Eksportuj CSV' }).click();
  expect((await download).suggestedFilename()).toBe('oferty-allegro.csv');
});

test('an uncertain write is never automatically repeated', async ({ page }) => {
  await page.goto('/admin/allegro/oferty/');
  await page.evaluate(() => sessionStorage.setItem('allegro-content-updates-v1', JSON.stringify([{ id: '1000', state: 'sending', message: 'Wysyłanie' }])));
  await page.reload();
  await expect(page.locator('[data-update-results]')).toContainText('Przerwano oczekiwanie');
  await page.locator('[data-select-offer]').first().check();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: /Akcje/ }).click();
  await page.getByRole('button', { name: 'Zaktualizuj', exact: true }).click();
  const offer = await page.evaluate(() => JSON.parse(localStorage.getItem('sellio-local-preview-v1')!).managedAllegroOffers[0]);
  expect(offer.images).toEqual(['https://example.com/old.jpg']);
});
