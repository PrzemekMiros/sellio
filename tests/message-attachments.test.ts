import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readMessageInput, uploadAllegroMessageFiles } from '../backend/lib/message-attachments.ts';
import { messageRequest, messageFileError } from '../src/lib/message-attachments.ts';

const png = new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], 'photo.png', { type: 'image/png' });
const request = (files: File[]) => new Request('https://panel.example/messages', messageRequest({ text: 'Zdjęcia', login: 'buyer' }, files));

test('JPG MIME aliases and missing types are normalized only after checking image bytes', async () => {
  for (const type of ['image/jpeg', 'image/jpg', 'image/pjpeg', '', 'application/octet-stream']) {
    const photo = new File([new Uint8Array([255, 216, 255, 224])], 'Zdjęcie.JPG', { type });
    assert.equal(messageFileError([photo]), null);
    const input = await readMessageInput(request([photo]));
    assert.equal(input.files![0].type, 'image/jpeg');
    assert.equal(input.files![0].name, photo.name);
    assert.deepEqual(await input.files![0].arrayBuffer(), await photo.arrayBuffer());
    await assert.rejects(readMessageInput(request([new File(['fake'], 'photo.jpg', { type })])), /Zawartość/);
  }
  await assert.rejects(readMessageInput(request([new File([await png.arrayBuffer()], 'photo.jpg')])), /Zawartość/);
  assert.match(messageFileError([new File(['fake'], 'photo.jpg', { type: 'text/html' })])!, /JPG lub PNG/);
});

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

test('Allegro accepts PDF alongside images, validates bytes and keeps the image-only default', async () => {
  const name = 'FS 50.S.12.2026 ASD Toyota Ukleja.PDF';
  const content = '%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\nstartxref\n12\n%%EOF\n';
  const file = new File([content], name, { type: 'application/octet-stream' });
  await assert.rejects(readMessageInput(request([file])), /JPG lub PNG/);
  const input = await readMessageInput(request([png, file]), { allowPdf: true });
  const doc = input.files![1];
  assert.equal(doc.type, 'application/pdf');
  assert.equal(doc.name, name);
  assert.equal(await doc.text(), content);
  for (const invalid of ['<html>fake</html>', '%PDF-1.7\ntruncated']) {
    await assert.rejects(readMessageInput(request([new File([invalid], name, {type:'application/pdf'})]), { allowPdf: true }), /dokumentem PDF/);
  }
  assert.ok(messageFileError([new File([content], name, { type: 'image/png' })], true));
  const id = '97dc0b60-2da4-4247-92ba-b748630ba0f6';
  const service = { api: async (_account: string, _path: string, init?: RequestInit) => {
    if (init?.method === 'POST') assert.deepEqual(JSON.parse(String(init.body)), { filename: name, size: doc.size });
    else {
      assert.equal(new Headers(init?.headers).get('content-type'), 'application/pdf');
      assert.deepEqual(init?.body, await file.arrayBuffer());
    }
    return Response.json({ id });
  }};
  assert.deepEqual(await uploadAllegroMessageFiles(service, 'owner', [doc]), [{ id }]);
});
