import { test, expect } from '@playwright/test';

test('live Allegro skips translation API for Polish messages and language detection', async ({ page }) => {
  await page.route('**/src/components/AllegroMessages.tsx*', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replaceAll('isLocalPreview()', 'false').replace('useState(initialPreview)', 'useState(false)').replace('setPreview(initialPreview || false)', 'setPreview(false)') });
  });
  await page.route('**/src/lib/auth.ts*', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace('async function authenticatedFetch(url, init = {}) {', 'async function authenticatedFetch(url, init = {}) { return fetch(url, init);') });
  });
  const translations: string[] = [];
  const texts = ['Dzień dobry, kiedy dotrze przesyłka?', 'Dzien dobry, kiedy bedzie dostawa?', 'Dziękuję!'];
  await page.route('**/v1/admin/**', route => {
    const url = route.request().url();
    if (url.includes('/message-translations')) {
      translations.push(route.request().postDataJSON().text);
      return route.fulfill({ status: 409, json: { error: 'AI is not configured' } });
    }
    if (url.includes('/messages?')) return route.fulfill({ json: { messages: texts.map((text, index) => ({ id: `m${index}`, text, author: { login: 'buyer' }, createdAt: `2026-12-18T10:0${index}:00Z` })) } });
    if (url.includes('/messaging/threads')) return route.fulfill({ json: { threads: [{ id: 't1', interlocutor: { login: 'buyer' }, read: true }] } });
    return route.fulfill({ json: {} });
  });
  await page.goto('/admin/wiadomosci/allegro');
  await expect(page.locator('.am-message')).toHaveCount(3);
  await expect(page.locator('.am-message-languages')).toHaveCount(3);
  for (const text of texts) await expect(page.locator('.am-history')).toContainText(text);
  await page.locator('#am-reply').fill('Tak, zamówienie wyślemy dzisiaj.');
  await expect(page.getByRole('button', { name: 'Wyślij odpowiedź', exact: true })).toBeEnabled();
  await expect(page.locator('.am-translation-status, .am-translation-error, .am-reply-translation')).toHaveCount(0);
  expect(translations).toEqual([]);
});

