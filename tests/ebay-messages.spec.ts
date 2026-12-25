import { test, expect } from '@playwright/test';
import { replyTemplates } from '../src/components/messages/reply-templates';
import { readMessageInput } from '../backend/lib/message-attachments';

for (const mode of ['reply', 'new'] as const) test(`JPG attachment ${mode} survives an upload failure and reaches the backend intact`, async ({ page }) => {
  const user = { id: 'fixture-owner', email: 'fixture@example.com', aud: 'authenticated', user_metadata: {} };
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = `${Buffer.from('{}').toString('base64url')}.${Buffer.from(JSON.stringify({ exp, sub: user.id })).toString('base64url')}.signature`;
  await page.addInitScript(saved => localStorage.setItem('sellio-auth-session', JSON.stringify(saved)), { access_token: token, refresh_token: 'fixture', expires_at: exp, expires_in: 3600, token_type: 'bearer', user });
  const account = { id: 'seller', username: 'shop' };
  const message = { id: 'm1', text: 'Proszę o zdjęcie', sender: 'buyer', recipient: 'shop', createdAt: '2026-12-20T12:00:00Z', read: false, attachments: [] };
  let attempts = 0;
  let photo: Buffer;
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.hostname === 'sellio-test.supabase.co') return route.fulfill({ json: url.pathname === '/auth/v1/user' ? user : [] });
    if (url.pathname === '/v1/admin/ebay/messages') {
      if (request.method() === 'POST') {
        expect(request.headers().authorization).toBe(`Bearer ${token}`);
        expect(request.headers()['content-type']).toContain('multipart/form-data; boundary=');
        const input = await readMessageInput(new Request(request.url(), { method: 'POST', headers: request.headers(), body: new Uint8Array(request.postDataBuffer()!) }));
        expect(input.text).toBe('Przesyłam zdjęcie');
        expect(mode === 'reply' ? input.conversationId : input.recipient).toBe(mode === 'reply' ? 'c/1' : 'buyer');
        expect(input.files).toHaveLength(1);
        expect(input.files![0].type).toBe('image/jpeg');
        expect(Buffer.from(await input.files![0].arrayBuffer())).toEqual(photo);
        attempts++;
        return route.fulfill(attempts === 1 ? { status: 502, json: { error: 'Usługa przesyłania zdjęć eBay jest niedostępna. Wiadomość nie została wysłana.' } } : { status: 201, json: { messageId: 'sent-image' } });
      }
      return route.fulfill({ json: url.searchParams.has('conversationId') ? { account, total: 1, offset: 0, messages: [message] } : { account, total: 1, offset: 0, conversations: [{ id: 'c/1', title: 'Zdjęcia', unread: 1, latest: message }] } });
    }
    if (url.pathname === '/v1/admin/ai/message-translations') return route.fulfill({ json: { text: request.postDataJSON().text, sourceLanguage: 'pl' } });
    if (url.pathname.endsWith('/messaging-context')) return route.fulfill({ json: { products: [], orders: [], warnings: [], nextOffset: null, scope: '' } });
    if (url.pathname.startsWith('/v1/admin/')) return route.fulfill({ json: [] });
    if (url.origin === 'http://localhost:4326' && request.method() === 'GET') return route.continue();
    return route.abort();
  });
  await page.goto('/admin/wiadomosci/ebay');
  photo = Buffer.from(await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 600;
    const ctx = canvas.getContext('2d')!; ctx.fillStyle = '#3399cc'; ctx.fillRect(0, 0, 600, 600);
    return canvas.toDataURL('image/jpeg').split(',')[1];
  }), 'base64');
  if (mode === 'new') await page.getByRole('button', { name: 'Nowa wiadomość', exact: true }).click();
  const scope = mode === 'new' ? page.getByRole('dialog', { name: 'Nowa wiadomość do kupującego' }) : page.locator('.am-composer');
  if (mode === 'new') await scope.getByLabel('Login kupującego eBay').fill('buyer');
  const editor = mode === 'new' ? scope.getByLabel('Wiadomość', { exact: true }) : page.locator('#ebay-reply');
  await editor.fill('Przesyłam zdjęcie');
  await scope.locator('input[type="file"]').setInputFiles({ name: 'Zdjęcie.JPG', mimeType: 'image/jpeg', buffer: photo });
  await expect(scope.getByRole('img', { name: 'Zdjęcie.JPG', exact: true })).toBeVisible();
  const send = scope.getByRole('button', { name: /^Wyślij/ });
  await send.click();
  await expect(page.getByRole('alert').filter({ hasText: 'Usługa przesyłania zdjęć eBay jest niedostępna. Wiadomość nie została wysłana.' })).toBeVisible();
  await expect(editor).toHaveValue('Przesyłam zdjęcie');
  await expect(scope.getByRole('img', { name: 'Zdjęcie.JPG', exact: true })).toBeVisible();
  expect(attempts).toBe(1);
  await send.click();
  await expect.poll(() => attempts).toBe(2);
  if (mode === 'reply') {
    await expect(editor).toHaveValue('');
    await expect(scope.getByRole('img', { name: 'Zdjęcie.JPG', exact: true })).toHaveCount(0);
  } else await expect(scope).toBeHidden();
});

