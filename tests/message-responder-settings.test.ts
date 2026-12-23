import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { replyLanguages } from '../src/lib/message-languages.ts';
import { isPolishMessage } from '../src/lib/polish-message.mjs';
import { replyTemplates } from '../src/components/messages/reply-templates.ts';

const records = new Map<string, unknown>();
mock.module('../backend/lib/app-store.ts', { namedExports: { getStore: () => ({ get: async (key: string) => records.get(key) || null, setJSON: async (key: string, value: unknown) => { records.set(key, value); } }) } });
process.env.SELLIO_AI_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
const ai = await import('../backend/lib/ai-descriptions.ts');

test('Polish input needs neither AI credentials nor provider calls when target is Polish', async () => {
  const fetcher = (async () => { throw new Error('Unexpected AI request'); }) as typeof fetch;
  for (const text of ['Dzień dobry, kiedy dotrze przesyłka?', 'Dzien dobry, kiedy bedzie dostawa?', 'Dziękuję!']) {
    assert.deepEqual(await ai.translateMessageText({ text, target: 'pl' }, null, fetcher), { text, sourceLanguage: 'pl' });
  }
  await assert.rejects(() => ai.translateMessageText({ text: 'Dziękuję!', target: 'en' }, null, fetcher), /Email responder/);
});

test('draft receives verified products and status, preserves ambiguity and ignores client commerce data', async () => {
  const credentials = { apiKey: 'fixture-secret-1234567890', model: 'test-model' };
  const input = { recipient: 'buyer', messages: [{ author: 'buyer', text: 'Czy wysłano produkt?' }], orderContext: { status: 'DELIVERED' }, commerce: { orders: [] } };
  const commerce = {
    scope: 'Zamówienia kupującego', nextOffset: 20, warnings: ['Niepełne dane'], products: [],
    orders: [
      { id: 'order-1', related: true, status: 'SENT', products: [{ id: '123', name: 'Lampa biurkowa', sku: 'LAMP-01', quantity: 2, imageUrl: 'https://private.example/image' }] },
      { id: 'order-2', related: false, products: [{ id: '124', name: 'Żarówka', quantity: 1 }] },
    ],
  };
  for (const verified of [commerce, undefined]) {
    await ai.generateMessageReplyText(input, credentials, (async (_url, init) => {
      const request = JSON.parse(String(init?.body));
      const payload = JSON.parse(request.input);
      if (verified) {
        assert.equal(payload.orderContext.orders[0].status, 'SENT');
        assert.deepEqual(payload.orderContext.orders[0].products, [{ id: '123', name: 'Lampa biurkowa', sku: 'LAMP-01', quantity: 2 }]);
        assert.equal(payload.orderContext.orders[0].relatedToConversation, true);
        assert.equal(payload.orderContext.orders[1].relatedToConversation, false);
        assert.equal(payload.orderContext.orders[1].status, null);
        assert.equal(payload.orderContext.incomplete, true);
        assert.deepEqual(payload.orderContext.warnings, ['Niepełne dane']);
        assert.ok(!request.input.includes('private.example'));
        assert.match(request.instructions, /ambiguous/);
      } else assert.equal(payload.orderContext, null);
      assert.ok(!request.input.includes('DELIVERED'));
      return Response.json({ output_text: JSON.stringify({ reply: 'Zamówienie zostało wysłane.' }) });
    }) as typeof fetch, verified);
  }
});

test('reply patterns persist, validate, and enter drafts but never translations', async () => {
  const scope = 'reply-patterns';
  const examples = [{ topic: 'Faktura', reply: 'Proszę podać dane do faktury na biuro@example.com.' }];
  await ai.saveMessageResponderSettings(scope, { apiKey: 'fixture-responder-key-1234567', model: 'test-model', examples });
  assert.deepEqual((await ai.messageResponderSettings(scope)).examples, examples);
  await ai.saveMessageResponderSettings(scope, { prompt: 'Pisz krótko.' });
  assert.deepEqual((await ai.messageResponderSettings(scope)).examples, examples);
  await ai.generateMessageReply(scope, { recipient: 'buyer', messages: [{ author: 'buyer', text: 'Proszę o fakturę' }] }, (async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    assert.deepEqual(JSON.parse(body.input).replyExamples, [{ topic: 'Faktura', reply: 'Proszę podać dane do faktury na [email].' }]);
    return Response.json({ output_text: JSON.stringify({ reply: 'Proszę podać dane do faktury.' }) });
  }) as typeof fetch);
  await ai.translateMessage(scope, { text: 'Dziękuję', target: 'en' }, (async (_url, init) => {
    assert.equal(JSON.stringify(JSON.parse(String(init?.body))).includes('replyExamples'), false);
    return Response.json({ output_text: JSON.stringify({ text: 'Thank you', sourceLanguage: 'pl' }) });
  }) as typeof fetch);
  for (const invalid of [null, {}, Array(11).fill(examples[0]), [{ topic: ' ', reply: 'Tekst' }], [{ topic: 'Temat', reply: 'x'.repeat(2001) }]]) {
    await assert.rejects(() => ai.saveMessageResponderSettings(scope, { examples: invalid }), /typowych odpowiedzi/);
  }
  assert.deepEqual((await ai.messageResponderSettings(scope)).examples, examples);
  await ai.saveMessageResponderSettings(scope, { examples: [] });
  assert.deepEqual((await ai.messageResponderSettings(scope)).examples, []);
});

