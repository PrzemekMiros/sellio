import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

const records = new Map();
let failure = '';
mock.module('../backend/lib/app-store.ts', { namedExports: { getStore: () => ({
  get: async (key: string) => records.get(key),
  setJSON: async (key: string, value: unknown) => records.set(key, value),
  delete: async (key: string) => records.delete(key),
}) } });
mock.module('imapflow', { namedExports: { ImapFlow: class {
  async connect() { if (failure === 'IMAP') throw new Error('test'); }
  close() {}
} } });
mock.module('nodemailer', { defaultExport: { createTransport: () => ({
  async verify() { if (failure === 'SMTP') throw new Error('test'); },
  close() {},
}) } });
process.env.MAILBOX_ENCRYPTION_KEY = 'test-fixture';
const { saveMailbox, getMailbox, removeMailbox } = await import('../backend/lib/mailbox.ts');

test('only save after both checks, keep secrets out of responses and isolate users', async () => {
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
  await removeMailbox('one');
  assert.equal(await getMailbox('one'), null);
});
