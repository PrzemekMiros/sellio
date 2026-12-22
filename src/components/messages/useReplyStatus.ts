import { useCallback, useEffect, useRef, useState } from 'react';
import { authenticatedFetch } from '../../lib/auth';
import { messageNeedsReply, type ReplyStatusMessage } from '../../lib/message-reply-status';

type Thread = { id: string; interlocutor: { login: string }; needsReply?: boolean; lastMessageDateTime?: string; latestMessageId?: string };
type Status = { version: string; value: boolean | undefined };
const version = (thread: Thread) => thread.lastMessageDateTime || thread.latestMessageId || '';

export function useReplyStatus(threads: Thread[], selected: Thread | null, messages: ReplyStatusMessage[], checkAllegro: boolean) {
  const cache = useRef<Record<string, Status>>({});
  const generation = useRef(0);
  const [statuses, setStatuses] = useState(cache.current);
  const save = useCallback((thread: Thread, value: boolean | undefined) => {
    cache.current = { ...cache.current, [thread.id]: { version: version(thread), value } };
    setStatuses(cache.current);
  }, []);
  useEffect(() => {
    if (selected) save(selected, messageNeedsReply(messages, selected.interlocutor.login));
  }, [selected, messages, save]);

  useEffect(() => {
    if (!checkAllegro) return;
    const controller = new AbortController();
    const revision = generation.current;
    void (async () => {
      // One request at a time: status checks must not compete with opening conversations.
      for (const thread of threads) {
        if (controller.signal.aborted) break;
        if (typeof thread.needsReply === 'boolean') continue;
        const previous = cache.current[thread.id];
        if (previous?.version === version(thread)) continue;
        try {
          const response = await authenticatedFetch(`/v1/admin/allegro/messaging/threads/${encodeURIComponent(thread.id)}/messages?offset=0&limit=1`, {
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]),
          });
          const data = await response.json().catch(() => null);
          if (!response.ok || !Array.isArray(data?.messages)) throw new Error('Nie udało się sprawdzić statusu odpowiedzi.');
          if (!controller.signal.aborted && generation.current === revision && cache.current[thread.id] === previous) save(thread, messageNeedsReply(data.messages, thread.interlocutor.login));
        } catch {
          if (!controller.signal.aborted && generation.current === revision && cache.current[thread.id] === previous) save(thread, undefined);
        }
      }
    })();
    return () => controller.abort();
  }, [threads, selected?.id, checkAllegro, save]);

  return {
    needsReply: (thread: Thread) => statuses[thread.id]?.version === version(thread) ? statuses[thread.id].value : thread.needsReply,
    markAnswered: (thread: Thread) => save(thread, false),
    reset: () => {
      generation.current++;
      cache.current = {};
      if (selected) cache.current[selected.id] = { version: version(selected), value: messageNeedsReply(messages, selected.interlocutor.login) };
      setStatuses(cache.current);
    },
  };
}
