import { test, expect } from '@playwright/test';

for (const action of ['end', 'delete-draft'] as const) {
  test(`${action}: confirm exact selected duplicate; cancel sends nothing`, async ({ page }) => {
    const writes: string[] = [];
    const status = action === 'end' ? 'ACTIVE' : 'INACTIVE';
    const label = action === 'end' ? 'Zakończ oferty' : 'Usuń szkice';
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
    await expect(page.locator('.offer-update-ant-modal')).toContainText(action === 'end' ? 'Oferta zakończona.' : 'Szkic usunięty.');
    await page.locator('.offer-update-ant-modal').getByRole('button', { name: 'Rozumiem' }).click();
    await expect(page.getByRole('checkbox', { name: 'Zaznacz ofertę Duplikat testowy' })).toHaveCount(1);
    await page.getByRole('checkbox', { name: 'Zaznacz ofertę Duplikat testowy' }).check();
    expect(writes).toHaveLength(1);
  });
}
