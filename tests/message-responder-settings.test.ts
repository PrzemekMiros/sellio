import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

const records = new Map<string, unknown>();
mock.module('../netlify/lib/app-store.ts', { namedExports: { getStore: () => ({ get: async (key: string) => records.get(key) || null, setJSON: async (key: string, value: unknown) => { records.set(key, value); } }) } });
process.env.SELLIO_AI_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
const ai = await import('../netlify/lib/ai-descriptions.ts');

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
    assert.equal(JSON.parse(body.input).brandStyle, 'Nowy styl');
    return Response.json({ output_text: JSON.stringify({ reply: 'Szkic odpowiedzi' }) });
  }) as typeof fetch;
  const reply = await ai.generateMessageReply(scope, { recipient: 'klient', messages: [{ text: 'Pytanie' }] }, fetcher);
  assert.equal(reply.reply, 'Szkic odpowiedzi');
  assert.equal((await ai.aiStatus(scope)).model, 'changed-product-model');
  assert.equal((await ai.messageResponderSettings(scope)).model, 'reply-model');
});
