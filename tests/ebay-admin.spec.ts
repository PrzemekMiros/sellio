import { test, expect } from '@playwright/test';

test('admin uses server drafts and real API rows, without demo storage', async ({ page }) => {
  let draft: any;
  await page.route('**/src/lib/auth.ts*', async route => {
    const response = await route.fetch();
    const source = await response.text();
    const body = source.replace(/(async function authenticatedFetch\([^)]*\)\s*\{)/, '$1 if (url.startsWith("/v1/admin/")) return fetch(url, init);');
    expect(body).not.toBe(source);
    await route.fulfill({ response, body });
  });
  await page.route('**/v1/admin/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let data: unknown;
    if (path.endsWith('/integrations/stores')) data = [{ id: 'warehouse', external_id: 'store', name: 'Warehouse', provider: 'woocommerce' }];
    else if (path.endsWith('/products')) data = { total: 1, products: [{ id: 1, name: 'Server product', sku: 'SKU', price: 42, stock_quantity: 3 }] };
    else if (path.endsWith('/drafts')) {
      if (route.request().method() === 'PUT') { draft = route.request().postDataJSON(); data = { draft }; }
      else data = { drafts: draft ? [draft] : [] };
    } else if (path.endsWith('/offers')) data = { offers: [{ id: 'remote', name: 'Remote offer', sku: 'REMOTE', price: 12, currency: 'EUR', quantity: 1, status: 'active', remote: true }], total: 1, nextOffset: 1, environment: 'sandbox' };
    else return route.fulfill({ status: 404, json: { error: 'Unexpected endpoint' } });
    await route.fulfill({ json: data });
  });
  await page.goto('/admin/ebay/wystawianie');
  await page.getByRole('button', { name: 'Formularz wystawiania' }).click();
  await expect(page.getByRole('button', { name: 'Wystaw oferty', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Zapisz szkice', exact: true }).click();
  await expect(page.getByText('Szkic zapisany na serwerze.', { exact: true })).toBeVisible();
  expect(draft.id).toBe('warehouse:1');
  await page.goto('/admin/ebay/oferty');
  await expect(page.locator('.ant-table-tbody')).toContainText('Server product');
  await expect(page.locator('.ant-table-tbody')).toContainText('Remote offer');
  await expect(page.locator('.ant-table-tbody')).toContainText('EUR');
  await page.reload();
  await expect(page.locator('.ant-table-tbody')).toContainText('Server product');
  expect(await page.evaluate(() => localStorage.getItem('sellnexo:demo:ebay:v1'))).toBeNull();
});
