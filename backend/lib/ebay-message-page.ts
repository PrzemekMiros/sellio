import { EbayError } from './ebay-oauth.ts';
import type { EbayMessage, EbayMessagePage } from '../../src/lib/ebay-messages.ts';

const text = (value: unknown) => typeof value === 'string' ? value : '';
function message(value: any, summary = false): EbayMessage {
  const attachments = (Array.isArray(value?.messageMedia) ? value.messageMedia : []).flatMap((media: any) => {
      try {
        const url = new URL(media.mediaUrl);
        return url.protocol === 'https:' && !url.username && !url.password ? [{ name: text(media.mediaName) || 'Załącznik', url: url.href }] : [];
      } catch { return []; }
    });
  // Conversation previews are not full messages. Missing preview fields must not
  // prevent opening the conversation, whose messages are validated separately.
  if (!summary && (!text(value?.messageId).trim()
    || (typeof value?.messageBody !== 'string' && !(value?.messageBody == null && attachments.length)))) {
    throw new EbayError('Nieprawidłowa wiadomość w odpowiedzi eBay. Nie udało się odczytać tej rozmowy; wybierz inną lub odśwież ją.', 502);
  }
  return {
    id: text(value?.messageId), text: text(value?.messageBody), sender: text(value?.senderUsername), recipient: text(value?.recipientUsername),
    createdAt: text(value?.createdDate), read: value?.readStatus === true, attachments,
  };
}
export function ebayMessagePage({ data, account, offset }: { data: any; account: { id: string; username: string }; offset: number }): EbayMessagePage {
  return {
    account, offset, total: data.total,
    ...(Array.isArray(data.messages) ? { title: text(data.conversationTitle), messages: data.messages.map((row: any) => message(row)) } : {
      ...(data.conversations.some((row: any) => !text(row?.latestMessage?.messageId).trim() || typeof row?.latestMessage?.messageBody !== 'string')
        ? { warning: 'eBay nie udostępnił pełnego podglądu części rozmów. Otwórz rozmowę, aby pobrać wiadomości.' } : {}),
      conversations: data.conversations.map((row: any) => {
        if (typeof row?.conversationId !== 'string' || !row.conversationId) throw new EbayError('Nieprawidłowa rozmowa w odpowiedzi eBay.', 502);
        return { id: row.conversationId, title: text(row.conversationTitle) || 'Rozmowa eBay', unread: Number.isSafeInteger(row.unreadCount) && row.unreadCount > 0 ? row.unreadCount : 0, latest: message(row.latestMessage, true) };
      }),
    }),
  };
}
