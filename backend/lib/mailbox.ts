import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { simpleParser } from 'mailparser';
import { ImapFlow } from 'imapflow';
import nodemailer from 'nodemailer';
import { getStore } from './app-store.ts';

export type MailboxProvider = 'ovh' | 'o2' | 'nazwa' | 'seohost' | 'custom';
export type MailboxConfig = { id: string; provider: MailboxProvider; email: string; imapHost: string; imapPort: number; imapSecure: boolean; smtpHost: string; smtpPort: number; smtpSecure: boolean; createdAt: string; updatedAt: string };
type StoredMailbox = MailboxConfig & { password: string };
const store = getStore({ name: 'sellio-mailboxes', consistency: 'strong' });
const key = () => createHash('sha256').update(process.env.MAILBOX_ENCRYPTION_KEY || '').digest();
const encrypt = (value: string) => { if (!process.env.MAILBOX_ENCRYPTION_KEY) throw new Error('Brakuje MAILBOX_ENCRYPTION_KEY w konfiguracji serwera.'); const iv = randomBytes(12); const cipher = createCipheriv('aes-256-gcm', key(), iv); const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]); return `${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${encrypted.toString('base64url')}`; };
const decrypt = (value: string) => { const [iv, tag, body] = value.split('.').map(item => Buffer.from(item, 'base64url')); const decipher = createDecipheriv('aes-256-gcm', key(), iv); decipher.setAuthTag(tag); return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8'); };
const idFor = (userId: string) => `mailbox:${userId}`;
export const providers = {
  ovh: { label: 'OVH', imapHost: 'imap.mail.ovh.net', smtpHost: 'smtp.mail.ovh.net' },
  o2: { label: 'o2', imapHost: 'poczta.o2.pl', smtpHost: 'poczta.o2.pl' },
  nazwa: { label: 'nazwa.pl', imapHost: 'imap.nazwa.pl', smtpHost: 'smtp.nazwa.pl' },
  seohost: { label: 'SEOHOST', imapHost: 'imap.seohost.pl', smtpHost: 'smtp.seohost.pl' },
  custom: { label: 'Inny dostawca', imapHost: '', smtpHost: '' },
} as const;
export async function getMailbox(userId: string): Promise<StoredMailbox | null> { const stored = await store.get(idFor(userId), { type: 'json' }) as { encrypted?: string } | null; return stored?.encrypted ? JSON.parse(decrypt(stored.encrypted)) as StoredMailbox : null; }
export async function saveMailbox(userId: string, input: Partial<StoredMailbox>): Promise<MailboxConfig> {
  const previous = await getMailbox(userId); const now = new Date().toISOString();
  const mailbox: StoredMailbox = { id: previous?.id || randomBytes(12).toString('hex'), provider: input.provider || previous?.provider || 'custom', email: String(input.email || previous?.email || '').trim(), imapHost: String(input.imapHost || previous?.imapHost || '').trim(), imapPort: Number(input.imapPort || previous?.imapPort || 993), imapSecure: input.imapSecure ?? previous?.imapSecure ?? true, smtpHost: String(input.smtpHost || previous?.smtpHost || '').trim(), smtpPort: Number(input.smtpPort || previous?.smtpPort || 465), smtpSecure: input.smtpSecure ?? previous?.smtpSecure ?? true, password: String(input.password || previous?.password || ''), createdAt: previous?.createdAt || now, updatedAt: now };
  if (!/^\S+@\S+\.\S+$/.test(mailbox.email) || !mailbox.imapHost || !mailbox.smtpHost || !mailbox.password) throw new Error('Uzupełnij adres, hasło oraz serwery IMAP i SMTP.');
  if (![993, 143].includes(mailbox.imapPort) || ![465, 587].includes(mailbox.smtpPort)) throw new Error('Użyj poprawnych portów IMAP i SMTP.');
  await store.setJSON(idFor(userId), { encrypted: encrypt(JSON.stringify(mailbox)) });
  const { password: _password, ...safe } = mailbox; return safe;
}
export async function removeMailbox(userId: string) { await store.delete(idFor(userId)); }
export async function testMailbox(mailbox: StoredMailbox) { const client = new ImapFlow({ host: mailbox.imapHost, port: mailbox.imapPort, secure: mailbox.imapSecure, auth: { user: mailbox.email, pass: mailbox.password }, logger: false, socketTimeout: 10_000 }); try { await client.connect(); client.logout(); } catch (error) { client.close(); throw new Error(error instanceof Error ? `Nie udało się połączyć z IMAP: ${error.message}` : 'Nie udało się połączyć ze skrzynką.'); } }
export async function listMailboxMessages(userId: string, folder = 'INBOX') { const mailbox = await getMailbox(userId); if (!mailbox) throw new Error('Najpierw skonfiguruj skrzynkę pocztową.'); const client = new ImapFlow({ host: mailbox.imapHost, port: mailbox.imapPort, secure: mailbox.imapSecure, auth: { user: mailbox.email, pass: mailbox.password }, logger: false, socketTimeout: 15_000 }); try { await client.connect(); const lock = await client.getMailboxLock(folder, { readOnly: true }); try { const total = client.mailbox && typeof client.mailbox !== 'boolean' ? client.mailbox.exists : 0; const start = Math.max(1, total - 29); const messages = []; if (total > 0) for await (const message of client.fetch(`${start}:*`, { envelope: true, flags: true, source: false })) { const envelope = message.envelope; messages.push({ id: String(message.uid), subject: envelope?.subject || '(bez tematu)', from: envelope?.from?.[0]?.address || envelope?.from?.[0]?.name || 'Nieznany nadawca', date: envelope?.date || null, unread: !message.flags?.has('\\Seen') }); } return { mailbox: { email: mailbox.email, provider: mailbox.provider }, messages: messages.reverse() }; } finally { lock.release(); client.logout(); } } catch (error) { client.close(); throw new Error(error instanceof Error ? `Nie udało się pobrać wiadomości: ${error.message}` : 'Nie udało się pobrać wiadomości.'); } }

export async function listMailboxFolders(userId: string) {
  const mailbox = await getMailbox(userId);
  if (!mailbox) throw new Error('Najpierw skonfiguruj skrzynkę.');
  const client = new ImapFlow({ host: mailbox.imapHost, port: mailbox.imapPort, secure: mailbox.imapSecure, auth: { user: mailbox.email, pass: mailbox.password }, logger: false, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000 });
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
  const client = new ImapFlow({ host: mailbox.imapHost, port: mailbox.imapPort, secure: mailbox.imapSecure, auth: { user: mailbox.email, pass: mailbox.password }, logger: false, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000 });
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

export async function sendMailboxReply(userId: string, id: string, body: string, folder = 'INBOX') {
  if (!/^[1-9]\d*$/.test(id)) throw new Error('Nieprawidłowy identyfikator wiadomości.');
  const text = body.trim();
  if (!text) throw new Error('Wpisz treść odpowiedzi.');
  if (text.length > 100_000) throw new Error('Odpowiedź jest za długa.');
  const mailbox = await getMailbox(userId);
  if (!mailbox) throw new Error('Najpierw skonfiguruj skrzynkę.');
  const client = new ImapFlow({ host: mailbox.imapHost, port: mailbox.imapPort, secure: mailbox.imapSecure, auth: { user: mailbox.email, pass: mailbox.password }, logger: false, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000 });
  let recipient = '';
  let subject = '';
  try {
    await client.connect();
    const lock = await client.getMailboxLock(folder, { readOnly: true });
    try {
      const message = await client.fetchOne(id, { source: true }, { uid: true });
      if (!message || !('source' in message) || !message.source) throw new Error('Wiadomość nie jest już dostępna w tym folderze.');
      const parsed = await simpleParser(message.source, { skipHtmlToText: true });
      recipient = parsed.from?.value?.[0]?.address || '';
      subject = parsed.subject || '(bez tematu)';
    } finally { lock.release(); }
  } finally { client.close(); }
  if (!recipient) throw new Error('Nie udało się ustalić adresu nadawcy wiadomości.');
  const transporter = nodemailer.createTransport({ host: mailbox.smtpHost, port: mailbox.smtpPort, secure: mailbox.smtpSecure, auth: { user: mailbox.email, pass: mailbox.password }, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000 });
  await transporter.sendMail({ from: mailbox.email, to: recipient, subject: /^re:/i.test(subject) ? subject : `Re: ${subject}`, text });
  return { ok: true, to: recipient };
}
