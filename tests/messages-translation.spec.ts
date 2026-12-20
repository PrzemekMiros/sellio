import { test, expect } from '@playwright/test';

test('English demo shows Polish incoming text, sends the reviewed translation and stays local', async ({ page }) => {
  const remote: string[] = [];
  page.on('request', request => { if (/\/v1\/admin\/(ai|allegro|ebay)\//.test(request.url())) remote.push(request.url()); });
  await page.goto('/demo/wiadomosci/ebay');
  await expect(page.getByText('Piszesz po polsku · Klient otrzyma po angielsku')).toBeVisible();
  const latest = page.locator('.am-message').last();
  await expect(latest).toContainText('przewidywany czas dostawy');
  await latest.getByRole('button', { name: 'Pokaż oryginał' }).click();
  await expect(latest).toContainText('estimated delivery time');
  await page.getByRole('button', { name: 'Wstaw odpowiedź', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Sprawdzenie informacji/ }).click();
  const english = page.getByRole('textbox', { name: 'Odpowiedź po angielsku do wysłania' });
  await expect(english).toHaveValue(/Thank you for your message/);
  await english.fill('Thank you! I will check the details.');
  await page.locator('#ebay-reply').press('Control+Enter');
  await expect(page.locator('.am-message-own').last()).toContainText('Thank you! I will check the details.');
  await expect(page.locator('#ebay-reply')).toHaveValue('');
  expect(remote).toEqual([]);
});

test('translation rejects stale results, retains edits across threads and blocks failures and long replies', async ({ page }) => {
  await page.route('**/src/components/AllegroMessages.tsx*', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replaceAll('isLocalPreview()', 'false') });
  });
  await page.route('**/src/lib/auth.ts*', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace('async function authenticatedFetch(url, init = {}) {', 'async function authenticatedFetch(url, init = {}) { return fetch(url, init);') });
  });
  const sends: string[] = [];
  const requests: string[] = [];
  let releaseFirst: (() => void) | undefined;
  let failed = false;
  await page.route('**/v1/admin/**', async route => {
    const request = route.request();
    if (request.url().includes('/message-translations')) {
      const { text, target } = request.postDataJSON(); requests.push(`${target}:${text}`);
      if (target === 'pl') return route.fulfill({ json: { text: 'Czy przesyłka dotrze jutro?', sourceLanguage: 'en' } });
      if (text === 'Pierwszy szkic') await new Promise<void>(resolve => { releaseFirst = resolve; });
      if (text === 'Błąd' && !failed) { failed = true; return route.fulfill({ status: 502, json: { error: 'Błąd tłumacza' } }); }
      return route.fulfill({ json: { text: text === 'Długi' ? 'x'.repeat(2001) : `English: ${text}`, sourceLanguage: 'pl' } });
    }
    if (request.url().includes('/messaging/')) {
      if (request.method() === 'POST') { sends.push(request.postDataJSON().text); return route.fulfill({ json: { id: 'sent' } }); }
      if (request.url().includes('/messages?')) return route.fulfill({ json: { messages: [{ id: 'm1', text: 'Will it arrive tomorrow?', author: { login: request.url().includes('/t2/') ? 'buyer_two' : 'buyer_one' }, createdAt: '2026-12-18T10:00:00Z' }] } });
      return route.fulfill({ json: { threads: ['one', 'two'].map((suffix, index) => ({ id: `t${index + 1}`, interlocutor: { login: `buyer_${suffix}` }, read: false })) } });
    }
    return route.fulfill({ json: {} });
  });
  await page.goto('/admin/wiadomosci/allegro');
  const source = page.locator('#am-reply');
  const send = page.getByRole('button', { name: 'Wyślij po angielsku', exact: true });
  const english = page.getByRole('textbox', { name: 'Angielska odpowiedź do wysłania' });
  await expect(send).toBeVisible();
  await source.fill('Pierwszy szkic');
  await expect.poll(() => !!releaseFirst).toBe(true);
  await source.fill('Drugi szkic');
  await source.press('Control+Enter');
  expect(sends).toEqual([]);
  await expect(english).toHaveValue('English: Drugi szkic');
  releaseFirst!();
  await expect(english).toHaveValue('English: Drugi szkic');
  await english.fill('My reviewed reply.');
  await page.getByRole('button', { name: 'Następna rozmowa', exact: true }).click();
  await expect(page.getByLabel('Odpowiedź do buyer_two')).toBeVisible();
  await expect(source).toHaveValue('');
  await page.getByRole('button', { name: 'Poprzednia rozmowa', exact: true }).click();
  await expect(english).toHaveValue('My reviewed reply.');
  expect(requests.filter(value => value === 'pl:Will it arrive tomorrow?')).toHaveLength(1);
  await source.fill('Błąd');
  await expect(page.getByText('Błąd tłumacza', { exact: true })).toBeVisible();
  await expect(send).toBeDisabled();
  await page.getByRole('button', { name: 'Ponów', exact: true }).click();
  await expect(english).toHaveValue('English: Błąd');
  await source.fill('Długi');
  await expect(page.getByText(/Tłumaczenie przekracza 2000/)).toBeVisible();
  await expect(send).toBeDisabled();
  await english.fill('Final reviewed reply.');
  await source.press('Control+Enter');
  await expect.poll(() => sends).toEqual(['Final reviewed reply.']);
});

test('translated composer fits small screens and manual language selection persists', async ({ page }) => {
  await page.goto('/demo/wiadomosci/ebay');
  await page.getByRole('button', { name: 'Wstaw odpowiedź', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Sprawdzenie informacji/ }).click();
  await expect(page.getByRole('textbox', { name: 'Odpowiedź po angielsku do wysłania' })).toHaveValue(/Thank you/);
  for (const theme of ['light', 'dark']) {
    await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
    for (const width of [1440, 1024, 768, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
      await expect.poll(() => page.locator('.am-history').evaluate(element => element.scrollHeight - element.scrollTop - element.clientHeight)).toBeLessThan(3);
    }
  }
  await expect(page.getByRole('button', { name: 'Pokaż podgląd', exact: true })).toBeVisible();
  expect(await page.locator('.am-composer-footer button[type="submit"]').evaluate(element => element.getBoundingClientRect().bottom <= innerHeight)).toBe(true);
  await page.getByRole('button', { name: 'Pokaż podgląd', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Angielska odpowiedź do wysłania' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Język rozmowy' }).press('ArrowDown');
  await page.getByRole('option', { name: 'Bez tłumaczenia', exact: true }).click();
  await page.reload();
  await expect(page.locator('#ebay-reply')).toBeVisible();
  await expect(page.locator('.am-language-controls .ant-select-selection-item')).toHaveText('Bez tłumaczenia');
  await expect(page.locator('.am-reply-translation')).toHaveCount(0);
});
