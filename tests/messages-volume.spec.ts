import { test, expect } from '@playwright/test';

test('Allegro automatically loads all conversations and history, searches beyond 20 and preserves drafts on page failures', async ({ page }) => {
  const user = { id: 'fixture-owner', email: 'fixture@example.com', aud: 'authenticated', user_metadata: {} };
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = `${Buffer.from('{}').toString('base64url')}.${Buffer.from(JSON.stringify({ exp, sub: user.id })).toString('base64url')}.signature`;
  await page.addInitScript(saved => localStorage.setItem('sellio-auth-session', JSON.stringify(saved)), { access_token: token, refresh_token: 'fixture', expires_at: exp, expires_in: 3600, token_type: 'bearer', user });
  const threads = Array.from({ length: 65 }, (_, i) => ({ id: `t${i + 1}`, interlocutor: { login: `klient_${String(i + 1).padStart(3, '0')}` }, read: false }));
  const offsets: Record<string, number[]> = {};
  const errors: string[] = [];
  let failHistory = true;
  let failList = false;
  let releaseRemaining!: () => void;
  const remaining = new Promise<void>(resolve => { releaseRemaining = resolve; });
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.hostname === 'sellio-test.supabase.co') return route.fulfill({ json: url.pathname === '/auth/v1/user' ? user : [] });
    if (url.pathname.includes('/allegro/messaging/threads')) {
      expect(request.headers().authorization).toBe(`Bearer ${token}`);
      const offset = Number(url.searchParams.get('offset'));
      const id = url.pathname.match(/threads\/(t\d+)\/messages/)?.[1];
      if (id && url.searchParams.get('limit') === '1') return route.fulfill({ json: { messages: [{ id: `${id}-latest`, text: 'Pytanie', createdAt: '2026-12-21T12:00:00Z', author: { login: threads.find(thread => thread.id === id)!.interlocutor.login } }] } });
      (offsets[id || 'threads'] ||= []).push(offset);
      if (!id) {
        if (offset === 20) await remaining;
        if (offset === 20 && failList) return route.fulfill({ status: 503, json: { error: 'Błąd pobierania kolejnej partii.' } });
        return route.fulfill({ json: { threads: threads.slice(offset, offset + 20) } });
      }
      if (id === 't65' && offset === 20 && failHistory) { failHistory = false; return route.fulfill({ status: 503, json: { error: 'Nie udało się odczytać całej historii.' } }); }
      const messages = Array.from({ length: 65 }, (_, i) => ({ id: `${id}-m${65 - i}`, text: `Wiadomość ${65 - i}: szczegóły zamówienia.`, createdAt: new Date(Date.UTC(2026, 11, 18, 12, 65 - i)).toISOString(), author: { login: threads.find(thread => thread.id === id)!.interlocutor.login } }));
      return route.fulfill({ json: { messages: messages.slice(offset, offset + 20) } });
    }
    if (url.pathname.endsWith('/messaging-context')) return route.fulfill({ json: { products: [], orders: [], warnings: [], nextOffset: null, scope: 'No purchases in this fixture.' } });
    if (url.pathname === '/v1/admin/ai/message-translations') {
      expect(request.headers().authorization).toBe(`Bearer ${token}`);
      return route.fulfill({ json: { text: request.postDataJSON().text, sourceLanguage: 'pl' } });
    }
    if (url.pathname.startsWith('/v1/admin/')) return route.fulfill({ json: [] });
    if (url.origin === 'http://localhost:4326' && request.method() === 'GET') return route.continue();
    return route.abort();
  });
  await page.goto('/admin/wiadomosci/allegro');
  await expect(page.getByLabel('Odpowiedź do klient_001')).toBeVisible();
  await expect(page.locator('.am-message')).toHaveCount(65);
  await expect(page.locator('.am-channel-toolbar').getByRole('status', { name: 'Allegro: pobrano 20 rozmów. Pobieranie pozostałych w tle.' })).toBeVisible();
  expect(offsets.threads).toEqual([0, 20]);
  expect(offsets.t1).toEqual([0, 20, 40, 60]);
  await expect(page.getByRole('button', { name: 'Wczytaj starsze wiadomości' })).toHaveCount(0);
  await page.locator('#am-reply').fill('Niedokończona odpowiedź');
  await expect(page.getByRole('button', { name: 'Wyślij odpowiedź', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Wybierz rozmowę', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Rozmowy', exact: true });
  await expect(drawer.locator('.am-thread')).toHaveCount(20);
  releaseRemaining();
  await expect(drawer.locator('.am-thread')).toHaveCount(65);
  expect(offsets.threads).toEqual([0, 20, 40, 60]);
  await expect(page.locator('#am-reply')).toHaveValue('Niedokończona odpowiedź');
  await expect(drawer.getByRole('navigation', { name: 'Strony rozmów' })).toHaveCount(0);
  await expect(drawer.getByRole('radio', { name: 'Szkice', exact: true })).toHaveCount(0);
  await drawer.getByText('Odpowiedz', { exact: true }).click();
  await expect(drawer.locator('.am-thread')).toHaveCount(65);
  await expect(drawer.getByRole('button', { name: /klient_001/ })).toContainText('Szkic odpowiedzi');
  await expect(drawer.getByText('Szkic odpowiedzi', { exact: true })).toHaveCount(1);
  await drawer.locator('.ant-segmented-item-label').filter({ hasText: 'Wszystkie' }).click();
  await drawer.getByRole('textbox', { name: 'Szukaj rozmówcy', exact: true }).fill('klient_065');
  await expect(drawer.locator('.am-thread')).toHaveCount(1);
  await drawer.getByRole('button', { name: /klient_065/ }).click();
  await expect(drawer.getByRole('alert')).toContainText('Nie udało się odczytać całej historii.');
  await expect(page.locator('#am-reply')).toHaveValue('Niedokończona odpowiedź');
  await expect(page.locator('.am-message')).toHaveCount(65);
  await drawer.getByRole('button', { name: /klient_065/ }).click();
  await expect(drawer).toBeHidden();
  await expect(page.getByLabel('Odpowiedź do klient_065')).toBeVisible();
  await expect(page.locator('.am-message')).toHaveCount(65);
  expect(offsets.t65).toEqual([0, 20, 0, 20, 40, 60]);
  await page.getByRole('button', { name: 'Wybierz rozmowę', exact: true }).click();
  await drawer.getByRole('textbox', { name: 'Szukaj rozmówcy', exact: true }).fill('klient_001');
  await drawer.getByRole('button', { name: /klient_001/ }).click();
  await expect(page.locator('#am-reply')).toHaveValue('Niedokończona odpowiedź');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.getByRole('button', { name: 'Wybierz rozmowę', exact: true }).click();
  failList = true;
  await drawer.getByRole('button', { name: 'Odśwież listę rozmów' }).click();
  await expect(drawer.getByRole('alert')).toContainText('Nie pobrano wszystkich rozmów.');
  await expect(page.locator('#am-reply')).toHaveValue('Niedokończona odpowiedź');
  failList = false;
  await drawer.getByRole('button', { name: 'Odśwież listę rozmów' }).click();
  await drawer.getByRole('textbox', { name: 'Szukaj rozmówcy', exact: true }).fill('');
  await expect(drawer.locator('.am-thread')).toHaveCount(65);
  await expect(drawer.getByRole('alert')).toHaveCount(0);
  expect(errors).toEqual([]);
});
