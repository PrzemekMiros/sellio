import { test, expect } from '@playwright/test';

test('production bundle hydrates, authenticates API requests and filters real-shaped data', async ({ page }) => {
  const errors: string[] = [];
  const unexpected: string[] = [];
  const apiCalls: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const user = { id: 'release-user', email: 'release@example.com', aud: 'authenticated', user_metadata: {} };
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = `${Buffer.from('{}').toString('base64url')}.${Buffer.from(JSON.stringify({ exp, sub: user.id })).toString('base64url')}.signature`;
  await page.addInitScript(saved => localStorage.setItem('sellio-auth-session', JSON.stringify(saved)), {
    access_token: token, refresh_token: 'test-refresh', expires_at: exp, expires_in: 3600, token_type: 'bearer', user,
  });
  // Fail closed: no request may reach a real integration or Supabase instance.
  await page.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.hostname === 'sellio-test.supabase.co') {
      if (url.pathname === '/auth/v1/user') return route.fulfill({ json: user });
      if (url.pathname.startsWith('/rest/v1/')) return route.fulfill({ json: [] });
    }
    if (url.pathname.startsWith('/v1/admin/')) {
      apiCalls.push(url.pathname);
      expect(request.headers().authorization).toBe(`Bearer ${token}`);
      if (url.pathname === '/v1/admin/activity' && request.method() === 'POST') return route.fulfill({ json: { ok: true } });
      expect(request.method()).toBe('GET');
      if (url.pathname === '/v1/admin/integrations/stores') return route.fulfill({ json: [
        { id: 'release-store', external_id: 'wp_release', provider: 'woocommerce', name: 'Release store', site_url: 'http://localhost:4325', credentials: { backend_url: 'http://localhost:4325' } },
      ] });
      if (url.pathname === '/v1/admin/catalog/products') {
        expect(JSON.parse(url.searchParams.get('stores') || '[]')).toContain('wp_release');
        const product = { id: '1', store_id: 'wp_release', name: 'Release product', sku: 'RELEASE-1', stock_quantity: 4, status: 'publish' };
        const search = (url.searchParams.get('search') || '').toLowerCase();
        const products = [product].filter(p => (p.name + ' ' + p.sku).toLowerCase().includes(search));
        return route.fulfill({ json: { products, total: products.length, facets: {} } });
      }
      return route.fulfill({ json: [] });
    }
    if (url.origin === 'http://localhost:4325' && request.method() === 'GET') return route.continue();
    unexpected.push(`${request.method()} ${url.origin}${url.pathname}`);
    return route.abort();
  });
  await page.goto('/admin/produkty/lista');
  await expect(page.getByRole('button', { name: 'Release product', exact: true })).toBeVisible();
  await page.getByLabel('Filtruj produkty', { exact: true }).fill('NO-MATCH');
  await expect(page.getByRole('button', { name: 'Release product', exact: true })).toHaveCount(0);
  await page.getByLabel('Filtruj produkty', { exact: true }).fill('RELEASE-1');
  await expect(page.getByRole('button', { name: 'Release product', exact: true })).toBeVisible();
  await page.getByLabel('Zaznacz Release product', { exact: true }).check();
  await expect(page.getByText('1 zaznaczonych', { exact: true })).toBeVisible();
  expect(apiCalls).toContain('/v1/admin/catalog/products');
  expect(errors).toEqual([]);
  expect(unexpected).toEqual([]);
});
