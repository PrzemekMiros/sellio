import { confirmListingSettings } from './allegro-listing-settings';
import { test, expect } from '@playwright/test';

test('listing loads products without a store and opens their offer form', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('sellio-local-preview-v1', JSON.stringify({
      store: { id: 'local-store', external_id: 'wp_local', name: 'Sklep testowy', credentials: { backend_url: location.origin } },
      products: [{ id: 'shop-product', name: 'Produkt ze sklepu', price: '10.00' }],
      csvConnected: true,
      csvProducts: [{ id: 'csv-product', name: 'Produkt bez sklepu', sku: 'CSV-001', price: '25.00', stock_quantity: 3, images: [], categories: [] }],
      allegroDrafts: [],
    }));
  });
  await page.goto('/admin/allegro/wystawianie');
  await expect(page.locator('[data-products]')).toContainText('Produkt ze sklepu');
  await page.getByLabel('Katalog', { exact: true }).selectOption({ label: 'Produkty bez sklepu' });
  await expect(page.locator('[data-products]')).toContainText('Produkt bez sklepu');
  await expect(page.locator('[data-products]')).not.toContainText('Produkt ze sklepu');
  await page.getByLabel('Zaznacz produkty na tej stronie').check();
  await page.getByRole('button', { name: 'Wystaw zaznaczone (formularz)' }).click();
  await page.getByRole('button', { name: 'Przejdź do formularza wystawiania' }).click();
  await expect(page.locator('[data-field=title]')).toHaveValue('Produkt bez sklepu');
  await expect(page.locator('[data-field=price]')).toHaveValue('25.00');
});

async function catalog(page: import('@playwright/test').Page) {
  await page.goto('/admin/allegro/wystawianie');
  await expect(page.locator('[data-products] tr')).toHaveCount(1);
  await page.evaluate(() => {
    const key = 'sellio-local-preview-v1';
    const product = { id: 'led', name: 'Lampa LED', sku: 'LED-001', price: '120.00', currency: 'PLN', stock_quantity: 5, description: 'Lampa robocza', images: [], categories: [{ id: 'lights', name: 'Oświetlenie' }] };
    localStorage.setItem(key, JSON.stringify({ store: { id: 'local-store', external_id: 'wp_local', name: 'Sklep testowy', credentials: { backend_url: location.origin } },
      products: [product, { ...product, id: 'rope', name: 'Lina', sku: 'ROPE-002', price: '80.00', stock_quantity: 0, categories: [{ id: 'recovery', name: 'Wyciągarki' }] }], allegroDrafts: [] }));
  });
  await page.reload();
  await expect(page.locator('[data-products] tr')).toHaveCount(2);
}

