import assert from 'node:assert/strict';
import { test } from 'node:test';
import handler from '../netlify/edge-functions/markdown.js';
import pages from '../netlify/generated/markdown.js';
import { wantsMarkdown } from '../netlify/lib/markdown-negotiation.js';

test('Accept negotiation respects explicit preferences and q=0', () => {
  for (const accept of ['', '*/*', 'text/*', 'text/html', 'text/markdown;q=0', 'text/markdown;q=0, */*', 'text/markdown;q=0.2,text/html;q=0.9', 'text/html,text/markdown']) {
    assert.equal(wantsMarkdown(accept), false, accept);
  }
  for (const accept of ['text/markdown', 'text/markdown, */*', 'TEXT/MARKDOWN', 'text/markdown;q=1,text/html;q=0.5', 'text/markdown;q=0.5,text/html;q=0,*/*']) {
    assert.equal(wantsMarkdown(accept), true, accept);
  }
});

test('every public page has Markdown; browser HTML is preserved across alternating requests', async () => {
  for (const [route, content] of Object.entries(pages)) {
    assert.match(content, /^# /m);
    assert(!/<script\b|<svg\b|<!doctype/i.test(content));
    assert(!/^\/(admin|api|logowanie)(\/|$)/.test(route));
    for (const accept of ['text/markdown', 'text/html', 'text/markdown', '*/*']) {
      let nextCalled = false;
      const response = await handler(new Request(`https://sellnexo.pl${route}`, { headers: { Accept: accept } }), {
        next: async () => { nextCalled = true; return new Response('<html>Original HTML</html>', { headers: { 'Content-Type': 'text/html', Vary: 'Accept-Encoding', Link: '</docs/>; rel="service-doc"' } }); },
      });
      assert.equal(response.status, 200);
      assert.match(response.headers.get('vary'), /Accept/);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert(response.headers.get('link'));
      if (accept === 'text/markdown') {
        assert(!nextCalled);
        assert.match(response.headers.get('content-type'), /^text\/markdown/);
        assert.equal(await response.text(), content);
      } else {
        assert(nextCalled);
        assert.equal(await response.text(), '<html>Original HTML</html>');
        assert.match(response.headers.get('vary'), /Accept-Encoding/);
      }
    }
  }
});

test('private paths, assets, unknown routes, slash redirects and POST pass through', async () => {
  for (const [route, method] of [['/admin/', 'GET'], ['/logowanie/', 'GET'], ['/api/test', 'GET'], ['/.netlify/functions/api', 'GET'], ['/missing/', 'GET'], ['/robots.txt', 'GET'], ['/docs', 'GET'], ['/', 'POST']]) {
    const sentinel = new Response('unchanged', { status: 401 });
    const response = await handler(new Request(`https://sellnexo.pl${route}`, { method, headers: { Accept: 'text/markdown' } }), { next: async () => sentinel });
    assert.equal(response, sentinel);
  }
});

test('HEAD returns Markdown headers with no body', async () => {
  const response = await handler(new Request('https://sellnexo.pl/', { method: 'HEAD', headers: { Accept: 'text/markdown' } }), { next: () => assert.fail('Unexpected fallthrough') });
  assert.equal(await response.text(), '');
  assert.match(response.headers.get('content-type'), /^text\/markdown/);
});

test('conversion retains documentation tables, code and absolute links', () => {
  assert.match(pages['/docs/'], /```/);
  assert.match(pages['/docs/'], /\|.*Zastosowanie.*\|/);
  assert.match(pages['/'], /\]\(https:\/\/sellnexo\.pl\//);
});