test('a malformed eBay conversation does not erase the inbox or block another conversation', async ({ page }) => {
  const user = { id: 'fixture-owner', email: 'fixture@example.com', aud: 'authenticated', user_metadata: {} };
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = `${Buffer.from('{}').toString('base64url')}.${Buffer.from(JSON.stringify({ exp, sub: user.id })).toString('base64url')}.signature`;
  await page.addInitScript(saved => localStorage.setItem('sellio-auth-session', JSON.stringify(saved)), { access_token: token, refresh_token: 'fixture', expires_at: exp, expires_in: 3600, token_type: 'bearer', user });
  const account = { id: 'seller', username: 'shop' };
  const message = { id: 'm1', text: 'Wiadomość poprawnej rozmowy', sender: 'buyer-good', recipient: 'shop', createdAt: '2026-12-20T12:00:00Z', read: false, attachments: [] };
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'sellio-test.supabase.co') return route.fulfill({ json: url.pathname === '/auth/v1/user' ? user : [] });
    if (url.pathname === '/v1/admin/ebay/messages') {
      const id = url.searchParams.get('conversationId');
      if (id === 'broken') return route.fulfill({ status: 502, json: { error: 'Nieprawidłowa wiadomość w odpowiedzi eBay.' } });
      if (id === 'good') return route.fulfill({ json: { account, total: 1, offset: 0, messages: [message] } });
      return route.fulfill({ json: { account, total: 2, offset: 0, warning: 'eBay nie udostępnił pełnego podglądu części rozmów.', conversations: [
        { id: 'broken', title: 'Uszkodzona rozmowa', unread: 1, latest: { ...message, id: '', text: '', sender: 'buyer-broken' } },
        { id: 'good', title: 'Poprawna rozmowa', unread: 1, latest: message },
      ] } });
    }
    if (url.pathname === '/v1/admin/ai/message-translations') return route.fulfill({ json: { text: message.text, sourceLanguage: 'pl' } });
    if (url.pathname.startsWith('/v1/admin/')) return route.fulfill({ json: [] });
    if (url.origin === 'http://localhost:4326' && route.request().method() === 'GET') return route.continue();
    return route.abort();
  });
  await page.goto('/admin/wiadomosci/ebay');
  const inbox = page.getByRole('tabpanel', { name: /^eBay\b/ });
  await expect(inbox.getByText('Nieprawidłowa wiadomość w odpowiedzi eBay.', { exact: true })).toBeVisible();
  await page.locator('.am-channel-toolbar').getByRole('button', { name: 'Wybierz rozmowę', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Rozmowy', exact: true });
  await expect(drawer.locator('.am-thread')).toHaveCount(2);
  await drawer.getByRole('button', { name: /buyer-good/ }).click();
  await expect(page.locator('.am-history')).toContainText(message.text);
  await expect(page.locator('#ebay-reply')).toBeEnabled();
});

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
    if (url.pathname === '/v1/admin/ai/message-translations') return route.fulfill({ json: { text: request.postDataJSON().text, sourceLanguage: 'pl' } });
    if (url.pathname.endsWith('/messaging-context')) return route.fulfill({ json: { products: [], orders: [], warnings: [], nextOffset: null, scope: 'No purchases in this fixture.' } });
    if (url.pathname.startsWith('/v1/admin/')) return route.fulfill({ json: [] });
    if (url.origin === 'http://localhost:4326' && request.method() === 'GET') return route.continue();
    return route.abort();
  });
  await page.goto('/admin/wiadomosci/ebay');
  const inbox = page.getByRole('region', { name: 'Wiadomości klientów eBay', exact: true });
  const toolbar = page.locator('.am-channel-toolbar');
  await expect(toolbar.getByRole('button', { name: 'Nowa wiadomość', exact: true })).toBeEnabled();
  await expect(page.getByRole('combobox', { name: 'Status rozmów eBay' })).toHaveCount(0);
  await expect(toolbar.getByRole('button', { name: 'Poprzednia rozmowa' })).toBeDisabled();
  await expect(page.getByText('Przykładowe rozmowy. Odpowiedzi nie są wysyłane do klientów.')).toHaveCount(0);
  await toolbar.getByRole('button', { name: 'Wybierz rozmowę', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Rozmowy' });
  await drawer.getByRole('button', { name: /buyer/ }).click();
  await expect(drawer).toBeHidden();
  await expect(inbox.getByText(message.text, { exact: true }).last()).toBeVisible();
  expect(await inbox.locator('img[src="x"]').count()).toBe(0);
  const reply = inbox.getByLabel('Odpowiedź do buyer', { exact: false });
  const send = inbox.getByRole('button', { name: 'Wyślij odpowiedź' });
  await expect(send).toBeDisabled();
  await reply.fill('Dzień dobry, przesyłka jest w drodze.');
  await send.click();
  await expect(inbox.getByRole('alert')).toContainText('Limit zapytań');
  await expect(reply).toHaveValue('Dzień dobry, przesyłka jest w drodze.');
  sendFailure = false;
  await send.dblclick();
  await expect(inbox.getByRole('alert')).toContainText('Odpowiedź wysłana.');
  await expect(reply).toHaveValue('');
  expect(sent).toEqual(Array(2).fill({ conversationId: 'c-0', text: 'Dzień dobry, przesyłka jest w drodze.' }));
  await inbox.getByRole('button', { name: 'Wczytaj starsze wiadomości' }).click();
  await expect(inbox.getByText('Kolejna strona wiadomości')).toBeVisible();
  await toolbar.getByRole('button', { name: 'Następna rozmowa', exact: true }).click();
  await expect(inbox.getByText('Druga strona rozmów', { exact: true })).toBeVisible();
  await expect(toolbar.getByRole('button', { name: 'Następna rozmowa', exact: true })).toBeDisabled();
  await toolbar.getByRole('button', { name: 'Poprzednia rozmowa', exact: true }).click();
  await expect(inbox.getByText('Zapytanie o dostawę', { exact: true })).toBeVisible();
  expect(offsets).toContain('25');
  await toolbar.getByRole('button', { name: 'Wybierz rozmowę', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Rozmowy', exact: true }).getByText('Strona 1 z 2', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  denied = true;
  await toolbar.getByRole('button', { name: 'Odśwież rozmowę' }).click();
  await expect(inbox.getByRole('alert')).toContainText('eBay odmówił dostępu');
  await toolbar.getByRole('button', { name: 'Wybierz rozmowę', exact: true }).click();
  await expect(drawer.getByText('Nie udało się wczytać rozmów')).toBeVisible();
  expect(errors).toEqual([]);
});

for (const language of ['en', 'it']) test('live eBay retains the shared AI composer and sends only the reviewed translation: ' + language, async ({ page }) => {
  const targetLabel = language === 'it' ? 'po włosku' : 'po angielsku';
  const translatedText = language === 'it' ? 'Verificherò la data di consegna.' : 'I will check the delivery date.';
  const reviewedText = language === 'it' ? 'Verificherò e le risponderò oggi.' : 'I will check and get back to you today.';
  const finalText = language === 'it' ? 'La contatterò dopo la verifica.' : 'Final reviewed reply.';
  const user = { id: 'fixture-owner', email: 'fixture@example.com', aud: 'authenticated', user_metadata: {} };
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = `${Buffer.from('{}').toString('base64url')}.${Buffer.from(JSON.stringify({ exp, sub: user.id })).toString('base64url')}.signature`;
  await page.addInitScript(saved => localStorage.setItem('sellio-auth-session', JSON.stringify(saved)), { access_token: token, refresh_token: 'fixture', expires_at: exp, expires_in: 3600, token_type: 'bearer', user });
  const account = { id: 'seller', username: 'test-shop' };
  const incoming = { id: 'm1', text: language === 'it' ? 'Arriverà domani?' : 'Will it arrive tomorrow?', sender: 'buyer', recipient: account.username, createdAt: '2026-12-20T12:00:00Z', read: false, attachments: [{ name: 'photo.jpg', url: 'https://i.ebayimg.com/photo.jpg' }] };
  const own = { ...incoming, id: 'm2', text: language === 'it' ? 'Verificherò.' : 'I will check.', sender: account.username, recipient: 'buyer', createdAt: '2026-12-20T13:00:00Z', attachments: [] };
  const aiRequests: any[] = [], sends: any[] = [], errors: string[] = [];
  let failTranslation = false;
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.hostname === 'sellio-test.supabase.co') return route.fulfill({ json: url.pathname === '/auth/v1/user' ? user : [] });
    if (url.pathname === '/v1/admin/ebay/messages') {
      expect(request.headers().authorization).toBe(`Bearer ${token}`);
      if (request.method() === 'POST') { sends.push(request.postDataJSON()); return route.fulfill({ status: 201, json: { messageId: 'sent' } }); }
      if (url.searchParams.has('conversationId')) return route.fulfill({ json: { account, total: 2, offset: 0, messages: [own, incoming] } });
      return route.fulfill({ json: { account, total: 2, offset: 0, conversations: ['c/1', 'c2'].map(id => ({ id, title: 'Delivery', unread: 1, latest: own })) } });
    }
    if (url.pathname === '/v1/admin/ai/message-replies') {
      expect(request.headers().authorization).toBe(`Bearer ${token}`);
      aiRequests.push(request.postDataJSON());
      return route.fulfill({ json: { reply: 'Sprawdzę termin dostawy.' } });
    }
    if (url.pathname === '/v1/admin/ai/message-translations') {
      expect(request.headers().authorization).toBe(`Bearer ${token}`);
      const { text, target } = request.postDataJSON();
      if (target === 'pl') return route.fulfill({ json: { text: text === incoming.text ? 'Czy dotrze jutro?' : 'Sprawdzę.', sourceLanguage: language } });
      if (failTranslation) return route.fulfill({ status: 502, json: { error: 'Błąd tłumacza' } });
      return route.fulfill({ json: { text: translatedText, sourceLanguage: 'pl' } });
    }
    if (url.pathname.endsWith('/messaging-context')) return route.fulfill({ json: { products: [], orders: [], warnings: [], nextOffset: null, scope: 'No purchases in this fixture.' } });
    if (url.pathname.startsWith('/v1/admin/')) return route.fulfill({ json: [] });
    if (url.origin === 'http://localhost:4326' && request.method() === 'GET') return route.continue();
    return route.abort();
  });
  await page.goto('/admin/wiadomosci/ebay');
  await expect(page.getByText('Piszesz po polsku · Klient otrzyma ' + targetLabel)).toHaveCount(0);
  await expect(page.locator('.am-language-controls .am-language-badge').last()).toHaveText(language.toUpperCase());
  await expect(page.locator('.am-history')).toContainText('Czy dotrze jutro?');
  await expect(page.locator('.am-message-own')).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'photo.jpg' })).toHaveAttribute('href', 'https://i.ebayimg.com/photo.jpg');
  await page.locator('.am-message').first().getByRole('button', { name: 'Pokaż oryginał' }).click();
  await expect(page.locator('.am-history')).toContainText(incoming.text);
  await page.getByRole('button', { name: 'Wstaw', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Sprawdzenie informacji/ }).click();
  await expect(page.locator('#ebay-reply')).toHaveValue(/Dziękuję za wiadomość/);
  expect(sends).toEqual([]);
  await page.getByRole('button', { name: 'Napisz z AI', exact: true }).click();
  await expect(page.locator('#ebay-reply')).toHaveValue('Sprawdzę termin dostawy.');
  expect(aiRequests).toEqual([{ recipient: 'buyer', marketplace: 'ebay', threadId: 'c/1', conversationOffset: 0,
    messages: [{ author: 'buyer', text: incoming.text }, { author: 'test-shop', text: own.text }] }]);
  expect(sends).toEqual([]);
  const translated = page.getByRole('textbox', { name: 'Odpowiedź ' + targetLabel + ' do wysłania' });
  await expect(translated).toHaveValue(translatedText);
  await translated.fill(reviewedText);
  await page.getByRole('button', { name: 'Następna rozmowa', exact: true }).click();
  await expect(page.locator('#ebay-reply')).toHaveValue('');
  await page.getByRole('button', { name: 'Poprzednia rozmowa', exact: true }).click();
  await expect(translated).toHaveValue(reviewedText);
  failTranslation = true;
  await page.locator('#ebay-reply').fill('Nowy szkic');
  await expect(page.getByText('Błąd tłumacza', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Wyślij ' + targetLabel, exact: true })).toBeDisabled();
  await page.locator('#ebay-reply').press('Control+Enter');
  expect(sends).toEqual([]);
  failTranslation = false;
  await page.getByRole('button', { name: 'Ponów', exact: true }).click();
  await expect(translated).toHaveValue(translatedText);
  await translated.fill(finalText);
  await page.locator('#ebay-reply').press('Control+Enter');
  await expect.poll(() => sends).toEqual([{ conversationId: 'c/1', text: finalText }]);
  await expect(page.locator('#ebay-reply')).toHaveValue('');
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  }
  expect(errors).toEqual([]);
});

