import { authenticatedFetch } from './auth';
import type { EbayMessagePage } from './ebay-messages';

// Adapt the live API to the shared conversation UI; demo data never enters this adapter.
export async function ebayMessaging(path: string, init?: RequestInit) {
  const encodedId = path.match(/^\/([^/]+)\/messages/)?.[1];
  const conversationId = encodedId ? decodeURIComponent(encodedId) : undefined;
  const offset = Number(new URLSearchParams(path.split('?')[1]).get('offset') || 0);
  const sending = init?.method === 'POST';
  if ((path === 'new' && !sending) || (sending && path !== 'new' && !conversationId)) throw new Error('Wybierz rozmowę lub odbiorcę eBay.');
  const input = sending ? JSON.parse(String(init?.body)) : null;
  const query = new URLSearchParams({ type: 'FROM_MEMBERS', status: 'ACTIVE', offset: String(offset) });
  if (conversationId) query.set('conversationId', conversationId);
  const response = await authenticatedFetch(`/v1/admin/ebay/messages${sending ? '' : `?${query}`}`, {
    ...init, signal: AbortSignal.timeout(45000),
    ...(sending ? { body: JSON.stringify({ ...(path === 'new' ? { recipient: input.login } : { conversationId }), text: input.text }) } : {}),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error || 'Nie udało się połączyć z eBay.');
  if (sending) {
    if (typeof data?.messageId !== 'string' || !data.messageId) throw new Error('Nie udało się potwierdzić wysłania odpowiedzi do eBay.');
    return data;
  }
  const page = data as EbayMessagePage;
  if (!page?.account || !Number.isSafeInteger(page.total) || !Array.isArray(conversationId ? page.messages : page.conversations)) throw new Error('Nieprawidłowa odpowiedź eBay.');
  const hasMore = offset + 25 < page.total;
  if (conversationId) return {
    messages: page.messages!.map(message => ({
      id: message.id, text: message.text, createdAt: message.createdAt, author: { login: message.sender },
      attachments: message.attachments.map(file => ({ fileName: file.name, url: file.url })),
    })).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
    nextOffset: offset + 25, hasMore,
  };
  return {
    threads: page.conversations!.map(conversation => ({
      id: conversation.id, title: conversation.title, read: conversation.unread === 0, latestMessageId: conversation.latest.id,
      interlocutor: { login: [page.account.username, page.account.id].includes(conversation.latest.sender)
        ? conversation.latest.recipient : conversation.latest.sender },
    })), hasMore,
  };
}
