import { test, expect } from '@playwright/test';

test('listing finishes loading with the products toolbar and preserves drafts', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror',error => errors.push(error.message));
  await page.addInitScript(() => localStorage.setItem('sellio-local-preview-v2', JSON.stringify({
    store: { id:'local-store', external_id:'wp_local', name:'Sklep', credentials:{backend_url:location.origin} },
    products: [{id:'product-1',name:'Produkt testowy',price:'12',stock_quantity:1}],
    allegroDrafts: [{productId:'product-1',title:'Zapisany tytuł szkicu',price:'14',quantity:1,categoryId:'123',description:'Zapisany opis',images:[]}],
  })));
  const start = Date.now();
  await page.goto('/admin/allegro/wystawianie/');
  await expect(page.locator('[data-data-skeleton]')).toBeHidden();
  await expect(page.locator('[data-products]')).toContainText('Produkt testowy', { timeout: 3000 });
  expect(Date.now()-start).toBeLessThan(4000);
  await expect(page.locator('[data-products-filters] input[aria-label="Filtruj produkty"]')).toBeVisible();
  await expect(page.locator('[data-products-store]')).toBeVisible();
  await expect(page.getByRole('combobox', {name:'Filtruj dostępność'})).toBeVisible();
  await expect(page.locator('[data-products]')).toContainText('Produkt testowy');
  await page.getByRole('row', { name: /Produkt testowy/ }).getByRole('button', { name: 'Formularz wystawiania', exact: true }).click();
  await expect(page.locator('[data-field=title]')).toHaveValue('Zapisany tytuł szkicu');
  expect(errors).toEqual([]);
});

test('opens the requested catalog product directly in the listing editor', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('sellio-local-preview-v2', JSON.stringify({
    store: { id: 'local-store', external_id: 'wp_local', name: 'Sklep', credentials: { backend_url: location.origin } },
    products: [{ id: 'product-1', name: 'Produkt wskazany z katalogu', price: '12', stock_quantity: 1 }],
    allegroDrafts: [],
  })));
  await page.goto('/admin/allegro/wystawianie/?productId=product-1&storeId=local-store');
  await expect(page.locator('[data-data-skeleton]')).toBeHidden({ timeout: 5000 });
  await expect(page.locator('[data-editor]')).toBeVisible({ timeout: 3000 });
  await expect(page.locator('[data-field=title]')).toHaveValue('Produkt wskazany z katalogu');
});

for (const scenario of ['empty','registry-error','drafts-error']) {
  test(`loading ends without the catalog picker: ${scenario}`, async ({page}) => {
    const errors: string[]=[]; page.on('pageerror',error=>errors.push(error.message));
    // Replace only the dev preview transport; never contact a shop or Allegro.
    await page.route('**/src/lib/local-preview.ts*', route=>route.fulfill({contentType:'application/javascript',body:`
      export async function previewDatabase(){ return Response.json([]); }
      export async function previewRequest(input){
        const path=new URL(input,location.origin).pathname;
        if(path.endsWith('/integrations/stores')) return ${scenario==='registry-error' ? "Response.json({error:'Test registry failure'},{status:403})" : scenario==='empty' ? 'Response.json([])' : "Response.json([{id:'s',external_id:'wp_local',provider:'woocommerce',credentials:{backend_url:location.origin}}])"};
        if(path.endsWith('/products')) return Response.json({products:[{id:'p',name:'Produkt'}],total:1});
        if(path.endsWith('/drafts')) return Response.json({error:'Test drafts failure'},{status:403});
        if(path.endsWith('/templates')) return Response.json({templates:[]});
        return Response.json({connected:false});
      }
    `}));
    await page.goto('/admin/allegro/wystawianie/');
    await expect(page.locator('[data-data-skeleton]')).toBeHidden({timeout:3000});
    await expect(page.locator('[data-feedback]')).toContainText(scenario==='empty' ? 'Dodaj magazyn' : scenario==='registry-error' ? 'Nie udało się potwierdzić' : 'Test drafts failure');
    expect(errors).toEqual([]);
  });
}
