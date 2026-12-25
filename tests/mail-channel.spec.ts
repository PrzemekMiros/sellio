import { test, expect } from '@playwright/test';

test('demo mailbox persists, reads and replies locally on mobile', async ({ page }) => {
  const calls: string[] = [];
  page.on('request', req => { if (req.url().includes('/v1/admin/mailbox')) calls.push(req.url()); });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/demo/wiadomosci/ebay');
  await expect(page.getByRole('tab', { name: /eBay \d+/ })).toBeVisible();
  await page.getByRole('tab', { name: 'E-mail' }).click();
  await expect(page).toHaveURL(/wiadomosci\/email/);
  await expect(page.getByRole('tab', { name: 'E-mail 2' })).toBeVisible();
  await page.getByRole('link', { name: 'Ustawienia skrzynki' }).click();
  const panel = page.locator('#skrzynka');
  await expect(panel.locator('input[type=password]')).toHaveCount(0);
  await panel.getByLabel('Adres e-mail skrzynki').fill('demo@example.invalid');
  await panel.getByText('Zapisz skrzynkę demo').click();
  await expect(panel.getByText('Zapisano skrzynkę demo.')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.reload();
  await expect(panel.getByLabel('Adres e-mail skrzynki')).toHaveValue('demo@example.invalid');
  await panel.getByText('Otwórz skrzynkę').click();
  await expect(page.locator('.am-reader:visible .am-history')).toContainText('Termin dostawy zamówienia #1024');
  await page.getByRole('button', { name: 'Wstaw', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Sprawdzenie informacji/ }).click();
  await expect(page.locator('#email-reply')).not.toHaveValue('');
  await page.getByRole('button', { name: 'Napisz z AI' }).click();
  await expect(page.locator('#email-reply')).toHaveValue(/Sprawdzę szczegóły/);
  await page.getByLabel('Treść odpowiedzi').fill('Przykładowa odpowiedź');
  await page.getByRole('button', { name: 'Dodaj odpowiedź w demo' }).click();
  await expect(page.getByText(/Odpowiedź dodana/)).toBeVisible();
  await expect(page.locator('.am-history:visible')).toContainText('Odpowiedziano');
  await page.reload();
  await expect(page.locator('.am-history:visible')).toContainText('Odpowiedziano');
  await page.getByRole('button', { name: 'Wybierz rozmowę' }).click();
  const drawer = page.getByRole('dialog', { name: 'Rozmowy' });
  await expect(drawer.locator('[data-status="replied"]')).toHaveCount(1);
  await drawer.getByText('Odpowiedz', { exact: true }).click();
  await expect(drawer.locator('.am-thread')).toHaveCount(1);
  await expect(drawer.locator('.am-thread')).toContainText('marek@example.invalid');
  await expect(drawer.locator('[data-status="pending"]')).toHaveCount(1);
  await page.getByRole('combobox', { name: 'Folder poczty' }).press('ArrowDown');
  await page.locator('.ant-select-item-option-content').filter({ hasText: 'Wysłane' }).click();
  await page.locator('.am-thread').filter({ hasText: 'Re: Termin dostawy' }).click();
  await expect(page.getByText('Przykładowa odpowiedź')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'E-mail 1' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(calls).toEqual([]);
});

test('admin connects via authenticated mailbox API and disconnects', async ({ page }) => {
  const user = { id: 'fixture-owner', email: 'fixture@example.com', aud: 'authenticated', user_metadata: {} };
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = `${Buffer.from('{}').toString('base64url')}.${Buffer.from(JSON.stringify({ exp, sub: user.id })).toString('base64url')}.signature`;
  await page.addInitScript(saved => localStorage.setItem('sellio-auth-session', JSON.stringify(saved)), { access_token: token, refresh_token: 'fixture', expires_at: exp, expires_in: 3600, token_type: 'bearer', user });
  let mailbox: Record<string, unknown> | null = null;
  let needsReconfiguration = true;
  let sent = '';
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.hostname === 'sellio-test.supabase.co') return route.fulfill({ json: url.pathname === '/auth/v1/user' ? user : [] });
    if (url.pathname === '/v1/admin/mailbox') {
      expect(req.headers().authorization).toBe('Bearer ' + token);
      if (req.method() === 'DELETE') mailbox = null;
      if (req.method() === 'GET' && needsReconfiguration) return route.fulfill({ status: 409, json: { error: 'Nie można odszyfrować zapisanej konfiguracji skrzynki. Wprowadź ponownie dane.', mailboxNeedsReconfiguration: true } });
      if (req.method() === 'POST') {
        const input = req.postDataJSON();
        if (input.action === 'folders') return route.fulfill({ json: { folders: [{ path: 'INBOX', name: 'Odebrane' }] } });
        if (input.action === 'messages') return route.fulfill({ json: { messages: [{ id: '1', from: 'client@example.invalid', subject: 'Test odbioru', unread: false, answered: false }] } });
        if (input.action === 'message') return route.fulfill({ json: { text: 'Treść testowa', attachments: [] } });
        if (input.action === 'reply') sent = input.body;
        else {
          const { password, ...rest } = input;
          expect(password).toBe('fictional-pass');
          mailbox = rest;
          needsReconfiguration = false;
        }
      }
      return route.fulfill({ json: { mailbox } });
    }
    if (url.pathname.startsWith('/v1/admin/')) return route.fulfill({ json: [] });
    return url.hostname === 'localhost' ? route.continue() : route.abort();
  });
  await page.goto('/admin/email-responder');
  const panel = page.locator('#skrzynka');
  await expect(panel.getByText(/Nie można odszyfrować zapisanej konfiguracji skrzynki/)).toBeVisible();
  await expect(panel.getByLabel('Hasło do poczty lub hasło aplikacji')).toBeVisible();
  await panel.getByLabel('Adres e-mail skrzynki').fill('test@example.invalid');
  await panel.getByLabel('Serwer IMAP').fill('imap.example.invalid');
  await panel.getByLabel('Serwer SMTP').fill('smtp.example.invalid');
  await panel.getByLabel('Hasło do poczty lub hasło aplikacji').fill('fictional-pass');
  await panel.getByText('Sprawdź i zapisz skrzynkę').click();
  await panel.getByText('Otwórz skrzynkę').click();
  await expect(page.locator('.am-history:visible')).toContainText('Test odbioru');
  const history = await page.locator('.am-history:visible').boundingBox();
  const composer = await page.locator('.am-composer:visible').boundingBox();
  expect(composer!.x).toBeGreaterThan(history!.x + history!.width - 1);
  await page.getByLabel('Treść odpowiedzi').fill('Test wysyłki');
  await page.getByRole('button', { name: 'Wyślij odpowiedź', exact: true }).click();
  await expect.poll(() => sent).toBe('Test wysyłki');
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('fictional-pass');
  await page.getByRole('link', { name: 'Ustawienia skrzynki' }).click();
  await panel.getByText('Odłącz skrzynkę').click();
  await page.getByRole('button', { name: 'Odłącz', exact: true }).click();
  await expect(panel.getByText('Odłączono skrzynkę.')).toBeVisible();
  expect(mailbox).toBeNull();
});
