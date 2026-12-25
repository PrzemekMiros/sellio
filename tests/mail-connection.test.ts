import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

const records = new Map();
let failure = '';
let delivered: any;
const marked: string[] = [];
mock.module('../backend/lib/app-store.ts', { namedExports: { getStore: () => ({
  get: async (key: string) => records.get(key),
  setJSON: async (key: string, value: unknown) => records.set(key, value),
  delete: async (key: string) => records.delete(key),
}) } });
mock.module('imapflow', { namedExports: { ImapFlow: class {
  async connect() { if (failure === 'IMAP') throw new Error('test'); }
  async getMailboxLock() { return { release() {} }; }
  async messageFlagsAdd(id: string, flags: string[], options: { uid: boolean }) {
    if (failure === 'flags') throw new Error('read only');
    assert.deepEqual(flags, ['\\Answered']);
    assert.equal(options.uid, true);
    marked.push(id);
    return true;
  }
  async fetchOne() { return { source: Buffer.from('From: client@example.invalid\r\nSubject: Test\r\n\r\nHello') }; }
  close() {}
} } });
mock.module('nodemailer', { defaultExport: { createTransport: () => ({
  async verify() { if (failure === 'SMTP') throw new Error('test'); },
  async sendMail(input: unknown) { if (failure === 'send') throw new Error('send failed'); delivered = input; },
  close() {},
}) } });
process.env.MAILBOX_ENCRYPTION_KEY = 'test-fixture';
const { saveMailbox, getMailbox, removeMailbox, sendMailboxReply } = await import('../backend/lib/mailbox.ts');

test('only save after both checks, recover unreadable credentials safely and isolate users', async () => {
  const values = { email: 'seller@example.invalid', password: 'fixture-password', imapHost: 'imap.example.invalid', smtpHost: 'smtp.example.invalid' };
  const saved = await saveMailbox('one', values);
  assert.equal('password' in saved, false);
  assert.ok(!JSON.stringify([...records]).includes(values.password));
  assert.equal(await getMailbox('two'), null);
  await assert.rejects(saveMailbox('one', { ...values, password: '', smtpHost: 'other.example.invalid' }));
  for (failure of ['IMAP', 'SMTP']) {
    await assert.rejects(saveMailbox('one', { ...values, email: 'other@example.invalid' }), new RegExp(failure));
    assert.equal((await getMailbox('one'))?.email, values.email);
  }
  failure = '';
  const file = new File(['image'], 'photo.jpg', { type: 'image/jpeg' });
  await sendMailboxReply('one', '1', 'Hello', 'INBOX', [file]);
  assert.equal(delivered.to, 'client@example.invalid');
  assert.equal(delivered.attachments[0].filename, file.name);
  assert.deepEqual(delivered.attachments[0].content, Buffer.from('image'));
  assert.deepEqual(marked, ['1']);
  failure = 'send';
  await assert.rejects(sendMailboxReply('one', '2', 'Test'), /send failed/);
  assert.deepEqual(marked, ['1']);
  failure = 'flags';
  const accepted = await sendMailboxReply('one', '3', 'Test');
  assert.equal(accepted.ok, true);
  assert.equal(accepted.statusSaved, false);
  const stored = records.get('mailbox:one');
  const [iv, tag, body] = stored.encrypted.split('.');
  const invalidTag = Buffer.from(tag, 'base64url');
  invalidTag[0] ^= 1;
  const corrupt = { encrypted: `${iv}.${invalidTag.toString('base64url')}.${body}` };
  records.set('mailbox:one', corrupt);
  await assert.rejects(getMailbox('one'), { name: 'MailboxDecryptionError' });
  failure = 'IMAP';
  await assert.rejects(saveMailbox('one', { ...values, email: 'replacement@example.invalid' }), /IMAP/);
  assert.deepEqual(records.get('mailbox:one'), corrupt, 'keep the old record until the replacement tests pass');
  failure = '';
  await saveMailbox('one', { ...values, email: 'replacement@example.invalid' });
  assert.equal((await getMailbox('one'))?.email, 'replacement@example.invalid');
  await removeMailbox('one');
  assert.equal(await getMailbox('one'), null);
});