test('filters, selection, bulk changes and drafts survive reload without changing catalog', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await catalog(page);
  await page.getByLabel('Szukaj produktu').fill('ROPE');
  await expect(page.locator('[data-products] tr')).toHaveCount(1);
  await page.getByRole('button', { name: 'Wyczyść filtry' }).click();
  await page.getByLabel('Dostępność', { exact: true }).selectOption('available');
  await expect(page.locator('[data-products] tr')).toHaveCount(1);
  await page.getByRole('button', { name: 'Wyczyść filtry' }).click();
  await page.getByLabel('Zaznacz produkty na tej stronie').check();
  await expect(page.locator('[data-selected]')).toHaveText('Zaznaczono: 2');
  await page.getByRole('button', { name: 'Wystaw zaznaczone (formularz)' }).click();
  await expect(page.getByRole('dialog', { name: 'Ustawienia wystawiania' })).toBeVisible();
  await page.screenshot({ path: 'test-results/allegro-listing-settings.png', fullPage: true });
  await page.getByRole('button', { name: 'Przejdź do formularza wystawiania' }).click();
  await expect(page.locator('.al-offer')).toHaveCount(2);
  await expect(page.locator('[data-product-id=led] select[data-field=shippingRatesId]')).toHaveCount(1);
  await expect(page.locator('[data-product-id=led] select[data-field=returnPolicyId]')).toHaveCount(1);
  await expect(page.locator('[data-product-id=led] select[data-field=warrantyId]')).toHaveCount(1);
  await expect(page.locator('[data-product-id=led] select[data-field=handlingTime]')).toHaveCount(1);
  await page.screenshot({ path: 'test-results/allegro-editor.png', fullPage: true });
  await page.getByRole('button', { name: 'Wypełnij parametry w ofertach' }).click();
  await page.locator('[data-bulk] [name=category]').fill('12345');
  await page.locator('[data-bulk] [name=percent]').fill('10');
  await page.locator('[data-bulk] button').click();
  await expect(page.locator('[data-product-id=led] [data-field=price]')).toHaveValue('132.00');
  await page.locator('[data-product-id=led] details').evaluate((details: HTMLDetailsElement) => { details.open = true; });
  await page.getByRole('button', { name: 'Zapisz szkice', exact: true }).click();
  await expect(page.locator('[data-save-state]')).toHaveText('Zapisano w lokalnym podglądzie');
  // Regression: editing a field again after saving must still update the live draft.
  await page.locator('[data-product-id=led] details').evaluate((details: HTMLDetailsElement) => { details.open = true; });
  await page.locator('[data-product-id=led] [data-field=title]').fill('Nowy tytuł lampy');
  await page.getByRole('button', { name: 'Zapisz szkice', exact: true }).click();
  await expect(page.locator('[data-save-state]')).toHaveText('Zapisano w lokalnym podglądzie');
  await page.reload();
  await page.getByRole('button', { name: 'Zapisane szkice' }).click();
  await expect(page.locator('[data-products] tr')).toHaveCount(2);
  await page.getByRole('button', { name: 'Formularz wystawiania', exact: true }).first().click();
  await confirmListingSettings(page);
  await page.getByRole('button', { name: 'Edytuj ofertę' }).first().click();
  await expect(page.locator('[data-field=title]')).toHaveValue('Nowy tytuł lampy');
  await expect(page.locator('[data-field=categoryId]')).toContainText('12345');
  await expect(page.getByRole('button', { name: 'Wystaw oferty' })).toBeEnabled();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('sellio-local-preview-v1')!).products[0].price)).toBe('120.00');
  expect(errors).toEqual([]);
});