test('production new-message form preserves failures, opens the sent conversation and handles delayed listing', async ({ page }) => {
  const user = { id: 'fixture-owner', email: 'fixture@example.com', aud: 'authenticated', user_metadata: {} };
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = `${Buffer.from('{}').toString('base64url')}.${Buffer.from(JSON.stringify({ exp, sub: user.id })).toString('base64url')}.signature`;
  await page.addInitScript(saved => localStorage.setItem('sellio-auth-session', JSON.stringify(saved)), { access_token: token, refresh_token: 'fixture', expires_at: exp, expires_in: 3600, token_type: 'bearer', user });
  const sent: any[] = [];
  let reject = true, available = true;
  const account = { id: 'seller', username: 'test-shop' };
  const latest = { id: 'new-message', text: 'Hello, your order is ready.', sender: account.username, recipient: 'new_buyer', createdAt: '2026-12-21T12:00:00Z', read: true, attachments: [] };
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.hostname === 'sellio-test.supabase.co') return route.fulfill({ json: url.pathname === '/auth/v1/user' ? user : [] });
    if (url.pathname === '/v1/admin/ebay/messages') {
      expect(request.headers().authorization).toBe(`Bearer ${token}`);
      if (request.method() === 'POST') {
        sent.push(request.postDataJSON());
        await new Promise(resolve => setTimeout(resolve, 300));
        return route.fulfill(reject ? { status: 400, json: { error: 'eBay odrzucił wiadomość.' } } : { status: 201, json: { messageId: latest.id } });
      }
      if (url.searchParams.has('conversationId')) {
        expect(url.searchParams.get('conversationId')).toBe('new-conversation');
        return route.fulfill({ json: { account, total: 1, offset: 0, messages: [latest] } });
      }
      const conversations = !reject && available ? [{ id: 'new-conversation', title: 'Order', unread: 0, latest }] : [];
      return route.fulfill({ json: { account, total: conversations.length, offset: 0, conversations } });
    }
    if (url.pathname === '/v1/admin/ai/message-translations') return route.fulfill({ json: { text: request.postDataJSON().text, sourceLanguage: 'pl' } });
    if (url.pathname.endsWith('/messaging-context')) return route.fulfill({ json: { products: [], orders: [], warnings: [], nextOffset: null, scope: 'No purchases in this fixture.' } });
    if (url.pathname.startsWith('/v1/admin/')) return route.fulfill({ json: [] });
    if (url.origin === 'http://localhost:4326' && request.method() === 'GET') return route.continue();
    return route.abort();
  });
  await page.goto('/admin/wiadomosci/ebay');
  await page.getByRole('button', { name: 'Nowa wiadomość', exact: true }).click();
  const modal = page.getByRole('dialog', { name: 'Nowa wiadomość do kupującego' });
  await expect(modal.getByRole('button', { name: 'Wyślij wiadomość' })).toBeDisabled();
  await modal.getByLabel('Login kupującego eBay').fill('new_buyer');
  await modal.getByLabel('Wiadomość', { exact: true }).fill(latest.text);
  await modal.getByRole('button', { name: 'Wyślij wiadomość' }).click();
  await expect(modal.getByRole('alert')).toContainText('eBay odrzucił');
  await expect(modal.getByLabel('Wiadomość', { exact: true })).toHaveValue(latest.text);
  reject = false;
  await modal.getByRole('button', { name: 'Wyślij wiadomość' }).dblclick();
  await expect(modal).toBeHidden();
  await expect(page.getByLabel('Odpowiedź do new_buyer')).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Wiadomość wysłana do eBay.');
  expect(sent).toEqual(Array(2).fill({ recipient: 'new_buyer', text: latest.text }));
  available = false;
  await page.getByRole('button', { name: 'Nowa wiadomość', exact: true }).click();
  await modal.getByLabel('Login kupującego eBay').fill('new_buyer');
  await modal.getByLabel('Wiadomość', { exact: true }).fill('Another message');
  await modal.getByRole('button', { name: 'Wyślij wiadomość' }).click();
  await expect(modal).toBeHidden();
  await expect(page.getByText('Wiadomość wysłana. Rozmowa nie jest jeszcze widoczna', { exact: false })).toBeVisible();
  const drawer = page.getByRole('dialog', { name: 'Rozmowy', exact: true });
  available = true;
  await drawer.getByRole('button', { name: 'Odśwież listę rozmów' }).click();
  await drawer.getByRole('button', { name: /new_buyer/ }).click();
  await expect(page.getByLabel('Odpowiedź do new_buyer')).toBeVisible();
  expect(sent).toHaveLength(3);
});

