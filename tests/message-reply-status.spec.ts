import { test, expect } from '@playwright/test';

for (const marketplace of ['allegro', 'ebay']) test(`${marketplace}: read buyer messages require a reply; sending clears the label`, async ({ page }) => {
  const user = { id: 'fixture-owner', email: 'fixture@example.com', aud: 'authenticated', user_metadata: {} };
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = `${Buffer.from('{}').toString('base64url')}.${Buffer.from(JSON.stringify({ exp, sub: user.id })).toString('base64url')}.signature`;
  await page.addInitScript(saved => localStorage.setItem('sellio-auth-session', JSON.stringify(saved)), { access_token: token, refresh_token: 'fixture', expires_at: exp, expires_in: 3600, token_type: 'bearer', user });
  let resume!: () => void;
  const waitForLoader = new Promise<void>(resolve => { resume = resolve; });
  let listStarted = 0;
  const history: string[] = [];
  let answered = false, fail = true;
  const sentPhotos: string[][] = [];
  const account = { id: 'shop', username: 'shop' };
  const message = (id: string) => ({ id: `${id}-${answered}`, text: 'Wiadomość', sender: id === 't2' || answered ? 'shop' : 'buyer', recipient: id === 't2' || answered ? 'buyer' : 'shop', createdAt: '2026-12-21T12:00:00Z', read: true, attachments: [] });
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.hostname === 'sellio-test.supabase.co') return route.fulfill({ json: url.pathname === '/auth/v1/user' ? user : [] });
    if (url.pathname.includes('/allegro/messaging/threads') || url.pathname === '/v1/admin/ebay/messages') {
      if (request.method() === 'POST') {
        const form = await new Request(request.url(), { method: 'POST', headers: request.headers(), body: new Uint8Array(request.postDataBuffer()!) }).formData();
        expect(form.get('text')).toBe('Sprawdzę szczegóły.');
        if (marketplace === 'ebay') expect(form.get('conversationId')).toBe('t1');
        sentPhotos.push((form.getAll('files') as File[]).map(file => file.name));
        if (fail) return route.fulfill({ status: 503, json: { error: 'Wysyłka nie powiodła się.' } });
        answered = true;
        return route.fulfill({ status: 201, json: { messageId: 'sent' } });
      }
      const id = url.searchParams.get('conversationId') || url.pathname.match(/threads\/(t\d+)\/messages/)?.[1];
      if (!id && !listStarted) {
        await waitForLoader;
        listStarted = Date.now();
      }
      if (id && url.searchParams.get('limit') !== '1') history.push(id);
      await new Promise(resolve => setTimeout(resolve, 25));
      if (id) {
        const row = message(id);
        return route.fulfill({ json: marketplace === 'ebay' ? { account, total: 1, messages: [row] } : { messages: [{ ...row, author: { login: row.sender } }] } });
      }
      return route.fulfill({ json: marketplace === 'ebay'
        ? { account, total: 2, conversations: ['t1', 't2'].map(id => ({ id, unread: id === 't2' ? 1 : 0, latest: message(id) })) }
        : { threads: ['t1', 't2'].map(id => ({ id, read: id !== 't2', interlocutor: { login: 'buyer' } })) } });
    }
    if (url.pathname === '/v1/admin/ai/message-translations') return route.fulfill({ json: { text: request.postDataJSON().text, sourceLanguage: 'pl' } });
    if (url.pathname.startsWith('/v1/admin/')) return route.fulfill({ json: [] });
    if (url.origin === 'http://localhost:4326') return route.continue();
    return route.abort();
  });
  await page.goto(`/admin/wiadomosci/${marketplace}`);
  const workspace = page.locator('.am-workspace');
  const loading = workspace.locator('.am-history').getByRole('status', { name: /Ładowanie wiadomości/ });
  await expect(loading).toBeVisible();
  await expect(loading.locator('.ant-skeleton').first()).toBeVisible();
  const composer = workspace.locator('.am-composer');
  await expect(composer.locator('.ant-skeleton')).toHaveCount(0);
  await expect(composer.getByPlaceholder('Wpisz odpowiedź')).toBeVisible();
  await expect(composer.getByPlaceholder('Wpisz odpowiedź')).toBeDisabled();
  await expect(composer.locator('button[type="submit"]')).toBeDisabled();
  await expect(composer.getByText('Zamówienia i produkty')).toBeVisible();
  await expect(workspace).not.toContainText('Wybierz rozmowę');
  resume();
  await expect(page.locator(marketplace === 'ebay' ? '#ebay-reply' : '#am-reply')).toBeEnabled();
  await expect(loading).toHaveCount(0);
  const ready = Date.now();
  expect(history).toEqual(['t2']);
  await page.getByRole('button', { name: 'Wybierz rozmowę', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Rozmowy', exact: true });
  const rows = drawer.locator('.am-thread');
  await expect(rows).toHaveCount(2);
  await expect(drawer.locator('.ant-segmented-item-label')).toHaveText(['Wszystkie', 'Odpowiedz']);
  const widths = await drawer.locator('.ant-segmented-item').evaluateAll(items => items.map(item => item.getBoundingClientRect().width));
  expect(Math.abs(widths[0] - widths[1])).toBeLessThan(1);
  const opened = Date.now();
  await expect(rows.nth(0)).toContainText('Wymaga odpowiedzi');
  await expect(rows.nth(1)).toContainText('Odpowiedziano');
  const badge = page.locator(`.ant-tabs-tab[data-node-key="${marketplace}"] .ant-badge-count`);
  await expect(badge).toHaveAttribute('title', '1');
  await drawer.getByText('Odpowiedz', { exact: true }).click();
  await expect(rows).toHaveCount(1);
  const switching = Date.now();
  await rows.nth(0).click();
  const heading = page.locator('.am-reader-heading');
  await expect(heading).toContainText('Wymaga odpowiedzi');
  expect(history).toEqual(['t2', 't1']);
  console.log({ marketplace, firstMs: ready - listStarted, drawerMs: opened - ready, switchMs: Date.now() - switching });
  await page.locator(marketplace === 'ebay' ? '#ebay-reply' : '#am-reply').fill('Sprawdzę szczegóły.');
  const fileInput = page.getByLabel(marketplace === 'allegro' ? 'Dodaj załączniki do wiadomości' : 'Dodaj zdjęcia do wiadomości');
  const docs = marketplace === 'allegro' ? [{ name: 'faktura.PDF', mimeType: 'application/pdf', buffer: await page.pdf() }] : [];
  if (marketplace === 'ebay') await expect(fileInput).not.toHaveAttribute('accept', /pdf/);
  const photo = { name: 'zdjecie.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0AAAAABJRU5ErkJggg==', 'base64') };
  await fileInput.setInputFiles([photo, { ...photo, name: 'usun.png' }, ...docs]);
  if (docs.length) {
    await page.getByTitle('Podgląd PDF: faktura.PDF').click();
    await expect(page.getByRole('dialog').locator('canvas')).toBeVisible({ timeout: 15000 });
    await page.keyboard.press('Escape');
  }
  await page.getByRole('button', { name: 'Usuń załącznik usun.png' }).click();
  await expect(page.getByRole('img', { name: 'zdjecie.png', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Wyślij odpowiedź', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Wysyłka nie powiodła się.');
  await expect(heading).toContainText('Wymaga odpowiedzi');
  await expect(page.getByRole('button', { name: 'Usuń załącznik zdjecie.png' })).toBeVisible();
  fail = false;
  await expect(badge).toHaveAttribute('title', '1');
  await page.getByRole('button', { name: 'Wyślij odpowiedź', exact: true }).click();
  await expect(heading.getByText('Wymaga odpowiedzi')).toHaveCount(0);
  await expect(badge).toHaveAttribute('title', '0');
  await expect(page.getByRole('button', { name: 'Usuń załącznik zdjecie.png' })).toHaveCount(0);
  const expected = [photo.name, ...docs.map(doc => doc.name)];
  expect(sentPhotos).toEqual([expected, expected]);
  await page.getByRole('button', { name: 'Wybierz rozmowę', exact: true }).click();
  await drawer.getByText('Wszystkie', { exact: true }).click();
  await expect(rows.nth(0)).toContainText('Odpowiedziano');
  await drawer.getByText('Odpowiedz', { exact: true }).click();
  await expect(rows).toHaveCount(0);
  await drawer.getByText('Wszystkie', { exact: true }).click();
  await rows.nth(0).click();
  answered = false;
  await page.getByRole('button', { name: 'Odśwież rozmowę', exact: true }).click();
  await expect(heading).toContainText('Wymaga odpowiedzi');
  await expect(badge).toHaveAttribute('title', '1');
});
