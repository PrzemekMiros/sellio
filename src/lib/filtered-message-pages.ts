/** Provider offsets and visible page numbers differ when a mailbox is filtered. */
export function createFilteredMessagePager<T extends { id: string }>(
  size: number,
  fetchPage: (offset: number) => Promise<{ items: T[]; nextOffset: number; hasMore: boolean }>,
  matches: (item: T) => Promise<boolean>,
  concurrency = 1,
) {
  type Cursor = { offset: number; buffer: T[]; remaining: T[]; more: boolean; seen: Set<string> };
  const starts = new Map<number, Cursor>([[0, { offset: 0, buffer: [], remaining: [], more: true, seen: new Set() }]]);
  const pages = new Map<number, { threads: T[]; hasMore: boolean }>();
  const load = async (page: number, cancelled: () => boolean, onProgress?: (rows: T[]) => void) => {
    const cached = pages.get(page);
    if (cached) return cached;
    const start = starts.get(page);
    if (!start) throw new Error('Najpierw wczytaj poprzednią stronę rozmów.');
    // Commit only a completed page: a failed request can safely be retried.
    const cursor = { ...start, buffer: [...start.buffer], seen: new Set(start.seen) };
    while (cursor.buffer.length <= size && (cursor.more || cursor.remaining.length)) {
      if (cancelled()) throw new Error('Liczenie stron przerwane.');
      if (!cursor.remaining.length) {
        const batch = await fetchPage(cursor.offset);
        if (batch.hasMore && batch.nextOffset <= cursor.offset) throw new Error('Nieprawidłowa paginacja rozmów.');
        cursor.remaining = batch.items;
        cursor.offset = batch.nextOffset;
        cursor.more = batch.hasMore;
      }
      while (cursor.remaining.length && cursor.buffer.length <= size) {
        if (cancelled()) throw new Error('Liczenie stron przerwane.');
        // One extra match proves there is a next page. Defer the rest of the batch.
        const group = cursor.remaining.slice(0, concurrency).filter(item => {
          if (cursor.seen.has(item.id)) return false;
          cursor.seen.add(item.id);
          return true;
        });
        cursor.remaining = cursor.remaining.slice(concurrency);
        const selected = await Promise.all(group.map(matches));
        if (cancelled()) throw new Error('Liczenie stron przerwane.');
        group.forEach((item, index) => { if (selected[index]) cursor.buffer.push(item); });
      }
      if (cursor.more && cursor.buffer.length <= size && !cancelled()) onProgress?.(cursor.buffer.slice());
    }
    const result = { threads: cursor.buffer.slice(0, size), hasMore: cursor.buffer.length > size };
    pages.set(page, result);
    starts.set(page + 1, { ...cursor, buffer: cursor.buffer.slice(size) });
    return result;
  };
  // Counting and user navigation share the same requests and cached pages.
  let pending = Promise.resolve();
  const read = (page: number, cancelled: () => boolean = () => false, onProgress?: (rows: T[]) => void) => {
    const result = pending.then(() => load(page, cancelled, onProgress));
    pending = result.then(() => undefined, () => undefined);
    return result;
  };
  return Object.assign(read, {
    countPages: async (cancelled: () => boolean) => {
      let page = 0;
      while (!cancelled()) {
        const result = await read(page, cancelled);
        if (!result.hasMore) return result.threads.length || page ? page + 1 : 0;
        page++;
      }
      return null;
    },
  });
}