test('Italian selection persists and all demo templates translate locally before sending', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', request => { if (/\/(?:v1\/admin\/(ai|allegro|ebay)|__local\/ai)\//.test(request.url())) requests.push(request.url()); });
  await page.goto('/demo/wiadomosci/ebay');
  const language = page.getByRole('combobox', { name: 'Język rozmowy' });
  await expect(language).toBeEnabled();
  await language.press('ArrowDown');
  await expect(language).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('option', { name: 'Włoski · piszę po polsku', exact: true }).click();
  await expect(page.getByText('Piszesz po polsku · Klient otrzyma po włosku')).toHaveCount(0);
  await expect(page.locator('.am-language-controls [title="Język: Włoski"]')).toBeVisible();
  for (const template of replyTemplates) {
    await page.getByRole('button', { name: 'Wstaw', exact: true }).click();
    await page.getByRole('dialog', { name: 'Wybierz gotową odpowiedź' }).getByRole('button').filter({ hasText: template.title }).click();
    await expect(page.getByRole('textbox', { name: 'Odpowiedź po włosku do wysłania' })).toHaveValue(template.translations.it);
  }
  await page.locator('#ebay-reply').press('Control+Enter');
  await expect(page.locator('#ebay-reply')).toHaveValue('');
  await page.locator('.am-message-own').last().getByRole('button', { name: 'Pokaż oryginał' }).click();
  await expect(page.locator('.am-message-own').last()).toContainText(replyTemplates.at(-1)!.translations.it);
  await page.reload();
  await expect(page.locator('.am-language-controls .ant-select-selection-item')).toHaveText('Włoski · piszę po polsku');
  expect(requests).toEqual([]);
});

