export async function prestaStock(metadata: Record<string, unknown>, id: string, change?: { quantity: number; expected_quantity: number }, fetcher: typeof fetch = fetch) {
  if (!/^\d+(?::\d+)?$/.test(id)) throw new Error('Nieprawidłowy identyfikator produktu PrestaShop.');
  if (change && (!Number.isSafeInteger(change.quantity) || change.quantity < 0 || change.quantity > 2147483647 || !Number.isSafeInteger(change.expected_quantity))) throw new Error('Odśwież stan i podaj prawidłową ilość.');
  const [product, variant = '0'] = id.split(':');
  const url = new URL(String(metadata.catalog_url)); url.searchParams.set('action', 'stock'); url.searchParams.set('id', product); url.searchParams.set('attribute_id', variant);
  const response = await fetcher(url, { method: change ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'X-Sellio-Catalog-Token': String(metadata.catalog_token || '') }, ...(change ? { body: JSON.stringify(change) } : {}), signal: AbortSignal.timeout(20000), redirect: 'error' });
  const data = await response.json().catch(() => null);
  if (response.status === 409) return { conflict: true as const, quantity: Number.isSafeInteger(data?.quantity) ? data.quantity as number : null, error: 'Konflikt stanu. PrestaShop/Base.com jest źródłem nadrzędnym. Odśwież stan przed ponowną zmianą.' };
  if (!response.ok || !Number.isSafeInteger(data?.quantity)) throw new Error('Nie potwierdzono operacji w PrestaShop. Odśwież stan przed ponowną próbą.');
  return { conflict: false as const, quantity: data.quantity as number };
}
