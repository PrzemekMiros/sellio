import { test, expect } from '@playwright/test';

test('Allegro fills filtered pages before allowing next page and keeps drafts', async ({ page }) => {
  const user = { id: 'fixture-owner', email: 'fixture@example.com', aud: 'authenticated', user_metadata: {} };
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = `${Buffer.from('{}').toString('base64url')}.${Buffer.from(JSON.stringify({ exp, sub: user.id })).toString('base64url')}.signature`;
  await page.addInitScript(saved => localStorage.setItem('sellio-auth-session', JSON.stringify(saved)), { access_token: token, refresh_token: 'fixture', expires_at: exp, expires_in: 3600, token_type: 'bearer', user });
  const threads = Array.from({ length: 65 }, (_, i) => ({ id: `t${i}`, interlocutor: { login: `buyer_${i}` }, read: i % 3 !== 0 }));
  let release: (() => void) | undefined;
  let hold = true;
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.hostname === 'sellio-test.supabase.co') return route.fulfill({ json: url.pathname === '/auth/v1/user' ? user : [] });
    if (url.pathname === '/v1/admin/ebay/messages') {
      const offset = Number(url.searchParams.get('offset'));
      const account = { id: 'seller', username: 'shop' };
      const conversations = Array.from({ length: offset ? 1 : 25 }, (_, index) => {
        const id = String(offset + index);
        const buyer = 'ebay_' + id;
        const sender = index === 0 ? buyer : 'shop';
        return { id, unread: 0, latest: { id, sender, recipient: sender === buyer ? 'shop' : buyer,
          createdAt: '2026-12-22T10:00:00Z', text: 'Test', attachments: [] } };
      });
      return route.fulfill({ json: { account, total: 26, offset, conversations } });
    }
    if (url.pathname.includes('/allegro/messaging/threads')) {
      const id = url.pathname.match(/threads\/t(\d+)\/messages/)?.[1];
      if (id !== undefined) return route.fulfill({ json: { messages: [{ id: `m${id}`, text: 'Wiadomość testowa', author: { login: Number(id) % 3 === 0 ? `buyer_${id}` : 'seller' }, createdAt: '2026-12-22T10:00:00Z' }] } });
      const offset = Number(url.searchParams.get('offset'));
      if (offset === 20 && hold) { hold = false; await new Promise<void>(resolve => { release = resolve; }); }
      return route.fulfill({ json: { threads: threads.slice(offset, offset + 20) } });
    }
    if (url.pathname === '/v1/admin/ai/message-translations') return route.fulfill({ json: { text: request.postDataJSON().text, sourceLanguage: 'pl' } });
    if (url.pathname.startsWith('/v1/admin/')) return route.fulfill({ json: [] });
    if (url.origin === 'http://localhost:4326') return route.continue();
    return route.abort();
  });
  await page.goto('/admin/wiadomosci/allegro');
  await expect(page.locator('#am-reply')).toBeEnabled();
  await page.locator('#am-reply').fill('Zachowany szkic');
  await page.getByRole('button', { name: 'Wybierz rozmowę', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Rozmowy', exact: true });
  const next = drawer.getByRole('button', { name: 'Następna strona rozmów' });
  await expect(drawer.getByText('Strona 1 z ?', { exact: true })).toBeVisible();
  const badge = page.locator('[data-node-key=allegro] .ant-badge-count');
  await expect(page.locator('[data-node-key=ebay] .ant-badge-count')).toHaveAttribute('title', '2');
  await drawer.getByText('Odpowiedz', { exact: true }).click();
  await expect.poll(() => !!release).toBe(true);
  await expect(badge).toHaveAttribute('title', '—');
  await expect(next).toBeDisabled();
  const spinner = drawer.locator('.ant-drawer-header .ant-tag + span .ant-spin');
  await expect(drawer.getByRole('status', { name: 'Wyszukiwanie rozmów wymagających odpowiedzi' })).toHaveCount(1);
  await expect(spinner).toBeVisible();
  await expect(drawer.locator('.am-thread')).toHaveCount(7);
  await expect(drawer.locator('.am-thread-status:not([data-status=pending])')).toHaveCount(0);
  release!();
  await expect(spinner).toHaveCount(0);
  await expect(drawer.locator('.am-thread-list')).toHaveAttribute('aria-busy', 'false');
  await expect(drawer.getByRole('radio', { name: 'Odpowiedz', exact: true })).toBeChecked();
  await expect(drawer.locator('.am-thread')).toHaveCount(20);
  await expect(drawer.locator('.am-thread').last()).toContainText('buyer_57');
  await expect(badge).toHaveAttribute('title', '22');
  await expect(drawer.getByRole('button', { name: 'Policz wszystkie strony' })).toHaveCount(0);
  await next.click();
  await expect(drawer.locator('.am-thread')).toHaveCount(2);
  await expect(drawer.locator('.am-thread').first()).toContainText('buyer_60');
  await expect(next).toBeDisabled();
  await expect(badge).toHaveAttribute('title', '22');
  await expect(drawer.getByText('Strona 2 z 2', { exact: true })).toBeVisible();
  await drawer.getByRole('button', { name: 'Poprzednia strona rozmów' }).click();
  await expect(drawer.locator('.am-thread')).toHaveCount(20);
  await expect(drawer.getByText('Strona 1 z 2', { exact: true })).toBeVisible();
  await expect(drawer.getByRole('radio', { name: 'Nieprzeczytane', exact: true })).toHaveCount(0);
  await expect(drawer.locator('.am-thread').last()).toContainText('buyer_57');
  await page.keyboard.press('Escape');
  await expect(page.locator('#am-reply')).toHaveValue('Zachowany szkic');
});

