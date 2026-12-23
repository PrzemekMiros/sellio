import { test, expect } from '@playwright/test';

test('local eBay demo sends conversation metadata when drafting with AI', async ({ page }) => {
  let draftRequest: any;
  await page.route('**/__local/ai/message-replies', async route => {
    draftRequest = route.request().postDataJSON();
    await route.fulfill({ json: { reply: 'Przykładowy produkt: zamówienie jest zrealizowane.' } });
  });
  await page.goto('/demo/wiadomosci/ebay');
  const context = page.getByRole('region', { name: 'Zamówienia i produkty rozmówcy' });
  await context.getByRole('button', { name: /Zamówienia i produkty/ }).click();
  await expect(context.getByText('Przykładowy produkt', { exact: true })).toBeVisible();
  await expect(context.getByText('Zrealizowane', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Napisz z AI', exact: true }).click();
  await expect(page.locator('.am-composer textarea').first()).toHaveValue('Przykładowy produkt: zamówienie jest zrealizowane.');
  expect(draftRequest.marketplace).toBe('ebay');
  expect(draftRequest.threadId).toBeTruthy();
  expect(draftRequest.conversationOffset).toBe(0);
  expect(draftRequest.orderContext).toBeUndefined();
});

for (const marketplace of ['allegro', 'ebay']) test(`${marketplace}: shows purchase context, pagination, errors and clears another buyer on navigation`, async ({ page }, testInfo) => {
  const user = { id: 'fixture-owner', email: 'fixture@example.com', aud: 'authenticated', user_metadata: {} };
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = `${Buffer.from('{}').toString('base64url')}.${Buffer.from(JSON.stringify({ exp, sub: user.id })).toString('base64url')}.signature`;
  await page.addInitScript(saved => localStorage.setItem('sellio-auth-session', JSON.stringify(saved)), { access_token: token, refresh_token: 'fixture', expires_at: exp, expires_in: 3600, token_type: 'bearer', user });
  let fail = true;
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  const account = { id: 'seller', username: 'shop' };
  const message = { id: 'm1', text: 'Pytanie o zamówienie', sender: 'buyer', recipient: 'shop', createdAt: '2026-12-20T12:00:00Z', read: false, attachments: [] };
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.hostname === 'sellio-test.supabase.co') return route.fulfill({ json: url.pathname === '/auth/v1/user' ? user : [] });
    if (url.pathname.endsWith('/messaging-context')) {
      expect(request.method()).toBe('GET');
      if (fail) return route.fulfill({ status: 503, json: { error: 'Chwilowy błąd zamówień' } });
      const empty = url.searchParams.get('threadId') === 'c2';
      const next = Number(url.searchParams.get('offset')) > 0;
      return route.fulfill({ json: { products: empty || next ? [] : [{ id: '123', name: 'Produkt z pytania' }],
        orders: empty ? [] : [{ id: next ? 'ORDER-2' : 'ORDER-1', related: marketplace === 'allegro', status: 'SENT', total: '120.00', currency: 'PLN', products: [{ id: '123', name: next ? 'Drugi zakup' : 'Kupiony produkt', quantity: 2, sku: 'SKU-01' }] }],
        warnings: [], scope: 'Zamówienia kupującego.', nextOffset: empty || next ? null : 200 } });
    }
    if (url.pathname === '/v1/admin/ebay/messages') {
      if (url.searchParams.has('conversationId')) return route.fulfill({ json: { account, total: 1, messages: [message], offset: 0 } });
      return route.fulfill({ json: { account, total: 2, offset: 0, conversations: ['c1', 'c2'].map((id, i) => ({ id, unread: 1, title: '', latest: { ...message, sender: i ? 'other-buyer' : 'buyer' } })) } });
    }
    if (url.pathname === '/v1/admin/allegro/messaging/threads') return route.fulfill({ json: { threads: ['c1', 'c2'].map((id, i) => ({ id, read: false, interlocutor: { login: i ? 'other-buyer' : 'buyer' } })) } });
    if (/\/messaging\/threads\/c[12]\/messages$/.test(url.pathname)) return route.fulfill({ json: { messages: [{ ...message, author: { login: 'buyer' } }] } });
    if (url.pathname === '/v1/admin/ai/message-translations') return route.fulfill({ json: { text: request.postDataJSON().text, sourceLanguage: 'pl' } });
    if (url.pathname.startsWith('/v1/admin/')) return route.fulfill({ json: [] });
    if (url.origin === 'http://localhost:4326' && request.method() === 'GET') return route.continue();
    return route.abort();
  });
  await page.goto(`/admin/wiadomosci/${marketplace}`);
  const context = page.getByRole('region', { name: 'Zamówienia i produkty rozmówcy' });
  const contextToggle = context.getByRole('button', { name: /Zamówienia i produkty/ });
  await expect(contextToggle).toHaveAttribute('aria-expanded', 'false');
  await contextToggle.click();
  await expect(contextToggle).toHaveAttribute('aria-expanded', 'true');
  await expect(context.getByText('Chwilowy błąd zamówień')).toBeVisible();
  await expect(page.getByLabel('Odpowiedź do buyer', { exact: false })).toBeEnabled();
  fail = false;
  await context.getByRole('button', { name: 'Ponów', exact: true }).click();
  await expect(context.getByText('Kupiony produkt', { exact: true })).toBeVisible();
  await expect(context).toContainText('2 szt.');
  await expect(context).toContainText('SKU-01');
  await expect(context.getByText('Z rozmowy', { exact: true })).toHaveCount(marketplace === 'allegro' ? 1 : 0);
  await context.getByRole('button', { name: marketplace === 'ebay' ? 'Przeszukaj kolejne zamówienia' : 'Wczytaj kolejne zamówienia' }).click();
  await expect(context.getByText('Drugi zakup')).toBeVisible();
  await expect(context.getByText('Kupiony produkt')).toHaveCount(1);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    if (width < 700) await expect(page.locator('#sidebar')).not.toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`${marketplace}-${width}.png`), fullPage: true });
    await page.getByRole('button', { name: 'Wybierz rozmowę', exact: true }).click();
    const drawer = page.getByRole('dialog', { name: 'Rozmowy', exact: true });
    await expect(drawer).toBeVisible();
    await expect(drawer.locator('.am-thread').first()).toBeInViewport();
    await drawer.screenshot({ path: testInfo.outputPath(`${marketplace}-labels-${width}.png`), animations: 'disabled' });
    await page.keyboard.press('Escape');
    await expect(drawer).not.toBeVisible();
  }
  await page.locator('.am-channel-toolbar').getByRole('button', { name: 'Następna rozmowa' }).click();
  await expect(contextToggle).toHaveAttribute('aria-expanded', 'false');
  await contextToggle.click();
  await expect(context).toContainText('Brak zamówień rozmówcy');
  await expect(context.getByText('Kupiony produkt')).toHaveCount(0);
  await expect(context.getByText('Produkt z pytania')).toHaveCount(0);
  expect(errors).toEqual([]);
});
