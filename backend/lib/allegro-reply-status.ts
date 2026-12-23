import { createHash } from 'node:crypto';
import type { ReplyStatusMessage } from '../../src/lib/message-reply-status.ts';

type Thread = { id: string; lastMessageDateTime?: string; interlocutor?: { login?: string }; needsReply?: boolean };

// Keep only a fingerprint of the author. Always fetch the list and the open conversation fresh.
export function createAllegroReplyStatusCache(now = Date.now, capacity = 5000) {
  const entries = new Map<string, { timestamp: string; author: string; expires: number }>();
  const key = (owner: string, id: string) => JSON.stringify([owner, id]);
  const fingerprint = (scope: string, login: string) =>
    createHash('sha256').update(scope).update(login.toLowerCase()).digest('hex');
  return {
    remember(owner: string, id: string, messages: ReplyStatusMessage[]) {
      const scope = key(owner, id);
      const latest = messages.reduce<ReplyStatusMessage | undefined>((current, row) =>
        !current || Date.parse(row?.createdAt) > Date.parse(current.createdAt) ? row : current, undefined);
      const login = latest?.author?.login;
      if (!latest || !Number.isFinite(Date.parse(latest.createdAt)) || typeof login !== 'string' || !login) {
        entries.delete(scope);
        return;
      }
      entries.delete(scope);
      entries.set(scope, { timestamp: latest.createdAt, author: fingerprint(scope, login), expires: now() + 600_000 });
      if (entries.size > capacity) entries.delete(entries.keys().next().value!);
    },
    apply(owner: string, threads: Thread[]) {
      for (const thread of threads) {
        const buyer = thread?.interlocutor?.login;
        if (!thread?.id || !thread.lastMessageDateTime || typeof buyer !== 'string' || !buyer) continue;
        const scope = key(owner, thread.id);
        const entry = entries.get(scope);
        if (!entry || entry.expires <= now() || entry.timestamp !== thread.lastMessageDateTime) continue;
        thread.needsReply = entry.author === fingerprint(scope, buyer);
      }
    },
    forget(owner: string, id: string) { entries.delete(key(owner, id)); },
  };
}
