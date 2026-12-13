import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('sellio-local-preview-v1', JSON.stringify({
    store: { external_id: 'wp_local' },
    products: [{ id: 'chair', short_description: '<p>Krótki opis produktu.</p>', description: '<h2>Specyfikacja</h2><p>Metal, technorattan</p>', images: [{ src: 'https://example.com/new.jpg' }] }],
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
  await expect(page.locator('.offers-ant-panel .ant-table-row')).toHaveCount(50);
  await expect(page.locator('.ao-edit, [data-editor], [data-edit-selected]')).toHaveCount(0);
  const actions = page.getByRole('button', { name: /Akcje/ });
  await actions.click();
  const update = page.getByRole('menuitem', { name: 'Zaktualizuj', exact: true });
  await expect(update).toBeDisabled();
  for (const index of [0, 1, 2]) await page.locator('.offers-ant-panel .ant-table-row input[type=checkbox]').nth(index).check();
  await actions.click();
  await expect(update).toBeEnabled();
  page.once('dialog', dialog => dialog.dismiss());
  await update.click();
  await expect(page.locator('[data-update-results] li')).toHaveCount(0);
  page.once('dialog', dialog => dialog.accept());
  await actions.click();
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
  expect(await page.locator('[data-results-panel]').evaluate(node => !!(node.compareDocumentPosition(document.querySelector('.offers-ant-panel')!) & Node.DOCUMENT_POSITION_PRECEDING))).toBeTruthy();
  const offers = await page.evaluate(() => JSON.parse(localStorage.getItem('sellio-local-preview-v1')!).managedAllegroOffers);
  expect(offers[0].images).toEqual(['https://example.com/new.jpg']);
  expect(offers[0].description.sections[0].items[0].content).toContain('Krótki opis produktu.');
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
  await expect(page.getByRole('button', { name: /Trwające/ })).toContainText('51');
  await page.getByRole('button', { name: 'Następna strona' }).click();
  await expect(page.locator('.offers-ant-panel .ant-table-row')).toHaveCount(3);
  await page.getByRole('button', { name: 'Zakończone' }).click();
  await expect(page.locator('.offers-ant-panel .ant-table-row')).toHaveCount(2);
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
  await page.locator('.offers-ant-panel .ant-table-row input[type=checkbox]').first().check();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: /Akcje/ }).click();
  await page.getByRole('menuitem', { name: 'Zaktualizuj', exact: true }).click();
  const offer = await page.evaluate(() => JSON.parse(localStorage.getItem('sellio-local-preview-v1')!).managedAllegroOffers[0]);
  expect(offer.images).toEqual(['https://example.com/old.jpg']);
});

test('Ant controls keep page size, live search and responsive layout', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/admin/allegro/oferty/');
  await expect(page.locator('.offers-ant-panel .ant-table-row')).toHaveCount(50);
  await page.locator('.offers-ant-pagination .ant-select-selector').click();
  await page.locator('.ant-select-item-option[title="25"]').click();
  await expect(page.locator('.offers-ant-panel .ant-table-row')).toHaveCount(25);
  await page.getByRole('textbox', { name: 'Filtruj oferty', exact: true }).fill('Krzesło ogrodowe 52');
  await expect(page.locator('.offers-ant-panel .ant-table-row')).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Krzesło ogrodowe 52', exact: true })).toBeVisible();
  for (const width of [320, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  expect(errors).toEqual([]);
});

test('offer panel ships styled HTML before the React module loads', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/src/components/allegro/AllegroOffersTable.tsx*', async route => { await gate; await route.continue(); });
  await page.goto('/admin/allegro/oferty/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('[data-offers-boot]')).toBeVisible();
  await expect(page.locator('[data-offers-skeleton-row]')).toHaveCount(6);
  const geometry = () => page.locator('.offers-ant-search, .offers-ant-tools, .offers-ant-search .ant-input-affix-wrapper, .offers-actions, .ant-table-thead').evaluateAll(nodes => nodes.map(node => {
    const r = node.getBoundingClientRect(), style = getComputedStyle(node);
    return { height: r.height, padding: style.padding, font: style.fontSize };
  }));
  const initial = await geometry();
  await expect(page.locator('.offers-ant-panel .ant-table-thead th')).toHaveCount(7);
  const searchGeometry = () => page.locator('.offers-ant-search .ant-input-prefix, .offers-ant-search input, .offers-ant-search > button').evaluateAll(nodes => nodes.map(node => {
    const r = node.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height, margin: getComputedStyle(node).margin };
  }));
  const initialSearch = await searchGeometry();
  expect(initial.map(item => item.height)).toContain(42);
  await expect(page.getByRole('columnheader', { name: 'Czas trwania' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Szukaj / odśwież' })).toBeDisabled();
  await page.evaluate(() => document.documentElement.dataset.theme = 'dark');
  await expect(page.locator('.offers-ant-search .ant-input-affix-wrapper')).toHaveCSS('background-color', 'rgb(28, 31, 38)');
  release();
  await expect(page.locator('[data-offers-boot]')).toHaveCount(0);
  await expect(page.locator('[data-offers-skeleton-row]')).toHaveCount(0);
  await expect(page.locator('.offers-ant-panel .ant-table-row')).toHaveCount(50);
  expect(await geometry()).toEqual(initial);
  expect(await searchGeometry()).toEqual(initialSearch);
});

test('offer skeleton covers loading and refresh, then clears on empty or error', async ({ page }) => {
  await page.route('**/src/lib/local-preview.ts*', route => route.fulfill({ contentType: 'application/javascript', body: `
    export async function previewRequest(url) {
      if (!String(url).includes('/allegro/offers')) return Response.json({});
      return new Promise(resolve => { window.finishOffers = (fail = false) => resolve(fail
        ? Response.json({message:'Błąd pobierania ofert'}, {status:500})
        : Response.json({offers:[],totalCount:0})); });
    }
  ` }));
  await page.goto('/admin/allegro/oferty/');
  await expect(page.locator('[data-offers-boot]')).toHaveCount(0);
  const rows = page.locator('[data-offers-skeleton-row]');
  await expect(rows).toHaveCount(6);
  await expect(page.getByRole('columnheader', { name: 'Czas trwania' })).toBeVisible();
  for (const width of [320, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.screenshot({ path: 'test-results/offers-skeleton.png', fullPage: true });
  await expect(page.locator('[data-offers-table]')).toHaveCSS('min-height', '900px');
  expect(await rows.first().evaluate(row => row.getBoundingClientRect().height)).toBe(65);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(rows.first().locator('.products-skeleton-shimmer').first()).toHaveCSS('animation-name', 'none');
  await page.evaluate(() => (window as any).finishOffers());
  await expect(rows).toHaveCount(0);
  await expect(page.locator('.ant-table-placeholder')).toContainText('Brak ofert spełniających filtry.');
  await expect(page.locator('[data-offers-table]')).toHaveCSS('min-height', '0px');
  await page.getByRole('button', { name: 'Szukaj / odśwież' }).click();
  await expect(rows).toHaveCount(6);
  await page.evaluate(() => (window as any).finishOffers(true));
  await expect(rows).toHaveCount(0);
  await expect(page.locator('[data-list-message]')).toContainText('Błąd');
  await expect(page.getByRole('button', { name: 'Szukaj / odśwież' })).toBeEnabled();
});
