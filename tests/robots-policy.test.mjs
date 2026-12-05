import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { aiAgents, verifyRobots } from '../scripts/lib/robots-policy.mjs';

const robots = (await readFile(new URL('../public/robots.txt', import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
test('explicit AI groups preserve the wildcard policy', () => verifyRobots(robots));
test('every group must declare all three content usage preferences without conflicts', () => {
  const directive = 'Content-Signal: ai-train=yes, search=yes, ai-input=yes';
  for (const agent of ['*', ...aiAgents]) {
    const start = robots.indexOf(`User-agent: ${agent}\n`);
    const end = robots.indexOf('\n\n', start);
    const block = robots.slice(start, end);
    for (const replacement of ['', 'Content-Signal: ai-train=yes, search=yes', directive.replace('ai-train=yes', 'ai-train=no'), `${directive}, ai-input=no`, directive.replace('search=yes', 'search=maybe')]) {
      assert.throws(() => verifyRobots(robots.replace(block, block.replace(directive, replacement))), /Content-Signal/);
    }
  }
});
test('missing named groups cannot be satisfied by the wildcard', () => {
  for (const agent of aiAgents) {
    assert.throws(() => verifyRobots(robots.replace(`User-agent: ${agent}`, 'User-agent: RemovedBot')), /explicit group/);
  }
});
test('specific bot groups cannot accidentally expose private paths or block public pages', () => {
  for (const agent of aiAgents) {
    for (const rule of ['Allow: /', 'Disallow: /admin', 'Disallow: /logowanie', 'Disallow: /api/', 'Disallow: /.netlify/']) {
      const start = robots.indexOf(`User-agent: ${agent}\n`);
      const end = robots.indexOf('\n\n', start);
      const block = robots.slice(start, end);
      assert.throws(() => verifyRobots(robots.replace(block, block.replace(rule, rule.startsWith('Allow') ? 'Disallow: /' : ''))), /must match policy/);
    }
  }
});
