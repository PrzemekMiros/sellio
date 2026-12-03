export const namespaces = ['sellio-connector', 'sellio-allegro', 'sellio-ebay', 'sellio-ai'] as const;

/** Unknown records stop migration rather than silently losing a newly added data type. */
export function migrationAction(namespace: string, key: string, data: any, registeredStores: Set<string>) {
  if (namespace === 'sellio-connector') {
    if (/^(product|product-override|allegro-draft):/.test(key)) return { skip: 'old-products' };
    if (key.startsWith('store:')) {
      if (!registeredStores.has(key.slice(6))) return { skip: 'removed-connection' };
      const metadata = { ...data.metadata, product_count: 0 };
      delete metadata.catalog_imported_at;
      if (metadata.catalog_status === 'imported') metadata.catalog_status = 'connected';
      return { data: { ...data, metadata } };
    }
    // Keep publication receipts/locks: dropping them could allow duplicate external offers.
    if (/^(event|allegro-template|allegro-publication):/.test(key)) return { data };
  }
  if (namespace === 'sellio-allegro' || namespace === 'sellio-ebay') {
    if (key.startsWith('state:')) return { skip: 'temporary-oauth' };
    if (key.startsWith('account:')) return { data };
  }
  if (namespace === 'sellio-ai' && key.startsWith('settings:')) return { data };
  throw new Error(`Unknown record type in ${namespace}; migration stopped.`);
}

export function canonical(value: any): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
}
