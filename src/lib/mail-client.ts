import { messageRequest } from './message-attachments';
import { authenticatedFetch, isLocalPreview } from './auth';
import type { MailConfig } from './mail-providers';

export type MailRow = { id: string; from: string; subject: string; date: string | null; unread: boolean; answered?: boolean };
export type MailBody = { text: string; to: string; attachments: { filename: string; size: number }[] };
type Folder = { name: string; path: string };
const key = 'sellnexo-demo-mail-v1';
const initial: MailConfig = { email: 'sklep@example.invalid', provider: 'custom', imapHost: 'imap.example.invalid', smtpHost: 'smtp.example.invalid', imapPort: 993, smtpPort: 465 };
const examples = [
  { id: '1', from: 'anna@example.invalid', subject: 'Termin dostawy zamówienia #1024', date: '2026-12-18T10:30:00Z', unread: true, text: 'Dzień dobry, czy mogę jeszcze zmienić adres dostawy? Zamówienie złożyłam dziś rano.' },
  { id: '2', from: 'marek@example.invalid', subject: 'Prośba o fakturę', date: '2026-12-17T08:20:00Z', unread: false, text: 'Dzień dobry, proszę o przesłanie faktury za ostatnie zamówienie.' },
];
type Demo = { answered?: string[]; mailbox: MailConfig | null; sent: (MailRow & { text: string; to: string; attachments?: MailBody['attachments'] })[] };
function demo(): Demo {
  return JSON.parse(localStorage.getItem(key) || 'null') ?? { mailbox: initial, sent: [] };
}
function persist(data: Demo) { localStorage.setItem(key, JSON.stringify(data)); }

async function request<T>(payload?: Record<string, string | number | boolean | undefined>, remove = false, files: File[] = []): Promise<T> {
  const response = await authenticatedFetch('/v1/admin/mailbox', {
    ...(files.length ? messageRequest(payload as Record<string, string>, files) : {
      method: remove ? 'DELETE' : payload ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    }),
    signal: AbortSignal.timeout(45000),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    const error = new Error(result?.error || 'Nie udało się połączyć ze skrzynką.') as Error & { mailboxNeedsReconfiguration?: boolean };
    error.mailboxNeedsReconfiguration = result?.mailboxNeedsReconfiguration === true;
    throw error;
  }
  return result;
}

export const mail = {
  async config(): Promise<MailConfig | null> {
    return isLocalPreview() ? demo().mailbox : (await request<{ mailbox: MailConfig | null }>()).mailbox;
  },
  async save(values: MailConfig & { password?: string }) {
    const { email, provider, imapHost, smtpHost, imapPort, smtpPort } = values;
    const mailbox = { email, provider, imapHost, smtpHost, imapPort, smtpPort };
    if (!isLocalPreview()) return (await request<{ mailbox: MailConfig }>({ ...mailbox, password: values.password, imapSecure: imapPort === 993, smtpSecure: smtpPort === 465 })).mailbox;
    const old = demo();
    persist(old.mailbox?.email === email ? { ...old, mailbox } : { mailbox, sent: [] });
    return mailbox;
  },
  async disconnect() {
    if (isLocalPreview()) persist({ mailbox: null, sent: [] });
    else await request(undefined, true);
  },
  async test() {
    if (!isLocalPreview()) await request({ action: 'test' });
  },
  async folders(): Promise<Folder[]> {
    return isLocalPreview() ? [{ name: 'Odebrane', path: 'INBOX' }, { name: 'Wysłane', path: 'Sent' }] : (await request<{ folders: Folder[] }>({ action: 'folders' })).folders;
  },
  async messages(folder: string): Promise<MailRow[]> {
    if (isLocalPreview()) {
      const data = demo();
      return folder === 'INBOX' ? examples.map(row => ({ ...row, answered: data.answered?.includes(row.id) ?? false })) : data.sent;
    }
    return (await request<{ messages: MailRow[] }>({ action: 'messages', folder })).messages;
  },
  async read(folder: string, id: string): Promise<MailBody> {
    if (!isLocalPreview()) return request({ action: 'message', folder, id });
    const data = demo();
    const item = folder === 'INBOX' ? examples.find(m => m.id === id) : data.sent.find(m => m.id === id);
    if (!item) throw new Error('Nie znaleziono wiadomości.');
    return { text: item.text, to: 'to' in item ? String(item.to) : data.mailbox!.email, attachments: data.sent.find(m => m.id === id)?.attachments || [] };
  },
  async reply(folder: string, id: string, body: string, files: File[] = []) {
    if (!isLocalPreview()) return request<{ statusSaved: boolean }>({ action: 'reply', folder, id, body }, false, files);
    const data = demo(), item = examples.find(m => m.id === id);
    if (!data.mailbox || !item) throw new Error('Sprawdź połączenie skrzynki.');
    data.sent.unshift({ id: crypto.randomUUID(), to: item.from, from: data.mailbox.email, subject: 'Re: ' + item.subject, text: body, attachments: files.map(file => ({ filename: file.name, size: file.size })), date: new Date().toISOString(), unread: false });
    persist({ ...data, answered: [...new Set([...(data.answered || []), id])], sent: data.sent.slice(0, 30) });
    return { statusSaved: true };
  },
};
