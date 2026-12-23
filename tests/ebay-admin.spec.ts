import { test, expect } from '@playwright/test';

test('offers remain searchable while drafts and Inventory are still loading', async ({ page }) => {
  let showListings!: () => void;
  const listings = new Promise<void>(resolve => { showListings = resolve; });
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/src/lib/auth.ts*', async route => {
    const response = await route.fetch();
    const source = await response.text();
    await route.fulfill({ response, body: source.replace(/(async function authenticatedFetch\([^)]*\)\s*\{)/, '$1 if (url.startsWith("/v1/admin/")) return fetch(url, init);') });
  });
  await page.route('**/v1/admin/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/drafts')) {
      await pending;
      return route.fulfill({ status: 502, json: { error: 'Drafts unavailable' } });
    }
    if (url.pathname.endsWith('/offers')) {
      if (url.searchParams.get('source') === 'inventory') {
        await pending;
        return route.fulfill({ status: 502, json: { error: 'Inventory unavailable' } });
      }
      await listings;
      return route.fulfill({ json: { offers: [{ id: 'listing:1', listingId: '1', name: 'Fast auction', sku: 'FAST', price: 10, currency: 'EUR', quantity: 1, status: 'active', remote: true }], total: 1, nextOffset: 200, environment: 'production' } });
    }
    return route.fulfill({ status: 404, json: {} });
  });
  try {
    await page.goto('/admin/ebay/oferty');
    const table = page.locator('[data-offers-table]');
    await expect(table).toHaveAttribute('aria-busy', 'true');
    await expect(table.locator('[data-offers-skeleton-row]')).toHaveCount(6);
    await expect(table.locator('.offers-skeleton-image').first()).toHaveCSS('height', '44px');
    await expect(table.locator('.ant-spin-spinning, .ant-empty')).toHaveCount(0);
    showListings();
    await expect(page.locator('.breadcrumbs')).toContainText('eBay');
    await expect(page.getByText('Fast auction', { exact: true })).toBeVisible();
    await expect(page.getByText(/Pobieranie ofert eBay/)).toHaveCount(0);
    await expect(table).toHaveAttribute('aria-busy', 'false');
    await expect(table.locator('.offers-skeleton')).toHaveCount(0);
    await page.getByRole('textbox', { name: 'Szukaj po nazwie lub SKU' }).fill('FAST');
    await expect(page.getByText('Fast auction', { exact: true })).toBeVisible();
    release();
    await expect(page.getByText(/Lista ofert jest niepełna/)).toBeVisible();
    await expect(page.getByText(/Szkice: Drafts unavailable/)).toBeVisible();
    await expect(page.getByText(/Pobieranie ofert eBay/)).toHaveCount(0);
    await expect(page.getByText('Fast auction', { exact: true })).toBeVisible();
  } finally { showListings(); release(); }
});

test('admin uses server drafts and real API rows, without demo storage', async ({ page }) => {
  let draft: any;
  let tradingFails = false;
  const offerReads: string[] = [];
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
    } else if (path.endsWith('/offers')) {
      expect(route.request().method()).toBe('GET');
      const query = new URL(route.request().url()).searchParams;
      offerReads.push(query.toString());
      if (query.get('source') === 'listings') {
        if (tradingFails) return route.fulfill({ status: 502, json: { error: 'Trading unavailable' } });
        const second = query.get('offset') === '200';
        data = { offers: [{ id: second ? 'listing:456' : 'listing:123', listingId: second ? '456' : '123', name: second ? 'Base.com auction' : 'Remote offer', sku: 'REMOTE', price: 12, currency: 'EUR', quantity: 1, status: 'active', remote: true }], total: 201, nextOffset: second ? 400 : 200, environment: 'sandbox' };
      } else data = { offers: [{ id: 'remote', listingId: '123', name: 'Remote offer', sku: 'REMOTE', price: 12, currency: 'EUR', quantity: 1, status: 'active', remote: true }], total: 1, nextOffset: 1, environment: 'sandbox' };
    }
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
  await expect(page.getByText('Base.com auction', { exact: true })).toBeVisible();
  await expect(page.getByText('Remote offer', { exact: true })).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Remote offer', exact: true })).toHaveAttribute('href', 'https://www.sandbox.ebay.com/itm/123');
  await expect(page.getByRole('link', { name: 'Remote offer', exact: true })).toHaveAttribute('target', '_blank');
  await expect(page.getByRole('button', { name: 'Remote offer', exact: true })).toHaveCount(0);
  await expect(page.getByText('Edycja opublikowanych ofert eBay nie jest jeszcze dostępna.')).toHaveCount(0);
  expect(offerReads).toContain('source=listings&offset=200');
  await expect(page.getByText(/działa także przy wyłączonej synchronizacji/)).toBeVisible();
  await page.reload();
  await expect(page.locator('.ant-table-tbody')).toContainText('Server product');
  expect(await page.evaluate(() => localStorage.getItem('sellnexo:demo:ebay:v1'))).toBeNull();
  tradingFails = true;
  await page.reload();
  await expect(page.getByText(/Lista ofert jest niepełna/)).toBeVisible();
  await expect(page.getByText('Remote offer', { exact: true })).toBeVisible();
  await expect(page.getByText('Server product', { exact: true })).toBeVisible();
  tradingFails = false;
  await page.getByRole('button', { name: 'Spróbuj ponownie' }).click();
  await expect(page.getByText('Base.com auction', { exact: true })).toBeVisible();
  await expect(page.getByText(/Lista ofert jest niepełna/)).toHaveCount(0);
});
