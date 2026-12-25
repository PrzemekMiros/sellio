import { test, expect } from '@playwright/test';

for (const mode of ['visual', 'html'] as const) {
  test(`product description saves and survives reload in ${mode} mode`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/src/lib/local-preview.ts*', route => route.fulfill({
      contentType: 'application/javascript',
      body: `
        const initial = {id:'19205960366',store_id:'store_test',name:'Produkt testowy',sku:'TEST',status:'publish',description:'<p>Opis produktu. Gwarancja: 24 miesiące.</p>'};
        export async function previewRequest(url, init = {}) {
          const path = String(url);
          if (path.endsWith('/integrations/stores')) return Response.json([
            {id:'store',external_id:'store_test',provider:'woocommerce',name:'Test',site_url:location.origin}
          ]);
          const product = JSON.parse(sessionStorage.getItem('saved-test-product') || 'null') || initial;
          if (init.method === 'PATCH') {
            const payload = JSON.parse(init.body);
            window.productSaveCalls ||= [];
            window.productSaveCalls.push({path, payload});
            const saved = {...product, ...payload};
            sessionStorage.setItem('saved-test-product', JSON.stringify(saved));
            return Response.json({product:saved});
          }
          if (path.endsWith('/products/19205960366')) return Response.json({product});
          if (path.includes('/products')) return Response.json({products:[product],total:1});
          return Response.json([]);
        }
      `,
    }));
    await page.goto('/admin/produkty/lista');
    await page.getByRole('button', { name: 'Produkt testowy', exact: true }).click();
    await page.getByRole('tab', { name: 'Informacje', exact: true }).click();
    const description = page.locator('[data-rich-editor="description"]');
    if (mode === 'html') {
      await description.getByRole('button', { name: 'HTML', exact: true }).click();
      await description.locator('textarea').fill('<p>Poprawiony opis produktu.</p>');
    } else {
      await description.getByRole('textbox').fill('Poprawiony opis produktu.');
    }
    await page.getByRole('button', { name: 'Zapisz', exact: true }).click();
    await page.getByRole('button', { name: 'Gotowe', exact: true }).click();
    await expect(page.locator('[data-product-editor]')).toBeVisible();
    await expect(page.locator('[data-products-feedback]')).toHaveText('Zmiany w produkcie zostały zapisane.');
    const calls = await page.evaluate(() => (window as any).productSaveCalls);
    expect(calls).toHaveLength(1);
    expect(calls[0].path).toContain('/wordpress/stores/store_test/products/19205960366');
    expect(calls[0].payload.description).toContain('Poprawiony opis produktu.');
    expect(calls[0].payload.description).not.toContain('Gwarancja');
    await page.reload();
    await page.getByRole('button', { name: 'Produkt testowy', exact: true }).click();
    await page.getByRole('tab', { name: 'Informacje', exact: true }).click();
    await expect(description.getByRole('textbox')).toHaveText('Poprawiony opis produktu.');
    await page.getByRole('button', { name: 'Anuluj', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Poprzednia strona' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Następna strona' })).toBeDisabled();
    expect(errors).toEqual([]);
  });
}
