type Offer = { id: string; listingId?: string };
type OfferPage<T> = { offers: T[]; total: number; nextOffset: number; environment: string; warning?: string };

// Trading pages are independent; Inventory pages fan out to SKU requests on the server.
// Keep Inventory sequential and cap Trading at three concurrent reads.
export async function loadEbayOffers<T extends Offer>(
  read: (source: 'listings' | 'inventory', offset: number) => Promise<OfferPage<T>>,
  update: (offers: T[], environment: string) => void,
  signal: AbortSignal,
) {
  const pages = { listings: new Map<number, T[]>(), inventory: new Map<number, T[]>() };
  const warnings = new Set<string>();
  const accept = (source: 'listings' | 'inventory', offset: number, data: OfferPage<T>) => {
    signal.throwIfAborted();
    if (!Array.isArray(data.offers) || !Number.isSafeInteger(data.total) || data.total < 0
      || !Number.isSafeInteger(data.nextOffset) || (data.nextOffset < data.total && data.nextOffset <= offset)) {
      throw new Error('Nie udało się pobrać całej listy ofert.');
    }
    pages[source].set(offset, data.offers);
    if (data.warning) warnings.add(data.warning);
    const unique = new Map<string, T>();
    for (const sourcePages of [pages.listings, pages.inventory]) {
      for (const [, rows] of [...sourcePages].sort(([a], [b]) => a - b)) {
        for (const row of rows) {
          const key = row.listingId ? `listing:${row.listingId}` : `inventory:${row.id}`;
          if (!unique.has(key)) unique.set(key, row);
        }
      }
    }
    update([...unique.values()], data.environment);
  };
  await Promise.all((['listings', 'inventory'] as const).map(async source => {
    try {
      signal.throwIfAborted();
      const first = await read(source, 0);
      accept(source, 0, first);
      if (source === 'inventory') {
        let current = first;
        while (current.nextOffset < current.total) {
          signal.throwIfAborted();
          const offset = current.nextOffset;
          current = await read(source, offset);
          accept(source, offset, current);
        }
      } else {
        let next = first.nextOffset;
        let stopped = false;
        const workers = Array.from({ length: 3 }, async () => {
          while (!stopped && next < first.total) {
            signal.throwIfAborted();
            const offset = next;
            next += 200;
            try { accept(source, offset, await read(source, offset)); }
            catch (error) { stopped = true; throw error; }
          }
        });
        const results = await Promise.allSettled(workers);
        const failed = results.find(result => result.status === 'rejected');
        if (failed?.status === 'rejected') throw failed.reason;
      }
    } catch (error) {
      if (signal.aborted) return;
      warnings.add(`${source === 'listings' ? 'Aktywne aukcje' : 'Oferty i szkice Inventory'}: ${error instanceof Error ? error.message : 'Błąd pobierania.'}`);
    }
  }));
  return [...warnings];
}
