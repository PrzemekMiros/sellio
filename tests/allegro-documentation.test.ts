import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('public and setup documentation match the implemented scopes and storage', async () => {
  const oauth = await readFile(new URL('../backend/lib/allegro-oauth.ts', import.meta.url), 'utf8');
  const scopes = [...new Set(oauth.match(/allegro:api:[a-z:]+/g))].sort();
  assert.equal(scopes.length, 6);
  for (const path of ['src/pages/integracja-allegro.astro', 'docs/allegro-setup.md', 'README.md']) {
    const source = await readFile(new URL(`../${path}`, import.meta.url), 'utf8');
    assert.deepEqual([...new Set(source.match(/allegro:api:[a-z:]+/g))].sort(), scopes, path);
    assert.match(source, /Supabase/, path);
    assert.match(source, /AES-256-GCM/, path);
    assert.doesNotMatch(source, /Netlify Blobs|Obecnie nie (jest|są) wykonywan|Obecne połączenie prosi wyłącznie|pozostają planowane/, path);
  }
});