test('offer header stays separated and actions do not cover the expanded form', async ({ page }) => {
  await catalog(page);
  await page.getByRole('button', { name: 'Formularz wystawiania', exact: true }).first().click();
  await confirmListingSettings(page);
  await page.getByRole('button', { name: 'Edytuj ofertę' }).click();
  for (const width of [1440, 1024, 768, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.locator('.page-shell').evaluate(el => el.getAnimations().forEach(animation => animation.finish()));
    const header = page.locator('.al-offer-heading');
    const product = await header.locator('.al-product').boundingBox();
    const pricing = await header.locator('.al-form-grid').boundingBox();
    expect(product).not.toBeNull(); expect(pricing).not.toBeNull();
    expect(product!.x + product!.width <= pricing!.x + 1 || product!.y + product!.height <= pricing!.y + 1).toBe(true);
    const card = await page.locator('.al-offer').boundingBox();
    const footer = await page.locator('.al-editor-footer').boundingBox();
    expect(footer!.y).toBeGreaterThanOrEqual(card!.y + card!.height);
    await page.screenshot({ path: `test-results/allegro-layout-${width}.png`, fullPage: true });
    expect(await page.evaluate(() => [...document.querySelectorAll('main *')].filter(el => el.getBoundingClientRect().right > innerWidth + 1).map(el => `${el.tagName}.${el.className}`)), `overflow at ${width}`).toEqual([]);
  }
});

test('validation, unsaved changes and mobile layout', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/demo/allegro/wystawianie');
  await expect(page.getByRole('button', { name: 'Formularz wystawiania', exact: true }).first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/allegro-mobile.png', fullPage: true });
  await page.getByRole('button', { name: 'Formularz wystawiania', exact: true }).first().click();
  await confirmListingSettings(page);
  const price = page.locator('input[data-field=price]');
  await price.fill('-20');
  await page.getByRole('button', { name: 'Zapisz szkice', exact: true }).click();
  const feedback = page.locator('[data-offer-feedback]');
  await expect(feedback).toContainText('Cena musi');
  await expect(page.locator('[data-save-state]')).toHaveText('Niezapisane zmiany');
  await page.getByText('Parametry i dane oferty', { exact: true }).click();
  await page.getByRole('textbox', { name: 'Tytuł oferty', exact: true }).fill('Krótki');
  await page.locator('input[data-field=quantity]').fill('0');
  await price.fill('12,345');
  await page.locator('[data-publish]').click();
  await expect(feedback).toContainText('tytuł (12–75 znaków)');
  await expect(feedback).toContainText('ilość');
  await expect(feedback).toContainText('Cena musi');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await price.fill('12,34');
  await page.locator('input[data-field=quantity]').fill('2');
  await page.getByRole('textbox', { name: 'Tytuł oferty', exact: true }).fill('Poprawny tytuł oferty');
  await page.locator('[data-check]').click();
  await expect(feedback).not.toContainText(/tytuł|ilość|cena/i);
  await page.getByRole('button', { name: 'Wróć do produktów' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Anuluj' }).click();
  await expect(page.locator('[data-editor]')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('pagination retains selection across pages and dark mode renders', async ({ page }) => {
  await catalog(page);
  await page.evaluate(() => {
    const key = 'sellio-local-preview-v1', data = JSON.parse(localStorage.getItem(key)!);
    data.products = Array.from({ length: 105 }, (_, index) => ({ ...data.products[0], id: `item-${index}`, name: `Produkt ${String(index).padStart(3, '0')}` }));
    localStorage.setItem(key, JSON.stringify(data)); localStorage.setItem('sellio-admin-theme', 'dark');
  });
  await page.reload();
  await expect(page.locator('[data-total]')).toHaveText('105');
  await page.getByLabel('Zaznacz produkty na tej stronie').check();
  await page.getByRole('button', { name: 'Następna strona' }).click();
  await page.getByLabel('Zaznacz produkty na tej stronie').check();
  await expect(page.locator('[data-selected]')).toHaveText('Zaznaczono: 50');
  await page.screenshot({ path: 'test-results/allegro-dark.png', fullPage: true });
  await page.evaluate(() => localStorage.setItem('sellio-admin-theme', 'light'));
  await page.reload();
  await page.screenshot({ path: 'test-results/allegro-desktop.png', fullPage: true });
});

test('catalog matching persists the chosen product and category in a draft', async ({ page }) => {
  await catalog(page);
  await page.evaluate(() => {
    const key = 'sellio-local-preview-v1', data = JSON.parse(localStorage.getItem(key)!);
    data.allegroProducts = [{ id: '12345678-1234-1234-1234-123456789012', name: 'Lampa LED katalogowa', categoryId: '9876' }];
    localStorage.setItem(key, JSON.stringify(data));
  });
  await page.getByRole('button', { name: 'Formularz wystawiania', exact: true }).first().click();
  await confirmListingSettings(page);
  await page.getByRole('button', { name: 'Edytuj ofertę' }).click();
  await page.getByRole('button', { name: 'Szukaj w Allegro' }).click();
  await page.getByRole('button', { name: 'Lampa LED katalogowa · kategoria 9876' }).click();
  await page.getByRole('button', { name: 'Zapisz szkice', exact: true }).click();
  await expect(page.locator('[data-save-state]')).toHaveText('Zapisano w lokalnym podglądzie');
  await page.reload();
  await page.getByRole('button', { name: 'Formularz wystawiania', exact: true }).first().click();
  await confirmListingSettings(page);
  await page.getByRole('button', { name: 'Edytuj ofertę' }).click();
  await expect(page.locator('[data-field=categoryId]')).toContainText('9876');
  await expect(page.getByText('Wybrany produkt Allegro: 12345678-1234-1234-1234-123456789012')).toBeVisible();
});

test('manufacturer and manufacturer code persist independently of category metadata', async ({ page }) => {
  await catalog(page);
  await page.evaluate(() => {
    const key = 'sellio-local-preview-v1', data = JSON.parse(localStorage.getItem(key)!);
    data.allegroCategoryParameters = { '12345': [
      { id: '248811', name: 'Producent', type: 'dictionary', requiredForProduct: true, options: { describesProduct: true }, dictionary: [{ id: '248811_1', value: 'Producent testowy' }] },
      { id: '224017', name: 'Kod producenta', type: 'string', requiredForProduct: true, options: { describesProduct: true } },
    ] };
    localStorage.setItem(key, JSON.stringify(data));
  });
  await page.getByRole('button', { name: 'Formularz wystawiania', exact: true }).first().click();
  await confirmListingSettings(page);
  await page.getByRole('button', { name: 'Edytuj ofertę' }).click();
  await page.getByRole('combobox', { name: 'Kategoria Allegro', exact: true }).fill('12345');
  await page.getByRole('option', { name: /#12345/ }).click();
  await page.getByLabel('Producent', { exact: true }).fill('Producent testowy');
  await page.getByLabel('Kod producenta', { exact: true }).fill('LED-001');
  await page.screenshot({ path: 'test-results/allegro-category-parameters.png', fullPage: true });
  await page.getByRole('button', { name: 'Zapisz szkice', exact: true }).click();
  await expect(page.locator('[data-save-state]')).toHaveText('Zapisano w lokalnym podglądzie');
  await page.reload();
  await page.getByRole('button', { name: 'Formularz wystawiania', exact: true }).first().click();
  await confirmListingSettings(page);
  await page.getByRole('button', { name: 'Edytuj ofertę' }).click();
  await expect(page.getByLabel('Producent', { exact: true })).toHaveValue('Producent testowy');
  await expect(page.getByLabel('Kod producenta', { exact: true })).toHaveValue('LED-001');
  await page.getByLabel('Kod producenta', { exact: true }).fill('LED-002');
  await page.getByRole('button', { name: 'Zapisz szkice', exact: true }).click();
  await expect(page.locator('[data-save-state]')).toHaveText('Zapisano w lokalnym podglądzie');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('sellio-local-preview-v1')!).allegroDrafts[0].manufacturerCode)).toBe('LED-002');
  await page.getByRole('combobox', { name: 'Kategoria Allegro', exact: true }).fill('999');
  await page.getByRole('option', { name: /#999/ }).click();
  await expect(page.getByLabel('Kod producenta', { exact: true })).toHaveValue('LED-002');
  await page.getByRole('button', { name: 'Zapisz szkice', exact: true }).click();
  await expect(page.locator('[data-save-state]')).toHaveText('Zapisano w lokalnym podglądzie');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('sellio-local-preview-v1')!).allegroDrafts[0].parameters)).toEqual([]);
});

test('SKU and offer template persist without description or image textareas', async ({ page }) => {
  await catalog(page);
  await page.evaluate(() => {
    const key = 'sellio-local-preview-v1', data = JSON.parse(localStorage.getItem(key)!);
    data.allegroTemplates = [{ id: 'template-1', name: 'Szablon testowy', category: '', status: 'active', sections: [
      { id: 'section-1', type: 'text', width: 'full', heading: '', content: 'Opis z szablonu', imageSource: 'main', imageUrl: '', imageAlt: '', fields: [] },
    ] }];
    localStorage.setItem(key, JSON.stringify(data));
  });
  await page.reload();
  await page.getByRole('button', { name: 'Formularz wystawiania', exact: true }).first().click();
  await confirmListingSettings(page);
  await page.getByRole('button', { name: 'Edytuj ofertę' }).click();
  await expect(page.locator('[data-field=description], [data-field=images]')).toHaveCount(0);
  await expect(page.locator('[data-field=shippingRatesId]')).toHaveCount(1);
  await expect(page.getByLabel('SKU', { exact: true })).toHaveValue('LED-001');
  await page.getByLabel('SKU', { exact: true }).fill('LED-NEW');
  await page.getByLabel('Szablon oferty', { exact: true }).selectOption('template-1');
  await page.getByRole('button', { name: 'Zapisz szkice', exact: true }).click();
  await expect(page.locator('[data-save-state]')).toHaveText('Zapisano w lokalnym podglądzie');
  await page.reload();
  await page.getByRole('button', { name: 'Formularz wystawiania', exact: true }).first().click();
  await confirmListingSettings(page);
  await page.getByRole('button', { name: 'Edytuj ofertę' }).click();
  await expect(page.getByLabel('SKU', { exact: true })).toHaveValue('LED-NEW');
  await expect(page.getByLabel('Szablon oferty', { exact: true })).toHaveValue('template-1');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('sellio-local-preview-v1')!).allegroDrafts[0].description)).toBe('Lampa robocza');
  await page.screenshot({ path: 'test-results/allegro-sku-template.png' });
});

test('manufacturer fields remain visible and save after category API failure', async ({ page }) => {
  await catalog(page);
  await page.evaluate(() => {
    const key = 'sellio-local-preview-v1', data = JSON.parse(localStorage.getItem(key)!);
    data.allegroCategoryErrors = { '12345': 'Allegro odmówiło dostępu (HTTP 403).' };
    localStorage.setItem(key, JSON.stringify(data));
  });
  await page.getByRole('button', { name: 'Formularz wystawiania', exact: true }).first().click();
  await confirmListingSettings(page);
  await expect(page.getByLabel('Producent', { exact: true })).toBeHidden();
  await page.getByRole('button', { name: 'Edytuj ofertę' }).click();
  await expect(page.getByLabel('Producent', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Kod producenta', { exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'Kategoria Allegro', exact: true }).fill('12345');
  await page.getByRole('option', { name: /#12345/ }).click();
  await expect(page.locator('[data-category-parameters]')).toContainText('HTTP 403');
  await page.getByLabel('Producent', { exact: true }).fill('ACME');
  await page.getByLabel('Kod producenta', { exact: true }).fill('AC-001');
  await page.getByRole('button', { name: 'Zapisz szkice', exact: true }).click();
  await expect(page.locator('[data-save-state]')).toHaveText('Zapisano w lokalnym podglądzie');
  await page.reload();
  await page.getByRole('button', { name: 'Formularz wystawiania', exact: true }).first().click();
  await confirmListingSettings(page);
  await expect(page.getByLabel('Producent', { exact: true })).toHaveValue('ACME');
  await expect(page.getByLabel('Kod producenta', { exact: true })).toHaveValue('AC-001');
  await page.screenshot({ path: 'test-results/allegro-manufacturer-api-failure.png' });
});

test('GPSR safety information is edited only in common settings and survives reload', async ({ page }) => {
  await catalog(page);
  await page.getByLabel('Zaznacz produkty na tej stronie').check();
  await page.getByRole('button', { name: 'Wystaw zaznaczone (formularz)' }).click();
  await page.getByRole('button', { name: 'Przejdź do formularza wystawiania' }).click();
  await page.locator('[data-common=safetyInformation]').fill('Odłącz zasilanie przed czyszczeniem.\nPrzechowuj w suchym miejscu.');
  await page.locator('[data-common=responsibleProducerName]').fill('ACME Polska');
  await page.getByRole('button', { name: 'Zapisz szkice', exact: true }).click();
  await expect(page.locator('[data-save-state]')).toHaveText('Zapisano w lokalnym podglądzie');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('sellio-local-preview-v1')!).allegroDrafts);
  expect(saved).toHaveLength(2);
  for (const draft of saved) {
    expect(draft.safetyInformation).toContain('Odłącz zasilanie');
    expect(draft.responsibleProducerName).toBe('ACME Polska');
  }
  await page.reload();
  await page.getByRole('button', { name: 'Formularz wystawiania', exact: true }).first().click();
  await confirmListingSettings(page);
  await page.getByRole('button', { name: 'Edytuj ofertę' }).first().click();
  await expect(page.locator('[data-field=safetyInformation]')).toHaveCount(0);
  await expect(page.locator('[data-common=safetyInformation]')).toHaveValue('Odłącz zasilanie przed czyszczeniem.\nPrzechowuj w suchym miejscu.');
  await expect(page.locator('[data-field=responsibleProducerName]')).toHaveValue('ACME Polska');
  await page.locator('[data-common=safetyInformation]').fill('Ostrzeżenie dla pojedynczej oferty');
  await page.getByRole('button', { name: 'Zapisz szkice', exact: true }).click();
  await expect(page.locator('[data-save-state]')).toHaveText('Zapisano w lokalnym podglądzie');
  await page.locator('[data-common=safetyInformation]').fill('Tekst wspólny');
  await page.locator('[data-common=safetyInformation]').fill('');
  await page.getByRole('button', { name: 'Zapisz szkice', exact: true }).click();
  await expect(page.locator('[data-save-state]')).toHaveText('Zapisano w lokalnym podglądzie');
  const updated = await page.evaluate(() => JSON.parse(localStorage.getItem('sellio-local-preview-v1')!).allegroDrafts);
  expect(updated.find((draft: any) => draft.productId === 'led').safetyInformation).toBe('');
});