for (const channel of ['allegro', 'ebay']) {
  for (const [label, adverb, greeting, flag] of [
    ['Węgierski', 'po węgiersku', 'Köszönöm az üzenetét'],
    ['Słowacki', 'po słowacku', 'Ďakujem za správu', 'sk'],
    ['Rumuński', 'po rumuńsku', 'Vă mulțumesc pentru mesaj', 'ro'],
    ['Niderlandzki', 'po niderlandzku', 'Bedankt voor uw bericht', 'nl'],
    ['Ukraiński', 'po ukraińsku', 'Дякую за повідомлення', 'ua'],
    ['Bułgarski', 'po bułgarsku', 'Благодаря за съобщението', 'bg'],
    ['Litewski', 'po litewsku', 'Dėkoju už žinutę', 'lt'],
    ['Szwedzki', 'po szwedzku', 'Tack för ditt meddelande', 'se'],
    ['Portugalski', 'po portugalsku', 'Agradeço a sua mensagem', 'pt'],
    ['Czeski', 'po czesku', 'Děkuji za zprávu'],
  ]) test(`${channel}: ${label} replies translate, persist the language and display the incoming language`, async ({ page }) => {
    await page.goto(`/demo/wiadomosci/${channel}`);
    await page.getByRole('combobox', { name: 'Język rozmowy' }).press('ArrowDown');
    await page.getByRole('option', { name: `${label} · piszę po polsku`, exact: true }).click();
    await page.getByRole('button', { name: 'Wstaw', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: /^Sprawdzenie informacji/ }).click();
    await expect(page.getByRole('textbox', { name: `Odpowiedź ${adverb} do wysłania` })).toHaveValue(new RegExp(greeting));
    await page.getByRole('button', { name: `Dodaj ${adverb} w demo`, exact: true }).click();
    const sent = page.locator('.am-message-own').last();
    await expect(sent).toContainText('Dziękuję za wiadomość');
    await expect(sent.locator(`[title="Język: ${label}"]`)).toBeVisible();
    if (flag) {
      const image = sent.locator(`img[src="/images/message-flags/${flag}.svg"]`);
      await expect(image).toBeVisible();
      await expect.poll(() => image.evaluate(node => (node as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    }
    await sent.getByRole('button', { name: 'Pokaż oryginał' }).click();
    await expect(sent).toContainText(greeting);
    await page.reload();
    await expect(page.locator('.am-language-controls .ant-select-selection-item')).toHaveText(`${label} · piszę po polsku`);
  });
}

for (const channel of ['allegro', 'ebay']) {
  test(`${channel}: Spanish replies translate, persist the language and display the incoming language`, async ({ page }) => {
    await page.goto(`/demo/wiadomosci/${channel}`);
    await page.getByRole('combobox', { name: 'Język rozmowy' }).press('ArrowDown');
    await page.getByRole('option', { name: 'Hiszpański · piszę po polsku', exact: true }).click();
    await page.getByRole('button', { name: 'Wstaw', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: /^Sprawdzenie informacji/ }).click();
    await expect(page.getByRole('textbox', { name: 'Odpowiedź po hiszpańsku do wysłania' })).toHaveValue(/Gracias por su mensaje/);
    await page.getByRole('button', { name: 'Dodaj po hiszpańsku w demo', exact: true }).click();
    const sent = page.locator('.am-message-own').last();
    await expect(sent).toContainText('Dziękuję za wiadomość');
    await expect(sent.locator('[title="Język: Hiszpański"]')).toBeVisible();
    await sent.getByRole('button', { name: 'Pokaż oryginał' }).click();
    await expect(sent).toContainText('Gracias por su mensaje');
    await page.reload();
    await expect(page.locator('.am-language-controls .ant-select-selection-item')).toHaveText('Hiszpański · piszę po polsku');
  });
}

test('Allegro English demo conversation translates locally and previews an English reply', async ({page}) => {
  const translationRequests: string[] = [];
  page.on('request', request => { if (request.url().includes('/message-translations')) translationRequests.push(request.url()); });
  await page.goto('/demo/wiadomosci/allegro');
  await expect(page.locator('#am-reply')).toBeEnabled();
  await page.getByRole('button', {name:'Wybierz rozmowę',exact:true}).click();
  await page.getByRole('dialog', {name:'Rozmowy',exact:true}).getByRole('button', {name:/alex_uk/}).click();
  const incoming = page.locator('.am-message').last();
  await expect(page.locator('.am-message')).toHaveCount(3);
  await expect(incoming).toContainText('przewidywany czas dostawy');
  await incoming.getByRole('button', {name:'Pokaż oryginał'}).click();
  await expect(incoming).toContainText('estimated delivery time to the UK');
  await page.getByRole('button', {name:'Wstaw',exact:true}).click();
  await page.getByRole('dialog').getByRole('button', {name:/^Sprawdzenie informacji/}).click();
  await expect(page.getByRole('textbox', {name:'Odpowiedź po angielsku do wysłania'})).toHaveValue(/Thank you for your message/);
  await expect(page.getByRole('button', {name:'Dodaj po angielsku w demo',exact:true})).toBeEnabled();
  expect(translationRequests).toEqual([]);
});

test('Polish Allegro messages keep their text and replies need no translation', async ({page}) => {
  await page.goto('/demo/wiadomosci/allegro');
  const incoming = page.locator('.am-message').last();
  await expect(incoming).toContainText('Dzień dobry! Czy zamówienie zostanie wysłane jeszcze dzisiaj?');
  await expect(incoming.getByRole('button', {name:'Pokaż oryginał'})).toHaveCount(0);
  await page.locator('#am-reply').fill('Tak, zamówienie wyślemy dzisiaj.');
  const send = page.getByRole('button', {name:'Dodaj odpowiedź w demo',exact:true});
  await expect(send).toBeEnabled();
  await expect(page.locator('.am-reply-translation')).toHaveCount(0);
  await send.click();
  await expect(page.locator('.am-message-own').last()).toContainText('Tak, zamówienie wyślemy dzisiaj.');
});

test('English demo shows Polish incoming text, sends the reviewed translation and stays local', async ({ page }) => {
  const remote: string[] = [];
  page.on('request', request => { if (/\/v1\/admin\/(ai|allegro|ebay)\//.test(request.url())) remote.push(request.url()); });
  await page.goto('/demo/wiadomosci/ebay');
  await expect(page.getByRole('button', { name: 'Dodaj po angielsku w demo', exact: true })).toBeVisible();
  const latest = page.locator('.am-message').last();
  await expect(latest).toContainText('przewidywany czas dostawy');
  await latest.getByRole('button', { name: 'Pokaż oryginał' }).click();
  await expect(latest).toContainText('estimated delivery time');
  await page.getByRole('button', { name: 'Wstaw', exact: true }).click();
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
    await route.fulfill({ response, body: (await response.text()).replaceAll('isLocalPreview()', 'false').replace('useState(initialPreview)', 'useState(false)').replace('setPreview(initialPreview || false)', 'setPreview(false)') });
  });
  await page.route('**/src/lib/auth.ts*', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace('async function authenticatedFetch(url, init = {}) {', 'async function authenticatedFetch(url, init = {}) { return fetch(url, init);') });
  });
  const sends: string[] = [];
  const requests: string[] = [];
  let releaseHistory!: () => void;
  const historyGate = new Promise<void>(resolve => { releaseHistory = resolve; });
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
      if (request.url().includes('/messages?')) {
        if (request.url().includes('/t2/') && !request.url().includes('limit=1')) await historyGate;
        const buyer = request.url().includes('/t2/') ? 'buyer_two' : 'buyer_one';
        return route.fulfill({ json: { messages: [
          { id: 'attachment-buyer', text: '  \n ', author: { login: buyer }, createdAt: '2026-12-18T10:02:00Z', attachments: [{ fileName: 'photo.jpg' }] },
          { id: 'attachment-seller', text: '', author: { login: 'seller' }, createdAt: '2026-12-18T10:01:00Z', attachments: [{ fileName: 'invoice.jpg' }] },
          { id: 'm1', text: 'Will it arrive tomorrow?', author: { login: buyer }, createdAt: '2026-12-18T10:00:00Z' },
        ] } });
      }
      return route.fulfill({ json: { threads: ['one', 'two'].map((suffix, index) => ({ id: `t${index + 1}`, interlocutor: { login: `buyer_${suffix}` }, read: false })) } });
    }
    return route.fulfill({ json: {} });
  });
  await page.goto('/admin/wiadomosci/allegro');
  const source = page.locator('#am-reply');
  const send = page.getByRole('button', { name: 'Wyślij po angielsku', exact: true });
  const english = page.getByRole('textbox', { name: 'Odpowiedź po angielsku do wysłania' });
  await expect(send).toBeVisible();
  for (const file of ['photo.jpg', 'invoice.jpg']) {
    const attachmentMessage = page.locator('.am-message').filter({ hasText: file });
    await expect(attachmentMessage).toBeVisible();
    await expect(attachmentMessage.locator('.am-translation-error, .am-translation-status, .am-message-languages, p')).toHaveCount(0);
  }
  expect(requests.some(value => !value.slice(value.indexOf(':') + 1).trim())).toBe(false);
  const incoming = page.locator('.am-message').first();
  await expect(incoming).toContainText('Czy przesyłka dotrze jutro?');
  await incoming.getByRole('button', { name: 'Pokaż oryginał' }).click();
  await expect(incoming).toContainText('Will it arrive tomorrow?');
  await incoming.getByRole('button', { name: 'Pokaż tłumaczenie' }).click();
  await expect(incoming).toContainText('Czy przesyłka dotrze jutro?');
  await source.fill('Pierwszy szkic');
  await expect.poll(() => !!releaseFirst).toBe(true);
  await expect(page.getByRole('status', { name: 'Aktualizuję tłumaczenie' })).toBeVisible();
  await expect(page.locator('.am-composer .ant-skeleton')).toHaveCount(0);
  const previewHeight = () => page.locator('.am-reply-translation').evaluate(el => el.getBoundingClientRect().height);
  const pendingHeight = await previewHeight();
  await source.fill('Drugi szkic');
  await source.press('Control+Enter');
  expect(sends).toEqual([]);
  await expect(english).toHaveValue('English: Drugi szkic');
  await expect.poll(async () => Math.abs(await previewHeight() - pendingHeight)).toBeLessThan(3);
  releaseFirst!();
  await expect(english).toHaveValue('English: Drugi szkic');
  await english.fill('My reviewed reply.');
  await page.getByRole('button', { name: 'Następna rozmowa', exact: true }).click();
  const historyLoader = page.locator('.am-history').getByRole('status', { name: 'Wczytywanie historii rozmowy' });
  await expect(historyLoader).toBeVisible();
  const composerLoader = page.getByRole('status', { name: 'Wczytywanie formularza odpowiedzi' });
  await expect(composerLoader).toHaveCount(0);
  const composer = page.locator('.am-composer');
  await expect(source).toBeVisible();
  await expect(source).toBeDisabled();
  await expect(send).toBeDisabled();
  await expect(composer.locator('.ant-skeleton')).toHaveCount(0);
  const left = (await historyLoader.boundingBox())!;
  const right = (await composer.boundingBox())!;
  expect(Math.abs(left.x + left.width - right.x)).toBeLessThan(1);
  expect(right.y).toBe(left.y);
  expect(right.height).toBe(left.height);
  const viewport = page.viewportSize()!;
  await page.setViewportSize({ width: 390, height: 900 });
  const top = (await historyLoader.boundingBox())!;
  const bottom = (await composer.boundingBox())!;
  expect(Math.abs(top.y + top.height - bottom.y)).toBeLessThan(1);
  expect(bottom.width).toBe(top.width);
  await page.setViewportSize(viewport);
  releaseHistory();
  await expect(page.getByLabel('Odpowiedź do buyer_two')).toBeVisible();
  await expect(historyLoader).toHaveCount(0);
  await expect(composerLoader).toHaveCount(0);
  expect(Math.abs((await page.locator('.am-composer').boundingBox())!.x - right.x)).toBeLessThan(1);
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
  await page.getByRole('button', { name: 'Wstaw', exact: true }).click();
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
  await expect(page.getByRole('textbox', { name: 'Odpowiedź po angielsku do wysłania' })).toBeVisible();
  await page.locator('.am-composer-footer button[type="submit"]').scrollIntoViewIfNeeded();
  expect(await page.locator('.am-composer-footer button[type="submit"]').evaluate(element => element.getBoundingClientRect().bottom <= innerHeight)).toBe(true);
  await page.getByRole('combobox', { name: 'Język rozmowy' }).press('ArrowDown');
  await page.getByRole('option', { name: 'Bez tłumaczenia', exact: true }).click();
  await page.reload();
  await expect(page.locator('#ebay-reply')).toBeVisible();
  await expect(page.locator('.am-language-controls .ant-select-selection-item')).toHaveText('Bez tłumaczenia');
  await expect(page.locator('.am-reply-translation')).toHaveCount(0);
});
