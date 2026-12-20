import { test, expect } from '@playwright/test';

for (const action of ['end', 'delete-draft', 'hide-ended'] as const) {
  test(`${action}: confirm exact selected duplicate; cancel sends nothing`, async ({ page }) => {
    const writes: string[] = [];
    const status = action === 'end' ? 'ACTIVE' : action === 'hide-ended' ? 'ENDED' : 'INACTIVE';
    const label = action === 'end' ? 'Zakończ oferty' : action === 'hide-ended' ? 'Usuń z listy Sellnexo' : 'Usuń szkice';
    let rows = ['123', '456'].map(id => ({ id, name: 'Duplikat testowy', external: { id: 'TEST-SKU' }, publication: { status }, stock: { available: 10 } }));
    await page.route('**/src/lib/local-preview.ts*', async route => {
      const response = await route.fetch();
      const source = await response.text();
      const body = source.replace(/(async function previewRequest\([^)]*\)\s*\{)/,
        '$1 if (input.includes("/v1/admin/allegro/offers")) return fetch("/__offer_fixture" + new URL(input, location.origin).pathname + new URL(input, location.origin).search, init);');
      expect(body).not.toBe(source);
      await route.fulfill({ response, body });
    });
    await page.route('**/__offer_fixture/**', async route => {
      if (route.request().method() === 'POST') {
        writes.push(new URL(route.request().url()).pathname);
        rows = rows.filter(row => row.id !== '123');
        await route.fulfill({ json: { pending: false } });
      } else await route.fulfill({ json: { offers: rows, totalCount: rows.length, statusCounts: { [status]: rows.length } } });
    });
    await page.goto('/admin/allegro/oferty');
    if (action === 'hide-ended') await page.getByRole('button', { name: /Pokaż oferty: Zakończone/ }).click();
    await expect(page.getByRole('checkbox', { name: 'Zaznacz ofertę Duplikat testowy' })).toHaveCount(2);
    await page.getByRole('checkbox', { name: 'Zaznacz ofertę Duplikat testowy' }).first().check();
    await page.getByRole('button', { name: /^Akcje/ }).click();
    await page.getByRole('menuitem', { name: label, exact: true }).click();
    const confirm = page.getByRole('dialog').filter({ hasText: 'Allegro ID: 123' });
    await expect(confirm).toBeVisible();
    await expect(confirm).not.toContainText('Allegro ID: 456');
    await confirm.getByRole('button', { name: 'Anuluj', exact: true }).click();
    await expect(confirm).toBeHidden();
    expect(writes).toEqual([]);
    await page.getByRole('button', { name: /^Akcje/ }).click();
    await page.getByRole('menuitem', { name: label, exact: true }).click();
    await confirm.getByRole('button', { name: label, exact: true }).click();
    await expect.poll(() => writes).toEqual([`/__offer_fixture/v1/admin/allegro/offers/123/${action}`]);
    await expect(page.locator('.offer-update-ant-modal')).toContainText(action === 'end' ? 'Oferta zakończona.' : action === 'hide-ended' ? 'Oferta usunięta z listy Sellnexo.' : 'Szkic usunięty.');
    await page.locator('.offer-update-ant-modal').getByRole('button', { name: 'Rozumiem' }).click();
    await expect(page.getByRole('checkbox', { name: 'Zaznacz ofertę Duplikat testowy' })).toHaveCount(1);
    await page.getByRole('checkbox', { name: 'Zaznacz ofertę Duplikat testowy' }).check();
    expect(writes).toHaveLength(1);
  });
}

test('ended demo removal survives reload, updates the counter and keeps the product', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/demo/allegro/oferty');
  await page.getByRole('button', { name: /Pokaż oferty: Zakończone/ }).click();
  const rows = page.locator('.offers-ant-panel .ant-table-row');
  await expect(rows).toHaveCount(3);
  await rows.first().getByRole('checkbox').check();
  await page.getByRole('button', { name: /^Akcje/ }).click();
  await page.getByRole('menuitem', { name: 'Usuń z listy Sellnexo', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Usunąć zakończone oferty z listy Sellnexo?' });
  await expect(dialog).toContainText('Oferty pozostaną na Allegro.');
  for (const width of [1440, 375]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(async () => {
      const shell = await page.locator('.page-shell').boundingBox(), box = await dialog.boundingBox();
      return box && shell ? Math.abs(box.x + box.width / 2 - shell.x - shell.width / 2) : 999;
    }).toBeLessThan(3);
    expect(await dialog.evaluate(node => node.getBoundingClientRect().left >= 0 && node.getBoundingClientRect().right <= innerWidth)).toBe(true);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ path: 'test-results/ended-offer-removal.png', animations: 'disabled' });
  await dialog.getByRole('button', { name: 'Usuń z listy Sellnexo', exact: true }).click();
  await expect(page.locator('.offer-update-ant-modal')).toContainText('Oferta usunięta z listy Sellnexo.');
  await page.locator('.offer-update-ant-modal').getByRole('button', { name: 'Rozumiem' }).click();
  await expect(rows).toHaveCount(2);
  await page.reload();
  await expect(rows).toHaveCount(2);
  await expect(page.getByRole('button', { name: /Pokaż oferty: Zakończone/ })).toHaveAccessibleName('Pokaż oferty: Zakończone (2)');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('sellnexo-public-demo-v2')!));
  expect(saved.hiddenEndedOfferIds).toEqual(['9006']);
  expect(saved.managedAllegroOffers.some((row: any) => row.id === '9006')).toBe(true);
  expect(saved.products.some((row: any) => String(row.id) === String(saved.managedAllegroOffers.find((row: any) => row.id === '9006').sourceProductId))).toBe(true);
});