test('shared demo inbox still translates locally and never sends marketplace messages', async ({ page }) => {
  const remote: string[] = [];
  page.on('request', request => { if (/\/v1\/admin\/(ai|allegro|ebay)\//.test(request.url())) remote.push(request.url()); });
  await page.goto('/demo/wiadomosci/ebay');
  await expect(page.locator('.am-language-controls .am-language-badge').last()).toHaveText('EN');
  await expect(page.getByRole('button', { name: 'Napisz z AI', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Wstaw', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Sprawdzenie informacji/ }).click();
  await expect(page.getByRole('textbox', { name: 'Odpowiedź po angielsku do wysłania' })).toHaveValue(/Thank you/);
  await page.locator('#ebay-reply').press('Control+Enter');
  await page.locator('.am-message-own').last().getByRole('button', { name: 'Pokaż oryginał' }).click();
  await expect(page.locator('.am-message-own').last()).toContainText('Thank you');
  await page.goto('/demo/wiadomosci/allegro');
  await expect(page.locator('#am-reply')).toBeVisible();
  await page.locator('#am-reply').fill('Odpowiedź demonstracyjna');
  await page.locator('#am-reply').press('Control+Enter');
  await expect(page.locator('.am-message-own').last()).toContainText('Odpowiedź demonstracyjna');
  expect(remote).toEqual([]);
});

test('delayed translation keeps the visible eBay message anchored while reading older history', async ({ page }) => {
  const user = { id: 'fixture-owner', email: 'fixture@example.com', aud: 'authenticated', user_metadata: {} };
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = `${Buffer.from('{}').toString('base64url')}.${Buffer.from(JSON.stringify({ exp, sub: user.id })).toString('base64url')}.signature`;
  await page.addInitScript(saved => localStorage.setItem('sellio-auth-session', JSON.stringify(saved)), { access_token: token, refresh_token: 'fixture', expires_at: exp, expires_in: 3600, token_type: 'bearer', user });
  const account = { id: 'seller', username: 'test-shop' };
  const messages = Array.from({ length: 18 }, (_, i) => ({
    id: 'm' + i, text: 'Bonjour, pouvez-vous confirmer la livraison du colis numéro ' + i + ' ?',
    sender: 'buyer', recipient: account.username, createdAt: new Date(Date.UTC(2026, 11, 22, 10, i)).toISOString(),
    read: true, attachments: [],
  }));
  let resume!: () => void;
  const paused = new Promise<void>(resolve => { resume = resolve; });
  let started = false;
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.hostname === 'sellio-test.supabase.co') return route.fulfill({ json: url.pathname === '/auth/v1/user' ? user : [] });
    if (url.pathname === '/v1/admin/ebay/messages') {
      return route.fulfill({ json: url.searchParams.has('conversationId')
        ? { account, total: messages.length, offset: 0, messages }
        : { account, total: 1, offset: 0, conversations: [{ id: 'c1', title: 'Dostawa', unread: 1, latest: messages.at(-1) }] } });
    }
    if (url.pathname === '/v1/admin/ai/message-translations') {
      const first = request.postDataJSON().text === messages[0].text;
      if (first) { started = true; await paused; }
      return route.fulfill({ json: { sourceLanguage: 'fr', text: first ? 'Potwierdzenie dostawy. '.repeat(30) : 'Proszę potwierdzić dostawę zamówienia.' } });
    }
    if (url.pathname.startsWith('/v1/admin/')) return route.fulfill({ json: [] });
    if (url.origin === 'http://localhost:4326') return route.continue();
    return route.abort();
  });
  await page.goto('/admin/wiadomosci/ebay');
  const history = page.locator('.am-history');
  const rows = history.locator('.am-message');
  await expect(rows).toHaveCount(18);
  await history.evaluate(el => { el.scrollTop = 0; });
  await expect.poll(() => started).toBe(true);
  await expect(rows.first().getByRole('status', { name: 'Tłumaczenie wiadomości' })).toBeVisible();
  await expect(rows.nth(1).locator('.am-message-languages')).toBeVisible();
  const top = () => rows.nth(1).evaluate(el => el.getBoundingClientRect().top);
  await history.evaluate(el => { el.scrollTop = el.querySelectorAll('.am-message')[1].getBoundingClientRect().top - el.getBoundingClientRect().top + 2; });
  await expect(page.getByRole('button', { name: 'Do najnowszej wiadomości' })).toBeVisible();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const before = await top();
  resume();
  await expect(rows.first()).toContainText('Potwierdzenie dostawy');
  await expect.poll(async () => Math.abs(await top() - before)).toBeLessThan(2);
  await expect(rows.first().getByRole('status')).toHaveCount(0);
});
