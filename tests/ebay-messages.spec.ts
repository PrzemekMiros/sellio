import { test, expect } from '@playwright/test';

test('live eBay inbox reads and replies, preserves failed drafts, prevents duplicate clicks and fits mobile', async ({ page }) => {
  const user = { id: 'fixture-owner', email: 'fixture@example.com', aud: 'authenticated', user_metadata: {} };
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = `${Buffer.from('{}').toString('base64url')}.${Buffer.from(JSON.stringify({ exp, sub: user.id })).toString('base64url')}.signature`;
  await page.addInitScript(saved => localStorage.setItem('sellio-auth-session', JSON.stringify(saved)), { access_token: token, refresh_token: 'fixture', expires_at: exp, expires_in: 3600, token_type: 'bearer', user });
  const errors: string[] = [], offsets: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  let denied = false;
  let sendFailure = true;
  const sent: unknown[] = [];
  const account = { id: 'seller', username: 'test-shop' };
  const message = { id: 'm1', text: '<img src=x onerror=alert(1)> Pytanie klienta', sender: 'buyer', recipient: 'test-shop', createdAt: '2026-12-20T12:00:00Z', read: false, attachments: [] };
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.hostname === 'sellio-test.supabase.co') return route.fulfill({ json: url.pathname === '/auth/v1/user' ? user : [] });
    if (url.pathname === '/v1/admin/ebay/messages') {
      if (request.method() === 'POST') {
        expect(request.headers().authorization).toBe(`Bearer ${token}`);
        sent.push(request.postDataJSON());
        await new Promise(resolve => setTimeout(resolve, 300));
        return route.fulfill(sendFailure ? { status: 429, json: { error: 'Limit zapytań eBay został osiągnięty.' } } : { status: 201, json: { messageId: 'sent-1' } });
      }
      expect(request.method()).toBe('GET'); expect(request.headers().authorization).toBe(`Bearer ${token}`);
      if (denied) return route.fulfill({ status: 403, json: { error: 'eBay odmówił dostępu do wiadomości.' } });
      const offset = Number(url.searchParams.get('offset'));
      if (url.searchParams.has('conversationId')) {
        return route.fulfill({ json: { account, total: 26, offset, title: 'Zapytanie o dostawę', messages: [{ ...message, id: `m-${offset}`, text: offset ? 'Kolejna strona wiadomości' : message.text }] } });
      }
      offsets.push(String(offset));
      return route.fulfill({ json: { account, total: 26, offset, conversations: [{ id: `c-${offset}`, title: offset ? 'Druga strona rozmów' : 'Zapytanie o dostawę', unread: 1, latest: message }] } });
    }
    if (url.pathname.startsWith('/v1/admin/')) return route.fulfill({ json: [] });
    if (url.origin === 'http://localhost:4326' && request.method() === 'GET') return route.continue();
    return route.abort();
  });
  await page.goto('/admin/wiadomosci/ebay');
  const inbox = page.getByRole('region', { name: 'Wiadomości eBay', exact: true });
  const toolbar = page.locator('.am-channel-toolbar');
  await expect(toolbar.getByRole('button', { name: 'Nowa wiadomość' })).toBeDisabled();
  await expect(page.getByRole('combobox', { name: 'Status rozmów eBay' })).toHaveCount(0);
  await expect(toolbar.getByRole('button', { name: 'Poprzednia rozmowa' })).toBeDisabled();
  await expect(page.getByText('Przykładowe rozmowy. Odpowiedzi nie są wysyłane do klientów.')).toHaveCount(0);
  await toolbar.getByRole('button', { name: 'Wybierz rozmowę', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Wybierz rozmowę eBay' });
  await drawer.getByRole('button', { name: 'Zapytanie o dostawę', exact: true }).click();
  await expect(drawer).toBeHidden();
  await expect(inbox.getByText(message.text, { exact: true }).last()).toBeVisible();
  expect(await inbox.locator('img[src="x"]').count()).toBe(0);
  const reply = inbox.getByLabel('Odpowiedź w rozmowie:', { exact: false });
  const send = inbox.getByRole('button', { name: 'Wyślij odpowiedź' });
  await expect(send).toBeDisabled();
  await reply.fill('Dzień dobry, przesyłka jest w drodze.');
  await send.click();
  await expect(inbox.getByRole('alert')).toContainText('Limit zapytań');
  await expect(reply).toHaveValue('Dzień dobry, przesyłka jest w drodze.');
  sendFailure = false;
  await send.dblclick();
  await expect(inbox.getByRole('alert')).toContainText('Odpowiedź została wysłana');
  await expect(reply).toHaveValue('');
  expect(sent).toEqual(Array(2).fill({ conversationId: 'c-0', text: 'Dzień dobry, przesyłka jest w drodze.' }));
  await inbox.locator('.ant-pagination-next').last().click();
  await expect(inbox.getByText('Kolejna strona wiadomości')).toBeVisible();
  await toolbar.getByRole('button', { name: 'Następna rozmowa', exact: true }).click();
  await expect(inbox.getByText('Druga strona rozmów', { exact: true })).toBeVisible();
  await expect(toolbar.getByRole('button', { name: 'Następna rozmowa', exact: true })).toBeDisabled();
  await toolbar.getByRole('button', { name: 'Poprzednia rozmowa', exact: true }).click();
  await expect(inbox.getByText('Zapytanie o dostawę', { exact: true })).toBeVisible();
  expect(offsets).toContain('25');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  denied = true;
  await toolbar.getByRole('button', { name: 'Odśwież rozmowę' }).click();
  await expect(inbox.getByRole('alert')).toContainText('eBay odmówił dostępu');
  await toolbar.getByRole('button', { name: 'Wybierz rozmowę', exact: true }).click();
  await expect(drawer.getByText('Lista rozmów jest niedostępna.')).toBeVisible();
  expect(errors).toEqual([]);
});
