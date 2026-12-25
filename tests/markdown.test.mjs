import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pages from '../backend/generated/markdown.js';
import { wantsMarkdown } from '../backend/lib/markdown-negotiation.js';
import { staticHandler } from '../backend/static.mjs';
const handler = staticHandler({ root: 'dist', role: 'site', appOrigin: 'https://app.sellnexo.pl', siteOrigin: 'https://sellnexo.pl', markdown: pages });
test('public search has a discoverable contract and returns only indexed sources', async () => {
  const get = (path, method = 'GET') => handler(new Request(new URL(path, 'https://sellnexo.pl'), { method }));
  const catalog = await get('/.well-known/api-catalog');
  assert.equal(catalog.headers.get('content-type'), 'application/linkset+json');
  const { linkset } = await catalog.json();
  const endpoint = linkset[0].item[0].href;
  assert.equal(linkset[1].anchor, endpoint);
  const spec = await (await get(linkset[1]['service-desc'][0].href)).json();
  assert.equal(spec.paths[new URL(endpoint).pathname].get.parameters[0].name, 'q');
  const result = await get(endpoint + '?q=Allegro');
  assert.match(result.headers.get('content-type'), /^text\/markdown/);
  const text = await result.text();
  assert.match(text, /Allegro/i);
  const links = [...text.matchAll(/^## .*?\]\((https:\/\/sellnexo\.pl\/[^)]*)\)/gm)];
  assert(links.length && links.length <= 5);
  for (const [, url] of links) assert(Object.hasOwn(pages, new URL(url).pathname));
  assert.equal((await get(endpoint + '?q=' + 'x'.repeat(161))).status, 400);
  assert.equal((await get(endpoint)).status, 400);
  assert.equal((await get(endpoint, 'POST')).status, 405);
  assert.equal(await (await get(endpoint + '?q=Allegro', 'HEAD')).text(), '');
  const { entries } = await (await get('/.well-known/ard.json')).json();
  for (const entry of entries) assert.equal((await get(entry.url)).status, 200);
  const { skills } = await (await get('/.well-known/agent-skills/index.json')).json();
  const skill = await (await get(skills[0].url)).arrayBuffer();
  assert.equal(skills[0].digest, 'sha256:' + createHash('sha256').update(new Uint8Array(skill)).digest('hex'));
});
test('Accept negotiation respects explicit preferences and q=0', () => {
  for (const accept of ['', '*/*', 'text/*', 'text/html', 'text/markdown;q=0', 'text/markdown;q=0, */*', 'text/markdown;q=0.2,text/html;q=0.9', 'text/html,text/markdown']) {
    assert.equal(wantsMarkdown(accept), false, accept);
  }
  for (const accept of ['text/markdown', 'text/markdown, */*', 'TEXT/MARKDOWN', 'text/markdown;q=1,text/html;q=0.5', 'text/markdown;q=0.5,text/html;q=0,*/*']) {
    assert.equal(wantsMarkdown(accept), true, accept);
  }
});


test('public pages retain HTML and Markdown across alternating requests', async () => {
  for (const [route, content] of Object.entries(pages)) {
    assert.match(content, /^# /m);
    assert(!/<script\b|<svg\b|<!doctype/i.test(content));
    const html = await readFile('dist' + route + 'index.html', 'utf8');
    for (const accept of ['text/markdown', 'text/html', 'text/markdown', '*/*']) {
      const response = await handler(new Request('https://sellnexo.pl' + route, {headers:{accept}}));
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('vary'), 'Accept');
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.equal(await response.text(), accept === 'text/markdown' ? content : html);
      assert.match(response.headers.get('content-type'), accept === 'text/markdown' ? /^text\/markdown/ : /^text\/html/);
    }
  }
});
test('private routes redirect, hidden and unknown paths reject, assets keep their MIME', async () => {
  for (const route of ['/admin/', '/logowanie/', '/api/test']) {
    const response = await handler(new Request('https://sellnexo.pl'+route,{headers:{accept:'text/markdown'}}));
    assert.equal(response.status,308); assert.equal(response.headers.get('location'),'https://app.sellnexo.pl'+route);
  }
  for (const route of ['/.private/functions/api','/missing/']) assert.equal((await handler(new Request('https://sellnexo.pl'+route))).status,404);
  assert.match((await handler(new Request('https://sellnexo.pl/robots.txt',{headers:{accept:'text/markdown'}}))).headers.get('content-type'),/^text\/plain/);
  assert.equal((await handler(new Request('https://sellnexo.pl/',{method:'POST'}))).status,405);
});
test('HEAD returns Markdown headers with no body', async () => {
  const response = await handler(new Request('https://sellnexo.pl/', {method:'HEAD',headers:{accept:'text/markdown'}}));
  assert.equal(await response.text(),'');assert.match(response.headers.get('content-type'),/^text\/markdown/);
});
test('conversion retains documentation tables, code and absolute links', () => {
  assert.match(pages['/docs/'], /```/);
  assert.match(pages['/docs/'], /\|.*Zastosowanie.*\|/);
  assert.match(pages['/'], /\]\(https:\/\/sellnexo\.pl\//);
});
