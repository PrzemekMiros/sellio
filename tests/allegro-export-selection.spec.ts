import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('CSV exports only selected offers and is disabled without selection', async ({ page }) => {
  const offers = [101, 102, 103].map(id => ({
      id: String(id), name: `Oferta ${id}`, external: { id: `SKU-${id}` },
      publication: { status: 'ACTIVE' }, stock: { available: 2 },
      sellingMode: { price: { amount: '59', currency: 'PLN' } },
    }));
  await page.route('**/src/lib/local-preview.ts*', route => route.fulfill({ contentType: 'application/javascript', body:
    `export async function previewRequest() { return Response.json(${JSON.stringify({ offers, totalCount: 3, statusCounts: { ACTIVE: 3 } })}); }`,
  }));
  await page.goto('/admin/allegro/oferty/');
  await expect(page.locator('.ant-table-row')).toHaveCount(3);
  const actions = page.getByRole('button', { name: 'Akcje', exact: true });
  const exportItem = page.getByRole('menuitem', { name: 'Eksportuj CSV', exact: true });
  await actions.click();
  await expect(exportItem).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');
  for (const id of [101, 103]) await page.getByRole('checkbox', { name: `Zaznacz ofertę Oferta ${id}`, exact: true }).check();
  await actions.click();
  await expect(exportItem).not.toHaveAttribute('aria-disabled', 'true');
  const downloadPromise = page.waitForEvent('download');
  await exportItem.click();
  const download = await downloadPromise;
  const csv = await readFile((await download.path())!, 'utf8');
  expect(download.suggestedFilename()).toBe('oferty-allegro.csv');
  expect(csv.split('\r\n')).toHaveLength(3);
  expect(csv).toContain('"101";"Oferta 101"');
  expect(csv).toContain('"103";"Oferta 103"');
  expect(csv).not.toContain('Oferta 102');
  for (const id of [101, 103]) await page.getByRole('checkbox', { name: `Zaznacz ofertę Oferta ${id}`, exact: true }).uncheck();
  await actions.click();
  await expect(exportItem).toHaveAttribute('aria-disabled', 'true');
});