test('translation explains model, billing and rate errors without exposing provider messages', async () => {
  const credentials = { apiKey: 'fixture-secret-never-return-12345', model: 'test-model' };
  const cases = [
    { status: 404, code: 'model_not_found', expected: /model nie istnieje/, resultStatus: 422 },
    { status: 429, code: 'insufficient_quota', expected: /Brak środków/, resultStatus: 422 },
    { status: 429, code: 'credit_balance_exhausted', expected: /Brak środków/, resultStatus: 422 },
    { status: 429, code: 'project_spend_limit_exceeded', expected: /limit wydatków/, resultStatus: 422 },
    { status: 429, code: 'rate_limit_exceeded', expected: /częstotliwości/, resultStatus: 429 },
    { status: 401, code: 'invalid_api_key', expected: /odrzuciło klucz/, resultStatus: 422 },
    { status: 403, code: 'permission_denied', expected: /odmówiło dostępu/, resultStatus: 422 },
    { status: 400, code: 'invalid_json_schema', expected: /HTTP 400.*Parametr: text.format.*invalid_json_schema/, resultStatus: 502 },
  ];
  for (const item of cases) {
    const fetcher = (async () => Response.json({ error: { code: item.code, param: 'text.format', message: `Private provider details: ${credentials.apiKey}` } }, { status: item.status })) as typeof fetch;
    for (const generate of [
      () => ai.translateMessageText({ text: 'Nie wiem', target: 'en' }, credentials, fetcher),
      () => ai.generateMessageReplyText({ recipient: 'buyer', messages: [{ author: 'buyer', text: 'Hello' }] }, credentials, fetcher),
    ]) await assert.rejects(generate, (error: Error & { status?: number }) => {
      assert.match(error.message, item.expected);
      assert.equal(error.status, item.resultStatus);
      assert.ok(!error.message.includes(credentials.apiKey));
      assert.ok(!error.message.includes('Private provider details'));
      return true;
    });
  }
});

test('translation preserves identifiers and uses responder credentials without brand instructions', async () => {
  const scope = 'translation-test';
  await ai.saveMessageResponderSettings(scope, { apiKey: 'test-translation-key-1234567', model: 'translation-model', prompt: 'Never use this for translations' });
  const original = 'Zamówienie AB-123 kosztuje 49,99 EUR. Link: https://example.test/AB-123';
  const translated = await ai.translateMessage(scope, { text: original, target: 'en' }, (async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    assert.equal(body.store, false);
    assert.equal(body.model, 'translation-model');
    assert.equal(JSON.stringify(body).includes('Never use this'), false);
    assert.equal((init?.headers as Record<string, string>).Authorization, 'Bearer test-translation-key-1234567');
    const input = JSON.parse(body.input);
    assert.equal(input.text.includes('AB-123'), false);
    return Response.json({ output_text: JSON.stringify({ text: input.text.replace('Zamówienie', 'Order').replace('kosztuje', 'costs'), sourceLanguage: 'pl' }) });
  }) as typeof fetch);
  assert.equal(translated.text, 'Order AB-123 costs 49,99 EUR. Link: https://example.test/AB-123');
  await assert.rejects(() => ai.translateMessage(scope, { text: original, target: 'en' }, (async () => Response.json({ output_text: JSON.stringify({ text: 'Changed number 99', sourceLanguage: 'pl' }) })) as typeof fetch), /identyfikator/);
  await assert.rejects(() => ai.translateMessage(scope, { text: 'a'.repeat(10001), target: 'en' }), /10 000/);
  await assert.rejects(() => ai.translateMessage(scope, { text: 'Hello', target: 'invalid' },
    (async () => { throw new Error('Unsupported language reached the provider'); }) as typeof fetch), /obsługiwany język/);
  await assert.rejects(() => ai.translateMessage('unconfigured', { text: 'Hello', target: 'pl' }), /Email responder/);
  await assert.rejects(() => ai.translateMessage(scope, { text: 'Hello', target: 'pl' }, (async () => Response.json({ status: 'incomplete', output_text: JSON.stringify({ text: 'Dzień dobry', sourceLanguage: 'en' }) })) as typeof fetch), /pełnego/);
});

