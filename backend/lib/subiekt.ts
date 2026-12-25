export type SubiektCatalogProduct = { id: string; name: string; sku: string; regular_price: string; price: string; sale_price: ''; stock_quantity: number; manage_stock: true; stock_status: 'instock' | 'outofstock'; status: 'publish' | 'draft'; currency: 'PLN'; source: 'subiekt'; updated_at: string };

export function subiektProducts(input: any): SubiektCatalogProduct[] {
  if (!input || input.version !== 1 || !Array.isArray(input.products) || input.products.length > 100) throw new Error('Partia musi zawierać maksymalnie 100 produktów (version: 1).');
  const ids = new Set<string>();
  return input.products.map((row: any) => {
    if (!row || typeof row.id !== 'string' || !/^\d{1,12}$/.test(row.id) || ids.has(row.id)) throw new Error('Nieprawidłowy lub powtórzony identyfikator towaru.');
    ids.add(row.id);
    if (typeof row.name !== 'string' || !row.name.trim() || row.name.length > 500 || typeof row.sku !== 'string' || !row.sku.trim() || row.sku.length > 100) throw new Error('Nieprawidłowa nazwa lub pusty symbol towaru.');
    if (typeof row.price !== 'number' || !Number.isFinite(row.price) || row.price < 0 || typeof row.stock !== 'number' || !Number.isSafeInteger(row.stock) || row.stock < 0) throw new Error('Nieprawidłowa cena lub stan magazynowy. Synchronizacja centralnego zapasu obsługuje całkowite sztuki.');
    if (row.currency !== 'PLN' || typeof row.active !== 'boolean') throw new Error('Wymagana waluta PLN oraz pole active.');
    return { id: row.id, name: row.name.trim(), sku: row.sku.trim(), regular_price: row.price.toFixed(2), price: row.price.toFixed(2), sale_price: '', stock_quantity: row.stock, manage_stock: true, stock_status: row.stock > 0 ? 'instock' : 'outofstock', status: row.active ? 'publish' : 'draft', currency: 'PLN', source: 'subiekt', updated_at: new Date().toISOString() };
  });
}

export function subiektStockItems(input: any) {
  if (!input || input.version !== 1 || !Array.isArray(input.items) || input.items.length > 100) throw new Error('Partia stanów musi zawierać maksymalnie 100 pozycji (version: 1).');
  const ids = new Set<string>();
  return input.items.map((row: any) => {
    if (!row || typeof row.id !== 'string' || !/^\d{1,12}$/.test(row.id) || ids.has(row.id)) throw new Error('Nieprawidłowy lub powtórzony identyfikator towaru.');
    ids.add(row.id);
    if (typeof row.name !== 'string' || !row.name.trim() || row.name.length > 500 || typeof row.sku !== 'string' || !row.sku.trim() || row.sku.length > 100 || typeof row.stock !== 'number' || !Number.isSafeInteger(row.stock) || row.stock < 0) throw new Error('Nieprawidłowe dane stanu. Wymagane są nieujemne całkowite sztuki i symbol towaru.');
    return { id: row.id, name: row.name.trim(), sku: row.sku.trim(), stock: row.stock };
  });
}
