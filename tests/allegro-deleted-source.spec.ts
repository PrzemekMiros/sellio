import { test, expect, type Page, type Locator } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  page.on('dialog', dialog => { throw new Error(`Unexpected native dialog: ${dialog.type()}`); });
  await page.route('**/src/lib/local-preview.ts*', async route => {
    const response = await route.fetch();
    const source = await response.text();
    const body = source.replace(/(async function previewRequest\([^)]*\)\s*\{)/, `$1
      window.offerDialogWrites ||= [];
      if (input.includes('/allegro/offers/') && (init.method === 'POST' || init.method === 'PATCH')) window.offerDialogWrites.push({ input, ...init });
      if (input.endsWith('/source-link')) return Response.json({ linked: true });
    `);
    await route.fulfill({ response, body });
  });
  await page.addInitScript(() => sessionStorage.setItem('allegro-content-updates-v1', JSON.stringify([
    { id: '9001', state: 'error', message: 'Powiązany produkt został usunięty z Sellnexo.' },
    { id: '9002', state: 'error', message: 'Inny błąd aktualizacji.' },
  ])));
  await page.goto('/demo/allegro/oferty/');
});

async function expectCentered(page: Page, dialog: Locator) {
  await expect.poll(async () => {
    const shell = await page.locator('.page-shell').boundingBox();
    const box = await dialog.boundingBox();
    return shell && box ? Math.abs(box.x + box.width / 2 - (shell.x + shell.width / 2)) : 999;
  }).toBeLessThan(3);
  await expect.poll(async () => {
    const box = await dialog.boundingBox();
    return box ? Math.abs(box.y + box.height / 2 - page.viewportSize()!.height / 2) : 999;
  }).toBeLessThan(3);
  expect(await dialog.evaluate(node => node.getBoundingClientRect().left >= 0 && node.getBoundingClientRect().right <= innerWidth && node.scrollWidth <= node.clientWidth)).toBe(true);
}

test('SKU popup validates input, cancels without writes and stays centered in the page shell', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const results = page.locator('[data-update-results]');
  await expect(results).toContainText('Powiązany produkt został usunięty');
  const relink = results.getByRole('button', { name: 'Powiąż z produktem Sellnexo' });
  await expect(relink).toHaveCount(1);
  await relink.click();
  const dialog = page.getByRole('dialog', { name: 'Powiąż z produktem Sellnexo' });
  await expect(dialog).toBeVisible();
  const input = dialog.getByLabel('SKU produktu');
  await expect(input).toHaveValue('DEMO-OFFER-9001');
  await expect(input).toBeFocused();
  await input.fill('   ');
  await expect(dialog.getByRole('button', { name: 'Zapisz powiązanie' })).toBeDisabled();
  await input.press('Enter');
  await expect(dialog).toBeVisible();
  for (const width of [1440, 768, 375]) {
    await page.setViewportSize({ width, height: 900 });
    await expectCentered(page, dialog);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await input.fill('TD-THRR-1');
  await expect(dialog.getByRole('button', { name: 'Zapisz powiązanie' })).toBeEnabled();
  await page.screenshot({ path: 'test-results/offer-source-ant-modal.png', animations: 'disabled' });
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(relink).toBeFocused();
  expect(await page.evaluate(() => (window as any).offerDialogWrites)).toEqual([]);
});

test('linking opens Ant confirmation; cancel prevents update and confirm updates once', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const relink = page.getByRole('button', { name: 'Powiąż z produktem Sellnexo', exact: true });
  const source = page.getByRole('dialog', { name: 'Powiąż z produktem Sellnexo' });
  const confirm = page.getByRole('dialog', { name: 'Zaktualizować oferty na Allegro?' });
  for (const accept of [false, true]) {
    await relink.click();
    await source.getByLabel('SKU produktu').fill(' TD-THRR-1 ');
    await source.getByRole('button', { name: 'Zapisz powiązanie' }).click();
    await expect(confirm).toBeVisible();
    await expectCentered(page, confirm);
    await expect(confirm).toContainText('Cena i ilość nie zmienią się.');
    if (!accept) {
      await page.screenshot({ path: 'test-results/offer-update-ant-confirm.png', animations: 'disabled' });
      await confirm.getByRole('button', { name: 'Anuluj', exact: true }).click();
      await expect(confirm).not.toBeVisible();
      expect(await page.evaluate(() => (window as any).offerDialogWrites.filter((item: any) => item.method === 'PATCH'))).toEqual([]);
    } else {
      await confirm.getByRole('button', { name: 'Aktualizuj opis i zdjęcia' }).click();
      await expect(page.locator('[data-update-results] li').filter({ hasText: 'Allegro ID: 9001' })).toHaveAttribute('data-state', 'done');
    }
  }
  const writes = await page.evaluate(() => (window as any).offerDialogWrites);
  expect(writes.filter((item: any) => item.method === 'PATCH')).toHaveLength(1);
  expect(JSON.parse(writes[0].body)).toEqual({ sku: 'TD-THRR-1' });
});