test('Allegro paginates conversations and history on demand and preserves drafts on failures', async ({ page }) => {
  const user = { id: 'fixture-owner', email: 'fixture@example.com', aud: 'authenticated', user_metadata: {} };
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = `${Buffer.from('{}').toString('base64url')}.${Buffer.from(JSON.stringify({ exp, sub: user.id })).toString('base64url')}.signature`;
  await page.addInitScript(saved => localStorage.setItem('sellio-auth-session', JSON.stringify(saved)), { access_token: token, refresh_token: 'fixture', expires_at: exp, expires_in: 3600, token_type: 'bearer', user });
  const threads = Array.from({ length: 65 }, (_, i) => ({ id: `t${i + 1}`, interlocutor: { login: `klient_${String(i + 1).padStart(3, '0')}` }, read: false }));
  const offsets: Record<string, number[]> = {};
  const photo = await page.screenshot({ type: 'jpeg', clip: { x: 0, y: 0, width: 32, height: 24 } });
  let downloads = 0;
  const pdfName = 'FS 50.S.12.2026 ASD Toyota Ukleja.pdf';
  await page.setContent('<h1>Test PDF 1</h1><h1 style="break-before:page">Test PDF 2</h1>');
  const pdf = await page.pdf();
  const fileName = 'IMAGE 2026-12-23 13:48:44.jpeg';
  const errors: string[] = [];
  let failHistory = true;
  let failList = true;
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
        if (offset === 20 && failList) return route.fulfill({ status: 503, json: { error: 'Błąd pobierania kolejnej partii.' } });
        return route.fulfill({ json: { threads: threads.slice(offset, offset + 20) } });
      }
      if (id === 't65' && offset === 20 && failHistory) { failHistory = false; return route.fulfill({ status: 503, json: { error: 'Nie udało się odczytać całej historii.' } }); }
      const messages = Array.from({ length: 65 }, (_, i) => ({ id: `${id}-m${65 - i}`, text: `Wiadomość ${65 - i}: szczegóły zamówienia.`, createdAt: new Date(Date.UTC(2026, 11, 18, 12, 65 - i)).toISOString(), author: { login: threads.find(thread => thread.id === id)!.interlocutor.login } }));
      if (id === 't1') Object.assign(messages[0], { attachments: [{ fileName, status: 'SAFE', url: 'https://upload.allegro.pl/message-center/message-attachments/photo-1 ' }, { fileName: pdfName, status: 'SAFE', url: '/message-attachments/document-1' }] });
      return route.fulfill({ json: { messages: messages.slice(offset, offset + 20) } });
    }
    if (url.pathname === '/v1/admin/allegro/messaging/message-attachments/document-1') {
      expect(request.headers().authorization).toBe(`Bearer ${token}`);
      downloads++;
      return route.fulfill({ contentType: 'application/pdf', body: pdf });
    }
    if (url.pathname === '/v1/admin/allegro/messaging/message-attachments/photo-1') {
      expect(request.headers().authorization).toBe(`Bearer ${token}`);
      downloads++;
      return route.fulfill({ contentType: 'image/jpeg', body: photo });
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
  await expect(page.locator('.am-message')).toHaveCount(20);
  expect(offsets.threads[0]).toBe(0);
  expect(offsets.t1).toEqual([0]);
  expect(downloads).toBe(0);
  const attachment = page.getByRole('button', { name: fileName, exact: true });
  const bubble = page.locator('.am-message-body').filter({ has: attachment });
  const originalViewport = page.viewportSize()!;
  for (const width of [1280, 360]) {
    await page.setViewportSize({ width, height: 900 });
    await attachment.scrollIntoViewIfNeeded();
    await bubble.screenshot({ path: test.info().outputPath('attachment-' + width + '.png') });
    expect(await bubble.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(await attachment.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
  await page.setViewportSize(originalViewport);
  await attachment.click();
  const preview = page.getByRole('dialog', { name: fileName });
  await expect(preview.getByRole('img', { name: fileName })).toHaveJSProperty('naturalWidth', 32);
  expect(downloads).toBe(1);
  await preview.getByRole('button', { name: 'Close' }).click();
  await expect(preview).toBeHidden();
  await page.getByTitle(`Podgląd PDF: ${pdfName}`).click();
  const pdfDialog = page.getByRole('dialog', { name: pdfName });
  await expect(pdfDialog.locator('canvas')).toBeVisible({ timeout: 15000 });
  await pdfDialog.getByRole('button', { name: 'Następna strona' }).click();
  await expect(pdfDialog.getByText('2 / 2')).toBeVisible();
  await expect(pdfDialog.locator('canvas')).toBeVisible();
  await pdfDialog.getByRole('button', { name: 'Powiększ' }).click();
  await expect(pdfDialog.getByText('150%')).toBeVisible();
  const download = page.waitForEvent('download');
  await pdfDialog.getByText('Pobierz PDF').click();
  expect((await download).suggestedFilename()).toBe(pdfName);
  await page.keyboard.press('Escape');
  await expect(pdfDialog).toBeHidden();
  expect(downloads).toBe(2);
  await expect(page.getByRole('button', { name: 'Wczytaj starsze wiadomości' })).toBeVisible();
  await page.locator('#am-reply').fill('Niedokończona odpowiedź');
  await expect(page.getByRole('button', { name: 'Wyślij odpowiedź', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Wybierz rozmowę', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Rozmowy', exact: true });
  await expect(drawer.locator('.am-thread')).toHaveCount(20);
  await expect(drawer.getByRole('navigation', { name: 'Strony rozmów' })).toBeVisible();
  await expect(drawer.getByText('Strona 1 z ?', { exact: true })).toBeVisible();
  await expect(drawer.getByRole('button', { name: 'Poprzednia strona rozmów' })).toBeDisabled();
  await expect(drawer.getByRole('button', { name: /klient_001/ })).toContainText('Szkic odpowiedzi');
  await expect.poll(() => offsets.threads.includes(20)).toBe(true);
  await drawer.getByRole('button', { name: 'Następna strona rozmów' }).click();
  await expect(drawer.getByRole('alert')).toContainText('Błąd pobierania kolejnej partii.');
  await expect(drawer.getByText('Strona 1 z ?', { exact: true })).toBeVisible();
  await expect(drawer.locator('.am-thread')).toHaveCount(20);
  await expect(page.locator('#am-reply')).toHaveValue('Niedokończona odpowiedź');
  failList = false;
  await drawer.getByRole('button', { name: 'Następna strona rozmów' }).click();
  await expect(drawer.getByText('Strona 2 z ?', { exact: true })).toBeVisible();
  await expect(drawer.getByRole('button', { name: /klient_021/ })).toBeVisible();
  expect(offsets.threads.slice(-2)).toEqual([20, 20]);
  await drawer.getByRole('button', { name: 'Następna strona rozmów' }).click();
  await expect(drawer.getByText('Strona 3 z ?', { exact: true })).toBeVisible();
  await drawer.getByRole('button', { name: 'Następna strona rozmów' }).click();
  await expect(drawer.getByText('Strona 4 z 4', { exact: true })).toBeVisible();
  await expect(drawer.locator('.am-thread')).toHaveCount(5);
  await expect(drawer.getByRole('button', { name: 'Następna strona rozmów' })).toBeDisabled();
  await drawer.getByRole('textbox', { name: 'Szukaj rozmówcy na tej stronie', exact: true }).fill('klient_065');
  await expect(drawer.locator('.am-thread')).toHaveCount(1);
  await drawer.getByRole('button', { name: /klient_065/ }).click();
  await expect(drawer).toBeHidden();
  await expect(page.getByLabel('Odpowiedź do klient_065')).toBeVisible();
  await expect(page.locator('.am-message')).toHaveCount(20);
  expect(offsets.t65).toEqual([0]);
  await page.getByRole('button', { name: 'Wczytaj starsze wiadomości' }).click();
  await expect(page.getByRole('alert')).toContainText('Nie udało się odczytać całej historii.');
  await expect(page.locator('.am-message')).toHaveCount(20);
  await page.getByRole('button', { name: 'Wczytaj starsze wiadomości' }).click();
  await expect(page.locator('.am-message')).toHaveCount(40);
  await page.getByRole('button', { name: 'Wczytaj starsze wiadomości' }).click();
  await expect(page.locator('.am-message')).toHaveCount(60);
  await page.getByRole('button', { name: 'Wczytaj starsze wiadomości' }).click();
  await expect(page.locator('.am-message')).toHaveCount(65);
  await expect(page.getByRole('button', { name: 'Wczytaj starsze wiadomości' })).toHaveCount(0);
  expect(offsets.t65).toEqual([0, 20, 20, 40, 60]);
  await page.getByRole('button', { name: 'Wybierz rozmowę', exact: true }).click();
  await drawer.getByRole('textbox', { name: 'Szukaj rozmówcy na tej stronie', exact: true }).fill('');
  await drawer.getByRole('button', { name: 'Poprzednia strona rozmów' }).click();
  await expect(drawer.getByText('Strona 3 z 4', { exact: true })).toBeVisible();
  await drawer.getByRole('button', { name: 'Pierwsza', exact: true }).click();
  await expect(drawer.getByText('Strona 1 z 4', { exact: true })).toBeVisible();
  await drawer.getByRole('button', { name: /klient_001/ }).click();
  await expect(page.locator('#am-reply')).toHaveValue('Niedokończona odpowiedź');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Wybierz rozmowę', exact: true }).click();
  await expect(drawer.getByRole('navigation', { name: 'Strony rozmów' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  expect(errors).toEqual([]);
});
