type Thread = { id: string; closed?: boolean; needsReply?: boolean };
type Page<T> = { threads: T[]; nextOffset?: number; hasMore?: boolean; warning?: string };

// Publish a complete snapshot only. Reading a filtered page must never replace it.
export async function pendingReplies<T extends Thread>(
  pageSize: number, readPage: (offset: number) => Promise<Page<T>>,
  resolveStatus: (thread: T) => Promise<boolean>, cancelled: () => boolean,
) {
  const seen = new Set<string>();
  const pending = new Set<string>();
  let offset = 0;
  while (!cancelled()) {
    const page = await readPage(offset);
    if (page.warning || cancelled()) return null;
    const unique = page.threads.filter(thread => {
      if (seen.has(thread.id)) return false;
      seen.add(thread.id);
      return true;
    });
    for (let i = 0; i < unique.length; i += 3) {
      if (cancelled()) return null;
      await Promise.all(unique.slice(i, i + 3).map(async thread => {
        if (!thread.closed && (thread.needsReply ?? await resolveStatus(thread))) pending.add(thread.id);
      }));
    }
    if (!(page.hasMore ?? page.threads.length === pageSize)) return pending;
    const next = page.nextOffset ?? offset + page.threads.length;
    if (!unique.length || !Number.isSafeInteger(next) || next <= offset) return null;
    offset = next;
  }
  return null;
}
