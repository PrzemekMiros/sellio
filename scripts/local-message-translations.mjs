import { validateResponderExamples } from '../src/lib/responder-examples.mjs';
import { loadEnv } from 'vite';
import { demoMessageCommerceContext } from '../src/lib/demo-message-commerce-context.mjs';

const endpoints = new Set(['/__local/ai/message-translations', '/__local/ai/message-settings', '/__local/ai/message-replies']);
const loopback = new Set(['localhost', '127.0.0.1', '[::1]']);

export function createLocalTranslationMiddleware({ apiKey, model, translate, generateReply }) {
  // Local testing only: credentials live in this dev server process, never in browser storage or files.
  // Migrate the retired default used by older local setup files; explicit form saves keep the chosen model.
  let settings = { apiKey: apiKey || '', model: model && model !== 'gpt-5-mini' ? model : 'gpt-6.1-terra', prompt: '', examples: [], history: '', fileName: '', updatedAt: null };
  const publicSettings = () => ({ local: true, configured: Boolean(settings.apiKey), model: settings.model,
    keyHint: settings.apiKey ? `••••${settings.apiKey.slice(-4)}` : '', prompt: settings.prompt, examples: settings.examples, history: settings.history, fileName: settings.fileName, updatedAt: settings.updatedAt });
  return async (request, response, next) => {
    const path = request.url?.split('?')[0];
    if (!endpoints.has(path)) return next();
    const reply = (status, data) => {
      response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify(data));
    };
    const host = request.headers.host;
    let url;
    try { url = new URL(`http://${host}`); } catch { return reply(403, { error: 'Test tłumaczenia jest dostępny tylko na localhost.' }); }
    if (!loopback.has(url.hostname) || !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.socket.remoteAddress)
      || (request.headers.origin && request.headers.origin !== url.origin)) return reply(403, { error: 'Test tłumaczenia jest dostępny tylko na localhost.' });
    const isSettings = path === '/__local/ai/message-settings';
    if (isSettings && request.method === 'GET') return reply(200, publicSettings());
    if (request.method !== (isSettings ? 'PUT' : 'POST')) return reply(405, { error: 'Niedozwolona metoda.' });
    if (!request.headers['content-type']?.startsWith('application/json')) return reply(415, { error: 'Wymagany format JSON.' });
    if (!isSettings && !settings.apiKey) return reply(503, { error: 'Zapisz klucz API i model w Ustawienia → Email responder, aby testować AI lokalnie. Odpowiedzi pozostają w demo.' });
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of request) {
        size += chunk.length;
        if (size > (isSettings ? 250000 : path === '/__local/ai/message-replies' ? 450000 : 64000)) return reply(413, { error: 'Tekst jest zbyt długi.' });
        chunks.push(chunk);
      }
      let input;
      try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return reply(400, { error: 'Nieprawidłowy format JSON.' }); }
      if (!input || typeof input !== 'object' || Array.isArray(input)) return reply(422, { error: 'Nieprawidłowe dane.' });
      if (isSettings) {
        const apiKey = typeof input.apiKey === 'string' && input.apiKey.trim() ? input.apiKey.trim() : settings.apiKey;
        const model = typeof input.model === 'string' ? input.model.trim() : settings.model;
        const prompt = typeof input.prompt === 'string' ? input.prompt.trim() : '';
        if (apiKey.length < 20 || apiKey.length > 300 || /\s/.test(apiKey)) return reply(422, { error: 'Podaj prawidłowy klucz API dla Email responder.' });
        if (!/^[a-zA-Z0-9._:-]{2,100}$/.test(model)) return reply(422, { error: 'Podaj nazwę modelu dla Email responder.' });
        if (prompt.length > 10000) return reply(422, { error: 'Instrukcje stylu mogą mieć maksymalnie 10 000 znaków.' });
        const history = typeof input.history === 'string' ? input.history.trim() : settings.history;
        const fileName = typeof input.fileName === 'string' ? input.fileName.trim().slice(0, 160) : settings.fileName;
        if (history.length > 200000) return reply(422, { error: 'Historia wiadomości może mieć maksymalnie 200 000 znaków.' });
        settings = { apiKey, model, prompt, history, fileName, examples: validateResponderExamples(input.examples === undefined ? settings.examples : input.examples), updatedAt: new Date().toISOString() };
        return reply(200, publicSettings());
      }
      const credentials = { apiKey: settings.apiKey, model: settings.model };
      reply(200, path === '/__local/ai/message-replies'
        ? await generateReply(input, { ...credentials, responderPrompt: settings.prompt, responderExamples: settings.examples },
          input.marketplace === 'allegro' || input.marketplace === 'ebay' ? demoMessageCommerceContext(input.marketplace) : undefined)
        : await translate(input, credentials));
    } catch (error) {
      // Only application errors are safe to display; never expose credentials or provider internals.
      reply(error?.status || 502, { error: error?.name === 'Error' && error?.status ? error.message : 'Nie udało się przetłumaczyć wiadomości lokalnie. Spróbuj ponownie.' });
    }
  };
}

export default function localMessageTranslations() {
  return {
    name: 'local-message-translations',
    apply: 'serve',
    configureServer(server) {
      const env = { ...loadEnv(server.config.mode, server.config.root, ['OPENAI_', 'LOCAL_AI_']), ...process.env };
      server.middlewares.use(createLocalTranslationMiddleware({
        apiKey: env.OPENAI_API_KEY,
        model: env.LOCAL_AI_MODEL || 'gpt-6.1-terra',
        translate: async (input, credentials) => {
          const { translateMessageText } = await server.ssrLoadModule('/backend/lib/ai-descriptions.ts');
          return translateMessageText(input, credentials);
        },
        generateReply: async (input, credentials, commerce) => {
          const { generateMessageReplyText } = await server.ssrLoadModule('/backend/lib/ai-descriptions.ts');
          return generateMessageReplyText(input, credentials, undefined, commerce);
        },
      }));
    },
  };
}