test('every demo reply has a distinct translation that bypasses the Polish shortcut', () => {
  const seen = new Set<string>();
  for (const template of replyTemplates) {
    for (const code of replyLanguages) {
      const text = template.translations[code].trim();
      assert.ok(text && !seen.has(text), template.id + ' ' + code);
      assert.equal(isPolishMessage(text), false, template.id + ' ' + code);
      seen.add(text);
    }
  }
});

test('translation accepts all supported reply languages as source and target languages', async () => {
  const scope = 'multilingual-test';
  await ai.saveMessageResponderSettings(scope, { apiKey: 'test-translation-key-1234567', model: 'translation-model' });
  for (const language of ['en', 'cs', 'de', 'fr', 'it', 'hu', 'es', 'sk', 'ro', 'nl', 'uk', 'bg', 'lt', 'sv', 'pt']) {
    for (const target of ['pl', language]) {
      const sourceLanguage = target === 'pl' ? language : 'pl';
      const result = await ai.translateMessage(scope, { text: sourceLanguage === 'cs' ? 'Dobrý den, kdy bude objednávka na adrese?' : 'Example', target }, (async (_url, init) => {
        const body = JSON.parse(String(init?.body));
        assert.equal(JSON.parse(body.input).target, target);
        assert.ok(body.text.format.schema.properties.sourceLanguage.enum.includes(language));
        return Response.json({ output_text: JSON.stringify({ text: 'Translated example', sourceLanguage }) });
      }) as typeof fetch);
      assert.equal(result.sourceLanguage, sourceLanguage);
      assert.equal(result.text, 'Translated example');
    }
  }
});

test('message drafts use independent credentials and preserve them when editing style', async () => {
  const scope = 'responder-isolation-test';
  const productKey = 'test-product-key-1234567890';
  const replyKey = 'test-responder-key-0987654321';
  await ai.saveAISettings(scope, { apiKey: productKey, model: 'product-model', prompt: 'Opis produktu' });
  assert.equal((await ai.messageResponderSettings(scope)).configured, false);
  await assert.rejects(() => ai.generateMessageReply(scope, {}), /Email responder/);
  await assert.rejects(() => ai.saveMessageResponderSettings(scope, { model: 'reply-model' }), /klucz API/);
  const status = await ai.saveMessageResponderSettings(scope, { apiKey: replyKey, model: 'reply-model', prompt: 'Styl marki', history: 'Przykład rozmowy' });
  assert.equal(JSON.stringify(status).includes(replyKey), false);
  assert.equal(JSON.stringify(records.get(`responder:${scope}`)).includes(replyKey), false);
  await ai.saveMessageResponderSettings(scope, { apiKey: '', model: 'reply-model', prompt: 'Nowy styl' });
  await ai.saveAISettings(scope, { apiKey: productKey, model: 'changed-product-model', prompt: 'Nowy opis' });
  const fetcher = (async (_url: unknown, init: RequestInit) => {
    assert.equal((init.headers as Record<string, string>).Authorization, `Bearer ${replyKey}`);
    const body = JSON.parse(String(init.body));
    assert.equal(body.model, 'reply-model');
    assert.equal(body.store, false);
    assert.equal(JSON.parse(body.input).brandHistory, undefined);
    assert.equal(JSON.parse(body.input).recipient, undefined);
    assert.equal(JSON.parse(body.input).brandStyle, 'Nowy styl');
    return Response.json({ output_text: JSON.stringify({ reply: 'Szkic odpowiedzi' }) });
  }) as typeof fetch;
  const reply = await ai.generateMessageReply(scope, { recipient: 'klient', messages: [{ text: 'Pytanie' }] }, fetcher);
  assert.equal(reply.reply, 'Szkic odpowiedzi');
  assert.equal((await ai.aiStatus(scope)).model, 'changed-product-model');
  assert.equal((await ai.messageResponderSettings(scope)).model, 'reply-model');
});
