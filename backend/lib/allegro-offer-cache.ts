/** Short-lived, bounded read cache. Requests for the same key share one in-flight read. */
export class OfferReadCache<T> {
  private entries = new Map<string, { expiresAt: number; value: Promise<T> }>();
  get(key: string, read: () => Promise<T>): Promise<T> {
    const saved = this.entries.get(key);
    if (saved && saved.expiresAt > Date.now()) return saved.value;
    this.entries.delete(key);
    if (this.entries.size >= 500) this.entries.delete(this.entries.keys().next().value!);
    const value = read().catch(error => {
      if (this.entries.get(key)?.value === value) this.entries.delete(key);
      throw error;
    });
    this.entries.set(key, { value, expiresAt: Date.now() + 30_000 });
    return value;
  }
}

export function offerReadCaches<T>() {
  const scopes = new WeakMap<object, OfferReadCache<T>>();
  return (service: { fetcher?: typeof fetch }) => {
    // Production creates an OAuth service per request, but shares its fetcher.
    const scope = service.fetcher || service;
    let cache = scopes.get(scope);
    if (!cache) { cache = new OfferReadCache<T>(); scopes.set(scope, cache); }
    return cache;
  };
}
