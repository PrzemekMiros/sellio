import { test, expect } from '@playwright/test';

test('stary Offroad nie pojawia się w imporcie ani synchronizacji', async ({ page }) => {
  await page.route('**/src/lib/local-preview.ts*', route => route.fulfill({ contentType: 'application/javascript', body: `
    const active = {id:'active',external_id:'wp_active',provider:'woocommerce',name:'Nowy sklep',credentials:{}};
    export async function previewRequest() { return Response.json([active]); }
    export async function previewDatabase() { return Response.json([active, {...active,id:'old',name:'Sklep Woocommerce Offroad'}]); }
  ` }));
  await page.goto('/admin/produkty/import-eksport');
  await expect(page.getByText('Ustawienia importu', { exact: true })).toHaveCount(1);
  await expect(page.getByText(/^1 po/)).toHaveText('1 połączony sklep');
  await expect(page.getByRole('combobox', { name: /magazyn/ })).toBeDisabled();
  await expect(page.locator('main')).not.toContainText('Offroad');
});

for (const size of [0, 1, 2]) {
  test(`import: ${size} zapisanych integracji`, async ({ page }) => {
    const stores = Array.from({ length: size }, (_, i) => ({ id: `store-${i}`, external_id: `external-${i}`, provider: 'woocommerce', name: `Sklep ${i + 1}`, site_url: 'https://example.invalid', credentials: {} }));
    await page.route('**/src/lib/local-preview.ts*', route => route.fulfill({ contentType: 'application/javascript', body: `export async function previewRequest() { return Response.json(${JSON.stringify(stores)}); } export async function previewDatabase() { return Response.json(${JSON.stringify(stores)}); }` }));
    await page.goto('/admin/produkty/import-eksport');
    await expect(page.getByText('Ustawienia importu', { exact: true })).toHaveCount(size);
    if (!size) {
      await expect(page.locator('[data-catalog-state]')).toContainText('Brak integracji obsługujących import produktów');
      await expect(page.locator('.catalog-center')).toBeHidden();
      await expect(page.locator('.inventory-sync')).toBeHidden();
    } else {
      await expect(page.getByRole('heading', { name: 'Import produkt' , exact: false })).toBeVisible();
      for (let i = 0; i < size; i++) {
        const card = page.locator('.ant-card').filter({ has: page.getByRole('heading', { name: `Sklep ${i + 1}`, exact: true }) });
        await expect(card).toContainText(`Sklep ${i + 1}`);
        await card.getByRole('button').filter({ hasText: 'Ustawienia importu' }).click();
        await expect(card.locator('form')).toHaveCount(1);
      }
    }
  });
}

test('błąd odczytu nie pokazuje importu ani synchronizacji', async ({ page }) => {
  await page.route('**/src/lib/local-preview.ts*', route => route.fulfill({ contentType: 'application/javascript', body: 'export async function previewRequest() { return new Response(null, {status: 500}); }' }));
  await page.goto('/admin/produkty/import-eksport');
  await expect(page.getByRole('button', { name: 'Spróbuj ponownie' })).toBeVisible();
  await expect(page.locator('.catalog-center')).toBeHidden();
  await expect(page.locator('.inventory-sync')).toBeHidden();
});
