import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { createLocalTranslationMiddleware } from '../scripts/local-message-translations.mjs';
import { demoMessageCommerceContext } from '../src/lib/demo-message-commerce-context.mjs';

test('localhost drafts receive the same demo purchases as the panel, never client-supplied orders', async t => {
  const calls = [];
  const middleware = createLocalTranslationMiddleware({
    apiKey: 'fixture-secret', model: 'fixture-model',
    generateReply: async (input, config, commerce) => { calls.push(commerce); return { reply: 'Szkic' }; },
  });
  const server = createServer((req, res) => middleware(req, res, () => { res.writeHead(404); res.end(); }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/__local/ai/message-replies`;
  for (const marketplace of ['ebay', 'allegro']) {
    const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ marketplace, threadId: 'demo-thread', orderContext: { orders: [{ status: 'FORGED' }] } }) });
    assert.equal(response.status, 200);
    assert.deepEqual(calls.at(-1), demoMessageCommerceContext(marketplace));
  }
  assert.equal(calls[0].orders[0].status, 'FULFILLED');
  assert.equal(calls[0].orders[0].related, false);
  assert.equal(calls[0].orders[0].products[0].name, 'Przykładowy produkt');
  assert.match(calls[0].scope, /demonstracyjne/);
});

test('localhost translator validates requests and keeps credentials server-side', async t => {
  const calls = [];
  const middleware = createLocalTranslationMiddleware({
    apiKey: 'fixture-secret', model: 'fixture-model',
    translate: async (input, config) => { calls.push({ input, config }); return { text: 'Delivery takes about 7 days.', sourceLanguage: 'pl' }; },
  });
  const server = createServer((req, res) => middleware(req, res, () => { res.writeHead(404); res.end(); }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const url = `${origin}/__local/ai/message-translations`;
  const init = { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify({ text: 'Szacowany czas dostawy to ok 7 dni', target: 'en' }) };
  const response = await fetch(url, init);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const result = await response.text();
  assert.match(result, /7 days/);
  assert.ok(!result.includes('fixture-secret'));
  assert.deepEqual(calls[0], { input: JSON.parse(init.body), config: { apiKey: 'fixture-secret', model: 'fixture-model' } });
  assert.equal((await fetch(url, { ...init, headers: { ...init.headers, Origin: 'https://example.org' } })).status, 403);
  const foreignHostStatus = await new Promise(resolve => {
    const req = request(url, { method: 'POST', headers: { ...init.headers, Host: 'example.org' } }, res => { res.resume(); resolve(res.statusCode); });
    req.end(init.body);
  });
  assert.equal(foreignHostStatus, 403);
  assert.equal((await fetch(url)).status, 405);
  assert.equal((await fetch(url, { ...init, body: '{' })).status, 400);
  assert.equal((await fetch(url, { ...init, body: 'x'.repeat(64001) })).status, 413);
  assert.equal(calls.length, 1);
});

test('missing local credentials give setup instructions without calling a provider', async t => {
  const middleware = createLocalTranslationMiddleware({ translate: () => assert.fail('Unexpected translation') });
  const server = createServer((req, res) => middleware(req, res, () => { res.writeHead(404); res.end(); }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/__local/ai/message-translations`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /Email responder/);
});

test('responder form settings are retained in server memory and used by translation and drafts', async t => {
  const calls = [];
  const middleware = createLocalTranslationMiddleware({
    model: 'gpt-5-mini',
    translate: async (input, config) => { calls.push({ kind: 'translation', input, config }); return { text: 'Translated', sourceLanguage: 'pl' }; },
    generateReply: async (input, config) => { calls.push({ kind: 'draft', input, config }); return { reply: 'Szkic' }; },
  });
  const server = createServer((req, res) => middleware(req, res, () => { res.writeHead(404); res.end(); }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/__local/ai/`;
  const put = body => fetch(`${base}message-settings`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const initial = await (await fetch(`${base}message-settings`)).json();
  assert.equal(initial.configured, false);
  assert.equal(initial.model, 'gpt-6.1-terra');
  const key = 'fixture-local-responder-key-12345';
  const examples = [{ topic: 'Faktura', reply: 'Proszę podać dane do faktury.' }];
  const saved = await put({ apiKey: key, model: 'test-model', prompt: 'Pisz uprzejmie.', examples });
  assert.equal(saved.status, 200);
  assert.ok(!(await saved.text()).includes(key));
  assert.equal((await put({ apiKey: '', model: 'test-model-2', prompt: 'Pisz krótko.' })).status, 200);
  assert.equal((await put({ apiKey: '', model: 'bad model' })).status, 422);
  const settings = await (await fetch(`${base}message-settings`)).json();
  assert.equal(settings.model, 'test-model-2');
  assert.equal(settings.prompt, 'Pisz krótko.');
  assert.deepEqual(settings.examples, examples);
  assert.equal((await put({ examples: [{ topic: '', reply: 'Tekst' }] })).status, 422);
  assert.equal(settings.configured, true);
  assert.equal(settings.keyHint, '••••2345');
  assert.equal(settings.apiKey, undefined);
  for (const path of ['message-translations', 'message-replies']) {
    assert.equal((await fetch(`${base}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 200);
  }
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].config, { apiKey: key, model: 'test-model-2' });
  assert.deepEqual(calls[1].config, { apiKey: key, model: 'test-model-2', responderPrompt: 'Pisz krótko.', responderExamples: examples });
});
