import { test, expect } from '@playwright/test';

test('bulk AI saves selected descriptions, isolates stores and continues after errors', async ({ page }) => {
  await page.route('**/src/lib/local-preview.ts*', route => route.fulfill({ contentType: 'application/javascript', body: `
    export async function previewRequest(url, init = {}) {
      const path = String(url); window.bulkCalls ||= [];
      if (path.endsWith('/integrations/stores')) return Response.json([
        {id:'a',external_id:'store_a',provider:'woocommerce',name:'A',site_url:location.origin},
        {id:'b',external_id:'store_b',provider:'woocommerce',name:'B',site_url:location.origin}
      ]);
      if (path.endsWith('/ai/settings')) return Response.json({configured:true,serverReady:true,model:'test',prompt:'Domyślny prompt'});
      if (path.endsWith('/ai/product-descriptions')) {
        const data = JSON.parse(init.body); window.bulkCalls.push(['generate', data.product.name, data.prompt]);
        if (data.product.name === 'Błąd') return Response.json({error:'Testowy błąd AI'}, {status:502});
        return Response.json({description:'<p>Nowy opis</p>',shortDescription:'<p>Krótki opis</p>'});
      }
      if (init.method === 'PATCH') { window.bulkCalls.push(['save', path, JSON.parse(init.body)]); return Response.json({product:{}}); }
      if (path.includes('/products')) return Response.json({products: path.includes('store_a') ? [
        {id:'1',name:'Produkt A',sku:'A',description:'Stary opis'}, {id:'2',name:'Błąd'}, {id:'3',name:'Produkt C'}
      ] : [{id:'1',name:'Produkt B'}], total:path.includes('store_a') ? 3 : 1});
      return Response.json([]);
    }
  ` }));
  await page.goto('/admin/produkty/lista');
  await page.getByLabel('Zaznacz Produkt A', { exact: true }).check();
  await page.getByLabel('Zaznacz Błąd', { exact: true }).check();
  await page.getByLabel('Zaznacz Produkt C', { exact: true }).check();
  await expect(page.getByLabel('Zaznacz Produkt B', { exact: true })).not.toBeChecked();
  await page.getByRole('button', { name: 'Akcje', exact: false }).filter({ hasText: 'Akcje' }).first().click();
  await page.getByRole('button', { name: 'Generuj opisy z AI', exact: true }).click();
  await expect(page.locator('[data-bulk-ai-start]')).toBeEnabled();
  await expect(page.getByLabel('Prompt dla zaznaczonych produktów')).toHaveValue('Domyślny prompt');
  await page.getByLabel('Prompt dla zaznaczonych produktów').fill('Pisz krótko i konkretnie.');
  await page.screenshot({ path: 'artifacts/bulk-ai-desktop.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'artifacts/bulk-ai-mobile.png' });
  await expect(page.locator('[data-bulk-ai-start]')).toBeInViewport();
  await page.locator('[data-bulk-ai-start]').click();
  await expect(page.locator('[data-bulk-ai-status]')).toContainText('Zapisano: 2, błędy: 1');
  const calls = await page.evaluate(() => (window as any).bulkCalls);
  expect(calls.filter((item: any[]) => item[0] === 'generate').map((item: any[]) => item[1])).toEqual(['Produkt A', 'Błąd', 'Produkt C']);
  expect(calls.filter((item: any[]) => item[0] === 'generate').every((item: any[]) => item[2] === 'Pisz krótko i konkretnie.')).toBe(true);
  await expect(page.locator('[data-bulk-ai-count]')).toHaveText('3 / 3');
  const saves = calls.filter((item: any[]) => item[0] === 'save');
  expect(saves).toHaveLength(2);
  for (const call of saves) {
    expect(call[1]).toContain('/store_a/');
    expect(call[2]).toEqual({description:'<p>Nowy opis</p>',short_description:'<p>Krótki opis</p>'});
  }
});
