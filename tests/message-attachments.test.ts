import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readMessageInput, uploadAllegroMessageFiles } from '../backend/lib/message-attachments.ts';
import { messageRequest } from '../src/lib/message-attachments.ts';

const png = new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], 'photo.png', { type: 'image/png' });
const request = (files: File[]) => new Request('https://panel.example/messages', messageRequest({ text: 'Zdjęcia', login: 'buyer' }, files));

test('multipart preserves the recipient, message and image bytes; validates every attachment', async () => {
  const input = await readMessageInput(request([png]));
  assert.equal(input.text, 'Zdjęcia'); assert.equal(input.login, 'buyer');
  assert.deepEqual(await input.files![0].arrayBuffer(), await png.arrayBuffer());
  await assert.rejects(readMessageInput(request(Array(6).fill(png))), /maksymalnie 5/);
  await assert.rejects(readMessageInput(request([new File(['fake'], 'photo.png', { type: 'image/png' })])), /Zawartość/);
  await assert.rejects(readMessageInput(request([new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'big.png', { type: 'image/png' })])), /2 MB/);
  await assert.rejects(readMessageInput(request([new File(['<svg/>'], 'image.svg', { type: 'image/svg+xml' })])), /JPG lub PNG/);
  await assert.rejects(readMessageInput(new Request('https://panel.example/messages', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'test', attachments: [{ id: 'foreign' }] }) })), /Nieprawidłowa wiadomość/);
});

test('Allegro declares and uploads binary attachments for the resolved account', async () => {
  const calls: string[] = [];
  const id = '97dc0b60-2da4-4247-92ba-b748630ba0f6';
  const service = { api: async (accountId: string, path: string, init?: RequestInit) => {
    assert.equal(accountId, 'resolved-owner'); calls.push(path);
    if (init?.method === 'POST') assert.deepEqual(JSON.parse(String(init.body)), { filename: 'photo.png', size: png.size });
    else {
      assert.equal(new Headers(init?.headers).get('Content-Type'), 'image/png');
      assert.deepEqual(init?.body, await png.arrayBuffer());
    }
    return Response.json({ id });
  } };
  assert.deepEqual(await uploadAllegroMessageFiles(service, 'resolved-owner', [png]), [{ id }]);
  assert.deepEqual(calls, ['/messaging/message-attachments', `/messaging/message-attachments/${id}`]);
  await assert.rejects(uploadAllegroMessageFiles({ api: async () => Response.json({}, { status: 503 }) }, 'resolved-owner', [png]), /nie została wysłana/);
  await assert.rejects(uploadAllegroMessageFiles({ api: async (_owner, _path, init) => init?.method === 'POST' ? Response.json({ id }) : Response.json({}, { status: 503 }) }, 'resolved-owner', [png]), /nie została wysłana/);
});
