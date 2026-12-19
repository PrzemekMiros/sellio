import { test, expect } from '@playwright/test';

test('65 conversations keep paging separate from the reply; long history retains its scroll anchor', async ({ page }) => {
  await page.route('**/src/components/AllegroMessages.tsx*', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replaceAll('isLocalPreview()', 'false') });
  });
  await page.route('**/src/lib/auth.ts*', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace('async function authenticatedFetch(url, init = {}) {', 'async function authenticatedFetch(url, init = {}) { return fetch(url, init);') });
  });
  const threads = Array.from({ length: 65 }, (_, i) => ({ id: `t${i + 1}`, interlocutor: { login: `klient_${String(i + 1).padStart(3, '0')}` }, read: false }));
  const offsets: number[] = [];
  let failOlder = true;
  await page.route('**/v1/admin/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname.includes('/message-translations')) return route.fulfill({ json: { text: route.request().postDataJSON().text, sourceLanguage: 'pl' } });
    if (!url.pathname.includes('/messaging/')) return route.fulfill({ json: {} });
    const offset = Number(url.searchParams.get('offset'));
    const id = url.pathname.match(/threads\/(t\d+)\/messages/)?.[1];
    if (!id) return route.fulfill({ json: { threads: threads.slice(offset, offset + 20) } });
    if (offset > 0) {
      offsets.push(offset);
      if (failOlder) { failOlder = false; return route.fulfill({ status: 503, json: { error: 'Nie udało się odczytać historii.' } }); }
    }
    const messages = Array.from({ length: 65 }, (_, i) => ({ id: `${id}-m${65 - i}`, text: `Wiadomość ${65 - i}: szczegóły zamówienia i pytanie klienta.`, createdAt: new Date(Date.UTC(2026, 11, 18, 12, 65 - i)).toISOString(), author: { login: threads.find(thread => thread.id === id)!.interlocutor.login } }));
    return route.fulfill({ json: { messages: messages.slice(offset, offset + 20) } });
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/admin/wiadomosci');
  await expect(page.getByLabel('Odpowiedź do klient_001')).toBeVisible();
  await page.locator('#am-reply').fill('Niedokończona odpowiedź');
  await page.getByRole('button', { name: 'Wybierz rozmowę', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Rozmowy', exact: true });
  await expect(drawer.locator('.am-thread')).toHaveCount(20);
  await drawer.getByRole('button', { name: 'Następna strona rozmów' }).click();
  await expect(drawer.getByRole('button', { name: /klient_021/ })).toBeVisible();
  await expect(page.locator('#am-reply')).toHaveValue('Niedokończona odpowiedź');
  await drawer.getByRole('button', { name: 'Poprzednia strona rozmów' }).click();
  await drawer.locator('.ant-segmented-item-label').filter({ hasText: 'Szkice' }).click();
  await expect(drawer.locator('.am-thread')).toHaveCount(1);
  await drawer.locator('.ant-segmented-item-label').filter({ hasText: 'Wszystkie' }).click();
  await drawer.getByRole('button', { name: /klient_020/ }).click();
  await expect(drawer).not.toBeVisible();
  await page.getByRole('button', { name: 'Następna rozmowa', exact: true }).click();
  await expect(page.getByLabel('Odpowiedź do klient_021')).toBeVisible();
  await page.getByRole('button', { name: 'Poprzednia rozmowa', exact: true }).click();
  await expect(page.getByLabel('Odpowiedź do klient_020')).toBeVisible();
  await expect(page.locator('.am-message')).toHaveCount(20);
  await page.getByRole('button', { name: 'Wczytaj starsze wiadomości' }).click();
  await expect(page.getByRole('alert')).toContainText('Nie udało się odczytać historii.');
  await expect(page.locator('.am-message')).toHaveCount(20);
  const anchor = page.locator('.am-message').filter({ hasText: 'Wiadomość 46:' });
  const anchorPosition = async () => (await anchor.boundingBox())!.y - (await page.locator('.am-history').boundingBox())!.y;
  const before = await anchorPosition();
  await page.getByRole('button', { name: 'Wczytaj starsze wiadomości' }).click();
  await expect(page.locator('.am-message')).toHaveCount(40);
  expect(Math.abs(await anchorPosition() - before)).toBeLessThan(3);
  expect(offsets).toEqual([20, 20]);
  await page.getByRole('button', { name: 'Do najnowszej wiadomości' }).click();
  await expect.poll(() => page.locator('.am-history').evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight)).toBeLessThan(5);
  await page.getByRole('button', { name: 'Wybierz rozmowę', exact: true }).click();
  await drawer.getByRole('button', { name: /klient_001/ }).click();
  await expect(page.locator('#am-reply')).toHaveValue('Niedokończona odpowiedź');
});
