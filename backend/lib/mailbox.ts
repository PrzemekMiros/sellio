import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { simpleParser } from 'mailparser';
import { ImapFlow } from 'imapflow';
import nodemailer from 'nodemailer';
import { getStore } from './app-store.ts';

export type MailboxProvider = 'ovh' | 'o2' | 'nazwa' | 'seohost' | 'custom';
export type MailboxConfig = { id: string; provider: MailboxProvider; email: string; imapHost: string; imapPort: number; imapSecure: boolean; smtpHost: string; smtpPort: number; smtpSecure: boolean; createdAt: string; updatedAt: string };
type StoredMailbox = MailboxConfig & { password: string };
export class MailboxDecryptionError extends Error {
  constructor() {
    super('Nie można odszyfrować zapisanej konfiguracji skrzynki. Wprowadź ponownie dane; poprzednia konfiguracja pozostanie do czasu poprawnego testu IMAP i SMTP.');
    this.name = 'MailboxDecryptionError';
  }
}
class MailboxEncryptionKeyError extends Error {
  constructor() {
    super('Brakuje MAILBOX_ENCRYPTION_KEY w konfiguracji serwera.');
    this.name = 'MailboxEncryptionKeyError';
  }
}
const store = getStore({ name: 'sellio-mailboxes', consistency: 'strong' });
const key = () => {
  const secret = process.env.MAILBOX_ENCRYPTION_KEY;
  if (!secret) throw new MailboxEncryptionKeyError();
  return createHash('sha256').update(secret).digest();
};
const encrypt = (value: string) => { const iv = randomBytes(12); const cipher = createCipheriv('aes-256-gcm', key(), iv); const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]); return `${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${encrypted.toString('base64url')}`; };
const decrypt = (value: string) => {
  const encryptionKey = key();
  try {
    const parts = value.split('.');
    if (parts.length !== 3) throw new Error('Invalid encrypted mailbox');
    const iv = Buffer.from(parts[0], 'base64url'), tag = Buffer.from(parts[1], 'base64url'), body = Buffer.from(parts[2], 'base64url');
    if (iv.length !== 12 || tag.length !== 16 || !body.length) throw new Error('Invalid encrypted mailbox');
    const decipher = createDecipheriv('aes-256-gcm', encryptionKey, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
  } catch { throw new MailboxDecryptionError(); }
};
const idFor = (userId: string) => `mailbox:${userId}`;
import { providers } from '../../src/lib/mail-providers.ts';
export { providers };
export async function getMailbox(userId: string): Promise<StoredMailbox | null> {
  const stored = await store.get(idFor(userId), { type: 'json' }) as { encrypted?: string } | null;
  if (!stored?.encrypted) return null;
  try {
    const mailbox = JSON.parse(decrypt(stored.encrypted));
    if (!mailbox || typeof mailbox !== 'object' || typeof mailbox.password !== 'string') throw new Error('Invalid mailbox payload');
    return mailbox as StoredMailbox;
  } catch (error) {
    if (error instanceof MailboxEncryptionKeyError || error instanceof MailboxDecryptionError) throw error;
    throw new MailboxDecryptionError();
  }
}
export async function saveMailbox(userId: string, input: Partial<StoredMailbox>): Promise<MailboxConfig> {
  let previous: StoredMailbox | null;
  try { previous = await getMailbox(userId); }
  catch (error) { if (error instanceof MailboxDecryptionError) previous = null; else throw error; }
  const now = new Date().toISOString();
  const mailbox: StoredMailbox = { id: previous?.id || randomBytes(12).toString('hex'), provider: input.provider || previous?.provider || 'custom', email: String(input.email || previous?.email || '').trim(), imapHost: String(input.imapHost || previous?.imapHost || '').trim(), imapPort: Number(input.imapPort || previous?.imapPort || 993), imapSecure: input.imapSecure ?? previous?.imapSecure ?? true, smtpHost: String(input.smtpHost || previous?.smtpHost || '').trim(), smtpPort: Number(input.smtpPort || previous?.smtpPort || 465), smtpSecure: input.smtpSecure ?? previous?.smtpSecure ?? true, password: typeof input.password === 'string' ? input.password : '', createdAt: previous?.createdAt || now, updatedAt: now };
  if (!/^\S+@\S+\.\S+$/.test(mailbox.email) || !mailbox.imapHost || !mailbox.smtpHost || !mailbox.password) throw new Error('Uzupełnij adres, hasło oraz serwery IMAP i SMTP.');
  if (![993, 143].includes(mailbox.imapPort) || ![465, 587].includes(mailbox.smtpPort)) throw new Error('Użyj poprawnych portów IMAP i SMTP.');
  if (!Object.hasOwn(providers, mailbox.provider) || ![mailbox.imapHost, mailbox.smtpHost].every(host => /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(host))) throw new Error('Sprawdź dostawcę i nazwy serwerów poczty.');
  mailbox.imapSecure = mailbox.imapPort === 993;
  mailbox.smtpSecure = mailbox.smtpPort === 465;
  const encrypted = encrypt(JSON.stringify(mailbox));
  await testMailbox(mailbox);
  await store.setJSON(idFor(userId), { encrypted });
  const { password: _password, ...safe } = mailbox; return safe;
}
export async function removeMailbox(userId: string) { await store.delete(idFor(userId)); }
function imap(mailbox: StoredMailbox) {
  return new ImapFlow({ host: mailbox.imapHost, port: mailbox.imapPort, secure: mailbox.imapSecure,
    doSTARTTLS: !mailbox.imapSecure, auth: { user: mailbox.email, pass: mailbox.password },
    logger: false, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000 });
}
function smtp(mailbox: StoredMailbox) {
  return nodemailer.createTransport({ host: mailbox.smtpHost, port: mailbox.smtpPort, secure: mailbox.smtpSecure,
    requireTLS: true, auth: { user: mailbox.email, pass: mailbox.password },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000 });
}
export async function testMailbox(mailbox: StoredMailbox) {
  const client = imap(mailbox);
  try { await client.connect(); }
  catch { throw new Error('Nie udało się połączyć z IMAP. Sprawdź adres, hasło i serwer odbiorczy.'); }
  finally { client.close(); }
  const transport = smtp(mailbox);
  try { await transport.verify(); }
  catch { throw new Error('Nie udało się połączyć z SMTP. Sprawdź serwer wysyłki i dane logowania.'); }
  finally { transport.close(); }
}
export async function listMailboxMessages(userId: string, folder = 'INBOX') { const mailbox = await getMailbox(userId); if (!mailbox) throw new Error('Najpierw skonfiguruj skrzynkę pocztową.'); const client = imap(mailbox); try { await client.connect(); const lock = await client.getMailboxLock(folder, { readOnly: true }); try { const total = client.mailbox && typeof client.mailbox !== 'boolean' ? client.mailbox.exists : 0; const start = Math.max(1, total - 29); const messages = []; if (total > 0) for await (const message of client.fetch(`${start}:*`, { envelope: true, flags: true, source: false })) { const envelope = message.envelope; messages.push({ id: String(message.uid), subject: envelope?.subject || '(bez tematu)', from: envelope?.from?.[0]?.address || envelope?.from?.[0]?.name || 'Nieznany nadawca', date: envelope?.date || null, answered: message.flags?.has('\\Answered'), unread: !message.flags?.has('\\Seen') }); } return { mailbox: { email: mailbox.email, provider: mailbox.provider }, messages: messages.reverse() }; } finally { lock.release(); client.close(); } } catch (error) { client.close(); throw new Error(error instanceof Error ? `Nie udało się pobrać wiadomości: ${error.message}` : 'Nie udało się pobrać wiadomości.'); } }

export async function listMailboxFolders(userId: string) {
  const mailbox = await getMailbox(userId);
  if (!mailbox) throw new Error('Najpierw skonfiguruj skrzynkę.');
  const client = imap(mailbox);
  try {
    await client.connect();
    const labels: Record<string, string> = { '\\Sent': 'Wysłane', '\\Drafts': 'Szkice', '\\Trash': 'Kosz', '\\Junk': 'Spam', '\\Archive': 'Archiwum' };
    const folders = (await client.list()).filter(item => !item.flags.has('\\Noselect')).map(item => ({ path: item.path, name: item.path.toUpperCase() === 'INBOX' ? 'Odebrane' : labels[item.specialUse || ''] || item.name }));
    return { folders };
  } finally { client.close(); }
}

export async function readMailboxMessage(userId: string, id: string, folder = 'INBOX') {
  if (!/^[1-9]\d*$/.test(id)) throw new Error('Nieprawidłowy identyfikator wiadomości.');
  const mailbox = await getMailbox(userId);
  if (!mailbox) throw new Error('Najpierw skonfiguruj skrzynkę.');
  const client = imap(mailbox);
  try {
    await client.connect();
    const lock = await client.getMailboxLock(folder, { readOnly: true });
    try {
      const meta = await client.fetchOne(id, { size: true }, { uid: true });
      if (!meta) throw new Error('Wiadomość nie jest już dostępna w tym folderze.');
      if (meta.size == null || meta.size > 5 * 1024 * 1024) throw new Error('Wiadomość przekracza limit podglądu 5 MB lub nie można ustalić jej rozmiaru. Otwórz ją w poczcie dostawcy.');
      const message = await client.fetchOne(id, { source: true }, { uid: true });
      if (!message || !message.source) throw new Error('Nie udało się odczytać wiadomości.');
      const parsed = await simpleParser(message.source, { skipHtmlToText: false, skipTextToHtml: true });
      return { text: parsed.text || '', html: typeof parsed.html === 'string' ? parsed.html : '', to: Array.isArray(parsed.to) ? parsed.to.map(item => item.text).join(', ') : parsed.to?.text || '', attachments: parsed.attachments.map(item => ({ filename: item.filename || 'Załącznik', size: item.size })) };
    } finally { lock.release(); }
  } finally { client.close(); }
}

export async function sendMailboxReply(userId: string, id: string, body: string, folder = 'INBOX', files: File[] = []) {
  if (!/^[1-9]\d*$/.test(id)) throw new Error('Nieprawidłowy identyfikator wiadomości.');
  const text = body.trim();
  if (!text) throw new Error('Wpisz treść odpowiedzi.');
  if (text.length > 100_000) throw new Error('Odpowiedź jest za długa.');
  const mailbox = await getMailbox(userId);
  if (!mailbox) throw new Error('Najpierw skonfiguruj skrzynkę.');
  const client = imap(mailbox);
  try {
    await client.connect();
    const lock = await client.getMailboxLock(folder, { readOnly: false });
    try {
      const message = await client.fetchOne(id, { source: true }, { uid: true });
      if (!message || !('source' in message) || !message.source) throw new Error('Wiadomość nie jest już dostępna w tym folderze.');
      const parsed = await simpleParser(message.source, { skipHtmlToText: true });
      const recipient = parsed.from?.value?.[0]?.address || '';
      const subject = parsed.subject || '(bez tematu)';
      if (!recipient) throw new Error('Nie udało się ustalić adresu nadawcy wiadomości.');
      const transporter = smtp(mailbox);
      const attachments = await Promise.all(files.map(async file => ({
        filename: file.name, contentType: file.type, content: Buffer.from(await file.arrayBuffer()),
      })));
      await transporter.sendMail({ from: mailbox.email, to: recipient, attachments, subject: /^re:/i.test(subject) ? subject : `Re: ${subject}`, text });
      // SMTP already accepted the reply. A failed IMAP update must never trigger another send.
      let statusSaved = false;
      try {
        statusSaved = await client.messageFlagsAdd(id, ['\\Answered'], { uid: true });
      } catch { /* The folder may be read-only or the IMAP connection may have closed. */ }
      return { ok: true, to: recipient, statusSaved };
    } finally { lock.release(); }
  } finally { client.close(); }
}
