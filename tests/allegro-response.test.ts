import test from 'node:test';
import assert from 'node:assert/strict';
import { readAllegroResponse } from '../src/lib/allegro-response.ts';

for (const status of [200, 502, 504]) {
  test(`HTML timeout is reported without JSON.parse errors or exposing HTML (${status})`, async () => {
    await assert.rejects(readAllegroResponse(new Response('<HTML><TITLE>Inactivity Timeout</TITLE><BODY>private gateway details</BODY></HTML>', { status }), true), (error: any) => {
      assert.match(error.message, /Przekroczono czas oczekiwania/);
      assert.match(error.message, /Wynik zapisu jest niepewny/);
      assert.doesNotMatch(error.message, /JSON.parse|private gateway|<HTML>/);
      assert.equal(error.httpStatus, status);
      assert.equal(error.uncertain, true);
      return true;
    });
  });
}
test('preserves useful validation errors and returns successful JSON', async () => {
  assert.deepEqual(await readAllegroResponse(Response.json({ pending: false }), true), { pending: false });
  await assert.rejects(readAllegroResponse(Response.json({ error: 'Popraw opis' }, { status: 422 }), true), (error: any) => {
    assert.equal(error.message, 'Popraw opis'); assert.equal(error.status, 422); assert.equal(error.uncertain, false); return true;
  });
});
for (const body of ['', 'null', '[]', '{"pending":']) {
  test(`invalid or empty response is an uncertain write: ${body}`, async () => {
    await assert.rejects(readAllegroResponse(new Response(body), true), /Wynik zapisu jest niepewny/);
  });
}
test('read timeout does not claim a write took place', async () => {
  await assert.rejects(readAllegroResponse(new Response('Inactivity Timeout', { status: 504 })), (error: any) => {
    assert.match(error.message, /czas oczekiwania/); assert.equal(error.uncertain, false); return true;
  });
});
