import { test, expect } from '@playwright/test';

test('workspace keeps its geometry through hydration', async ({ browser, page }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1440, height: 1000 } });
  const initial = await context.newPage();
  await initial.goto('http://localhost:4321/demo/wiadomosci');
  const before = await initial.locator('.am-workspace').boundingBox();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/demo/wiadomosci');
  await expect(page.locator('.am-thread')).toHaveCount(3);
  const after = await page.locator('.am-workspace').boundingBox();
  expect(before).not.toBeNull();
  expect(after).not.toBeNull();
  for (const axis of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(after![axis] - before![axis])).toBeLessThan(3);
  await context.close();
});

test('demo filters conversations, preserves drafts and simulates messages without marketplace calls', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', request => { if (request.url().includes('/allegro/messaging/')) requests.push(request.url()); });
  await page.goto('/demo/wiadomosci');
  await expect(page.locator('.am-thread')).toHaveCount(3);
  await page.locator('.am-filters .ant-segmented-item-label').filter({ hasText: 'Nieprzeczytane' }).click();
  await expect(page.locator('.am-thread')).toHaveCount(2);
  await page.locator('.am-filters .ant-segmented-item-label').filter({ hasText: 'Wszystkie' }).click();
  await page.getByLabel('Szukaj rozmówcy na tej stronie').fill('nieistniejacy');
  await expect(page.getByText('Brak pasujących rozmów')).toBeVisible();
  await page.getByRole('button', { name: 'Wyczyść filtry' }).click();
  await page.getByRole('button', { name: /anna_kowalska/ }).click();
  const sentBeforeAI = await page.locator('.am-message-own').count();
  await page.getByRole('button', { name: 'Przygotuj szkic AI' }).click();
  await expect(page.locator('.am-message-own')).toHaveCount(sentBeforeAI);
  await expect(page.getByLabel('Odpowiedź do anna_kowalska')).toHaveValue(/Dziękuję za wiadomość/);
  await expect(page.getByText('AI przygotowało szkic. Sprawdź treść przed wysłaniem.')).toBeVisible();
  await page.getByLabel('Odpowiedź do anna_kowalska').fill('Szkic odpowiedzi');
  await page.getByRole('tab', { name: 'eBay', exact: true }).click();
  await page.getByRole('tab', { name: 'Allegro', exact: true }).click();
  await expect(page.getByLabel('Odpowiedź do anna_kowalska')).toHaveValue('Szkic odpowiedzi');
  await page.getByLabel('Odpowiedź do anna_kowalska').press('Control+Enter');
  await expect(page.locator('.am-message-own')).toContainText('Szkic odpowiedzi');
  await expect(page.locator('#am-reply')).toHaveValue('');
  await page.getByRole('button', { name: /Nowa wiadomość/ }).click();
  await page.getByRole('button', { name: 'Użyj przykładowego zamówienia' }).click();
  await page.getByLabel('Wiadomość', { exact: true }).fill('Nowa rozmowa demonstracyjna');
  await page.getByRole('button', { name: 'Dodaj wiadomość w demo' }).click();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await expect(page.locator('.am-history')).toContainText('Nowa rozmowa demonstracyjna');
  expect(requests).toEqual([]);
});

test('responsive light and dark layouts keep the composer usable', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/demo/wiadomosci');
  await expect(page.locator('.am-thread')).toHaveCount(3);
  for (const mode of ['light', 'dark']) {
    await page.evaluate(value => { document.documentElement.dataset.theme = value; }, mode);
    for (const width of [1440, 768, 375]) {
      await page.setViewportSize({ width, height: 1000 });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    }
  }
  await page.getByRole('button', { name: /anna_kowalska/ }).click();
  await expect(page.getByLabel('Odpowiedź do anna_kowalska')).toBeVisible();
  await expect(page.locator('.am-inbox')).not.toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await page.getByRole('button', { name: 'Wróć do rozmów' }).click();
  await page.getByRole('button', { name: /Nowa wiadomość/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  expect(errors).toEqual([]);
});

test('failed sends retain the draft and never retry automatically', async ({ page }) => {
  // Keep the local shell, exercise the real component API branch with test responses.
  await page.route('**/src/components/AllegroMessages.tsx*', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replaceAll('isLocalPreview()', 'false') });
  });
  await page.route('**/src/lib/auth.ts*', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace('async function authenticatedFetch(url, init = {}) {', 'async function authenticatedFetch(url, init = {}) { return fetch(url, init);') });
  });
  let sends = 0;
  await page.route('**/v1/admin/**', async route => {
    const request = route.request();
    if (!request.url().includes('/messaging/')) return route.fulfill({ json: {} });
    if (request.method() === 'POST') { sends++; return route.fulfill({ status: 502, json: { error: 'Nie udało się potwierdzić wysyłki.' } }); }
    return route.fulfill({ json: request.url().includes('/messages?') ? { messages: [{ id: 'm1', text: 'Pytanie klienta', createdAt: '2026-12-18T10:00:00Z', author: { login: 'kupujacy' } }] } : { threads: [{ id: 't1', interlocutor: { login: 'kupujacy' }, read: false }] } });
  });
  await page.goto('/admin/wiadomosci');
  await page.getByRole('button', { name: /kupujacy/ }).click();
  await page.getByLabel('Odpowiedź do kupujacy').fill('Odpowiedź zachowana po błędzie');
  await page.getByRole('button', { name: 'Wyślij odpowiedź' }).click();
  await expect(page.getByRole('alert')).toContainText('Przed ponowną wysyłką');
  await expect(page.getByLabel('Odpowiedź do kupujacy')).toHaveValue('Odpowiedź zachowana po błędzie');
  expect(sends).toBe(1);
});
