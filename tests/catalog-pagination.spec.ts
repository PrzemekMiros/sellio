import { test, expect } from '@playwright/test';

test('catalog pages, global filters, sorting and lazy product details', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('sellio-local-preview-v2', JSON.stringify({
      store: { id: 'local-store', external_id: 'wp_local', name: 'Test', credentials: { backend_url: location.origin } },
      products: Array.from({ length: 120 }, (_, i) => ({ id: String(i+1), name: `Product ${String(i+1).padStart(3,'0')}`,
        sku: `SKU-${i+1}`, regular_price: String(i+1), stock_quantity: i+1, status: 'publish',
        description: `Full description ${i+1}`, images: [], categories: [{name: i === 119 ? 'Last category' : 'General'}] })),
    }));
  });
  await page.goto('/admin/produkty/lista');
  await page.getByLabel('Filtruj produkty', {exact:true}).fill('SKU-');
  await expect(page.getByRole('navigation', { name: 'Strony produktów' })).toContainText('120 produktów');
  const rows = page.locator('[data-products-table] tbody tr.ant-table-row');
  await expect(rows).toHaveCount(50);
  await expect(page.getByRole('button', {name:'Product 001',exact:true})).toBeEnabled();
  await page.getByRole('button', { name: 'Następna strona' }).click();
  await expect(page.getByRole('button', {name:'Product 051',exact:true})).toBeEnabled();
  await expect(rows).toHaveCount(50);
  await page.getByRole('columnheader', { name: 'Cena' }).click();
  await expect(page.getByRole('button', {name:'Product 001',exact:true})).toBeEnabled();
  await page.getByRole('columnheader', { name: 'Cena' }).click();
  await expect(rows.first()).toContainText('Product 120');
  await page.getByLabel('Filtruj produkty', {exact:true}).fill('SKU-120');
  await expect(rows).toHaveCount(1);
  await expect(page.getByRole('button', {name:'Product 120',exact:true})).toBeEnabled();
  await page.getByRole('button', {name:'Product 120',exact:true}).click();
  await expect(page.locator('[data-product-editor]')).toBeVisible();
  await page.getByRole('tab', {name:'Informacje',exact:true}).click();
  const editor = page.locator('[data-rich-editor="description"] [contenteditable="true"]:visible');
  await expect(editor).toContainText('Full description 120');
  await editor.fill('Updated description 120');
  await page.getByRole('button', {name:'Zapisz',exact:true}).click();
  await page.getByRole('button', {name:'Gotowe',exact:true}).click();
  await page.getByRole('button', {name:'Anuluj',exact:true}).click();
  await expect(page.locator('[data-product-editor]')).not.toBeVisible();
  await page.getByRole('button', {name:'Product 120',exact:true}).click();
  await page.getByRole('tab', {name:'Informacje',exact:true}).click();
  await expect(editor).toContainText('Updated description 120');
});

test('catalog cache coalesces reads, retains registry and invalidates after writes', async ({ page }) => {
  await page.route('**/src/lib/local-preview.ts*', route => route.fulfill({ contentType: 'application/javascript', body: `
    export async function previewRequest(url, init = {}) {
      window.cacheCalls ||= {};
      window.cacheCalls[url] = (window.cacheCalls[url] || 0) + 1;
      return Response.json(url.endsWith('/integrations/stores') ? [] : { products: [], total: 0 });
    }
  ` }));
  await page.goto('/admin/produkty/lista');
  await expect(page.getByLabel('Filtruj produkty', {exact:true})).toBeEnabled();
  const counts = await page.evaluate(async () => {
    const cachePath = '/src/lib/catalog-cache.ts';
    const authPath = '/src/lib/auth.ts';
    const cache = await import(cachePath);
    const auth = await import(authPath);
    cache.invalidateCatalogCache();
    (window as any).cacheCalls = {};
    const url = '/v1/admin/catalog/products?cache-test=1';
    await Promise.all([cache.cachedCatalogJSON(url), cache.cachedCatalogJSON(url)]);
    await cache.cachedCatalogJSON('/v1/admin/integrations/stores');
    await cache.cachedCatalogJSON(url);
    const before = (window as any).cacheCalls[url];
    await auth.authenticatedFetch('/v1/admin/test-product', {method:'PATCH', body:'{}'});
    await cache.cachedCatalogJSON(url);
    return { before, after:(window as any).cacheCalls[url] };
  });
  expect(counts).toEqual({before:1,after:2});
});
