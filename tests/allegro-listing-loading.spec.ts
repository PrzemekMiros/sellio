import { confirmListingSettings } from './allegro-listing-settings';
import { test, expect } from '@playwright/test';

test('demo keeps the catalog loading until the initial bindings resolve', async ({ page }) => {
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/src/lib/local-preview.ts*', async route => {
    await pending;
    await route.continue();
  });
  await page.goto('/demo/allegro/wystawianie', { waitUntil: 'commit' });
  try {
    await expect(page.locator('[data-products-skeleton-row]')).toHaveCount(6);
    await expect(page.locator('[data-empty]')).toBeHidden();
    await expect(page.locator('[data-allegro-table]')).toHaveAttribute('aria-busy', 'true');
    await expect(page.locator('.ant-table-placeholder')).toHaveCount(0);
  } finally {
    release();
  }
  await expect(page.locator('[data-allegro-table]')).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('[data-empty]')).toBeHidden();
  await expect(page.locator('.al-product-title').first()).toBeVisible();
});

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
  await confirmListingSettings(page);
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


test('all warehouses load by default and can be filtered back and forth', async ({ page }) => {
  await page.route('**/src/lib/local-preview.ts*', route => route.fulfill({ contentType: 'application/javascript', body: `
    export async function previewDatabase(){ return Response.json([]); }
    export async function previewRequest(input){
      const path = new URL(input, location.origin).pathname;
      if(path.endsWith('/integrations/stores')) return Response.json([
        {id:'s1',external_id:'one',provider:'woocommerce',name:'Pierwszy',credentials:{backend_url:location.origin}},
        {id:'s2',external_id:'two',provider:'prestashop',name:'Drugi',credentials:{backend_url:location.origin}}
      ]);
      if(path.endsWith('/products')) {
        const first = path.includes('/one/');
        return Response.json({products:[{id:first?'p1':'p2',name:first?'Produkt pierwszy':'Produkt drugi',price:'12',stock_quantity:1}],total:1});
      }
      if(path.endsWith('/drafts')) return Response.json({drafts:[]});
      if(path.endsWith('/templates')) return Response.json({templates:[]});
      return Response.json({connected:false});
    }
  ` }));
  await page.goto('/admin/allegro/wystawianie/');
  const table = page.locator('[data-products]');
  await expect(table).toContainText('Produkt pierwszy');
  await expect(table).toContainText('Produkt drugi');
  await expect(page.locator('[data-products-store]')).toContainText('Wszystkie magazyny');
  await page.locator('[data-products-store]').click();
  await page.locator('.ant-select-item-option').filter({ hasText: 'PrestaShop' }).click();
  await expect(table).toContainText('Produkt drugi');
  await expect(table).not.toContainText('Produkt pierwszy');
  await page.locator('[data-products-store]').click();
  await page.locator('.ant-select-item-option').filter({ hasText: 'Wszystkie magazyny' }).click();
  await expect(table).toContainText('Produkt pierwszy');
  await expect(table).toContainText('Produkt drugi');
});


test('catalog stays within the page after toggling the sidebar', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 950 });
  await page.goto('/admin/allegro/wystawianie/');
  await expect(page.locator('[data-data-skeleton]')).toBeHidden();
  const fitsPage = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  for (const width of [1024, 1440]) {
    await page.setViewportSize({ width, height: 950 });
    for (let cycle = 0; cycle < 2; cycle++) {
      await page.getByRole('button', { name: 'Zwiń menu boczne', exact: true }).click();
      await expect(page.locator('html')).not.toHaveAttribute('data-sidebar-animating');
      await expect.poll(fitsPage).toBe(true);
      await page.getByRole('button', { name: 'Rozwiń menu boczne', exact: true }).click();
      await expect(page.locator('html')).not.toHaveAttribute('data-sidebar-animating');
      await expect.poll(fitsPage).toBe(true);
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(fitsPage).toBe(true);
  const content = page.locator('[data-allegro-table] .ant-table-content');
  expect(await content.evaluate(node => node.scrollWidth > node.clientWidth)).toBe(true);
  await content.evaluate(node => { node.scrollLeft = node.scrollWidth; });
  expect(await content.evaluate(node => node.scrollLeft)).toBeGreaterThan(0);
});
