import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { createLocalTranslationMiddleware } from '../scripts/local-message-translations.mjs';

test('own reply uses local translation and is added only to the demo conversation', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', request => { if (/\/v1\/admin\//.test(request.url())) requests.push(request.url()); });
  let translated = '';
  await page.route('**/__local/ai/message-translations', route => {
    const body = route.request().postDataJSON();
    if (body.target === 'pl') return route.fulfill({ json: { text: 'Szacowany czas dostawy to ok 7 dni', sourceLanguage: 'en' } });
    translated = body.text;
    return route.fulfill({ json: { text: 'Estimated delivery time is about 7 days.', sourceLanguage: 'pl' } });
  });
  await page.goto('/demo/wiadomosci/ebay');
  await page.locator('#ebay-reply').fill('Szacowany czas dostawy to ok 7 dni');
  const preview = page.getByRole('textbox', { name: 'Odpowiedź po angielsku do wysłania', exact: true });
  await expect(preview).toHaveValue('Estimated delivery time is about 7 days.');
  expect(translated).toBe('Szacowany czas dostawy to ok 7 dni');
  await page.getByRole('button', { name: 'Dodaj po angielsku w demo', exact: true }).click();
  await expect(page.locator('#ebay-reply')).toHaveValue('');
  const added = page.locator('.am-message-own').last();
  await added.getByRole('button', { name: 'Pokaż oryginał' }).click();
  await expect(added).toContainText('Estimated delivery time is about 7 days.');
  expect(requests).toEqual([]);
});

test('responder form configures local translation and AI drafts without browser credential storage', async ({ page }) => {
  const calls: Array<{ kind: string; config: any }> = [];
  const middleware = createLocalTranslationMiddleware({
    apiKey: '', model: 'test-model',
    translate: async (_input: unknown, config: unknown) => { calls.push({ kind: 'translation', config }); return { text: 'Estimated delivery time is about 7 days.', sourceLanguage: 'pl' }; },
    generateReply: async (_input: unknown, config: unknown) => { calls.push({ kind: 'draft', config }); return { reply: 'Szacowany czas dostawy to ok 7 dni' }; },
  });
  const server = createServer((req, res) => { void middleware(req, res, () => { res.writeHead(404); res.end(); }); });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing local test server');
  const base = `http://127.0.0.1:${address.port}`;
  try {
    // Keep the real form, preview routing and server middleware; replace only the AI provider.
    await page.route('**/__local/ai/*', async route => {
      const request = route.request();
      const response = await fetch(`${base}${new URL(request.url()).pathname}`, {
        method: request.method(), headers: { 'Content-Type': 'application/json' }, body: request.postData() || undefined,
      });
      await route.fulfill({ status: response.status, contentType: 'application/json', body: await response.text() });
    });
    const key = 'fixture-ui-responder-key-12345';
    await page.goto('/demo/email-responder');
    await expect(page.getByText('Lokalny test AI', { exact: true })).toBeVisible();
    await page.getByLabel('Klucz API Email responder', { exact: true }).fill(key);
    await page.getByLabel('Model odpowiedzi', { exact: true }).fill('test-model');
    await page.getByLabel('Instrukcje dla AI', { exact: true }).fill('Pisz krótko.');
    const history = page.getByLabel('Przykłady rozmów', { exact: true });
    await history.fill('Ręcznie wpisana rozmowa.');
    const chooserPromise = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Wczytaj plik', exact: true }).click();
    await (await chooserPromise).setFiles({ name: 'rozmowy.txt', mimeType: 'text/plain', buffer: Buffer.from('Klient: Proszę o fakturę.\nSklep: Proszę podać dane.') });
    await expect(history).toHaveValue('Klient: Proszę o fakturę.\nSklep: Proszę podać dane.');
    await page.locator('input[type="file"]').setInputFiles({ name: 'za-duzy.txt', mimeType: 'text/plain', buffer: Buffer.alloc(200001, 'a') });
    await expect(page.getByText('Plik może mieć maksymalnie 200 KB.', { exact: true })).toBeVisible();
    await expect(history).toHaveValue('Klient: Proszę o fakturę.\nSklep: Proszę podać dane.');
    await page.getByRole('button', { name: 'Dodaj typową odpowiedź' }).click();
    await page.getByLabel('Temat lub sytuacja 1', { exact: true }).fill('Faktura');
    await page.getByLabel('Treść odpowiedzi 1', { exact: true }).fill('Proszę podać dane do faktury.');
    await page.getByRole('button', { name: 'Dodaj typową odpowiedź' }).click();
    await page.getByLabel('Temat lub sytuacja 2', { exact: true }).fill('Do usunięcia');
    await page.getByRole('button', { name: 'Usuń odpowiedź 2' }).click();
    await page.getByRole('button', { name: /Zapisz konfigurację/ }).click();
    await expect(page.getByText(/Konfiguracja działa lokalnie/)).toBeVisible();
    await expect(page.getByLabel('Klucz API Email responder', { exact: true })).toHaveValue('');
    await page.reload();
    await expect(page.getByText('Klucz zapisany', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Instrukcje dla AI', { exact: true })).toHaveValue('Pisz krótko.');
    await expect(history).toHaveValue('Klient: Proszę o fakturę.\nSklep: Proszę podać dane.');
    await expect(page.getByText('rozmowy.txt', { exact: true })).toBeVisible();
    await history.fill('Poprawiona ręcznie historia.');
    await expect(page.getByLabel('Temat lub sytuacja 1', { exact: true })).toHaveValue('Faktura');
    await expect(page.getByLabel('Treść odpowiedzi 1', { exact: true })).toHaveValue('Proszę podać dane do faktury.');
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByLabel('Model odpowiedzi', { exact: true }).fill('test-model-2');
    await page.getByRole('button', { name: /Zapisz konfigurację/ }).click();
    await expect(page.getByText(/Konfiguracja działa lokalnie/)).toBeVisible();
    expect(await page.evaluate(() => JSON.stringify({ local: localStorage, session: sessionStorage }))).not.toContain(key);
    await page.reload();
    await expect(history).toHaveValue('Poprawiona ręcznie historia.');
    await page.goto('/demo/wiadomosci/ebay');
    await page.getByRole('button', { name: /Napisz z AI/ }).click();
    await expect(page.locator('#ebay-reply')).toHaveValue('Szacowany czas dostawy to ok 7 dni');
    await expect(page.getByRole('textbox', { name: 'Odpowiedź po angielsku do wysłania', exact: true })).toHaveValue('Estimated delivery time is about 7 days.');
    expect(calls.find(call => call.kind === 'draft')?.config).toEqual({ apiKey: key, model: 'test-model-2', responderPrompt: 'Pisz krótko.', responderExamples: [{ topic: 'Faktura', reply: 'Proszę podać dane do faktury.' }] });
    expect(calls.find(call => call.kind === 'translation')?.config).toEqual({ apiKey: key, model: 'test-model-2' });
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});
