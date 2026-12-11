import { test, expect } from '@playwright/test';

test('magazyny pokazują tylko aktywne sklepy, bez starego Offroad', async ({ page }) => {
  await page.route('**/src/lib/local-preview.ts*', route => route.fulfill({ contentType: 'application/javascript', body: `
    export async function previewDatabase() { return Response.json([{id:'old', provider:'woocommerce', name:'Sklep Woocommerce Offroad'}]); }
    export async function previewRequest(url) {
      if (String(url).endsWith('/integrations/stores')) return Response.json([
        {id:'presta',external_id:'ps_active',provider:'prestashop',name:'Sklep Presta Shop',site_url:'https://example.invalid'},
        {id:'invoice',external_id:'invoice',provider:'fakturownia',name:'Faktury',site_url:'https://example.invalid'}
      ]);
      return Response.json({products: [], total: 0});
    }
  ` }));
  await page.goto('/admin/produkty/lista');
  const select = page.getByRole('combobox', { name: 'Wybierz magazyn' });
  await select.press('ArrowDown');
  await expect(page.getByText('PrestaShop · Sklep Presta Shop', {exact:true}).last()).toBeVisible();
  await expect(page.getByRole('option', {name:/Offroad|Faktury/})).toHaveCount(0);
  await page.getByText('PrestaShop · Sklep Presta Shop', {exact:true}).last().click();
});

test('brak aktywnych sklepów wyłącza wybór magazynu', async ({ page }) => {
  await page.route('**/src/lib/local-preview.ts*', route => route.fulfill({ contentType: 'application/javascript', body: 'export async function previewRequest() { return Response.json([]); }' }));
  await page.goto('/admin/produkty/lista');
  const select = page.getByRole('combobox', { name: 'Wybierz magazyn' });
  await expect(page.getByText('Brak połączonych magazynów', {exact:true})).toBeVisible();
  await expect(select).toBeDisabled();
});
