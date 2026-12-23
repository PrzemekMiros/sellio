/** Per-mounted inbox only: no persistent customer data or shared account cache. */
export function createMessageListCache<T>(ttl = 60_000, limit = 300, now = Date.now) {
  const entries = new Map<string, { expires: number; promise: Promise<T> }>();
  return {
    set(key: string, value: T) {
      entries.delete(key);
      entries.set(key, { expires: now() + ttl, promise: Promise.resolve(value) });
      while (entries.size > limit) entries.delete(entries.keys().next().value!);
    },
    read(key: string, fetch: () => Promise<T>): Promise<T> {
      const cached = entries.get(key);
      if (cached && cached.expires > now()) return cached.promise;
      const entry = { expires: now() + ttl, promise: Promise.resolve().then(fetch) };
      entries.delete(key);
      entries.set(key, entry);
      while (entries.size > limit) entries.delete(entries.keys().next().value!);
      void entry.promise.catch(() => { if (entries.get(key) === entry) entries.delete(key); });
      return entry.promise;
    },
    clear() { entries.clear(); },
    delete(key: string) { entries.delete(key); },
  };
}
