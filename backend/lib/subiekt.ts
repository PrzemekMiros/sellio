export function subiektProducts(input: any) {
  if (!input || input.version !== 1 || !Array.isArray(input.products) || input.products.length > 100) throw new Error('Partia musi zawierać maksymalnie 100 produktów (version: 1).');
  const ids = new Set<string>();
  return input.products.map((row: any) => {
    if (!row || typeof row.id !== 'string' || !/^\d{1,12}$/.test(row.id) || ids.has(row.id)) throw new Error('Nieprawidłowy lub powtórzony identyfikator towaru.');
    ids.add(row.id);
    if (typeof row.name !== 'string' || !row.name.trim() || row.name.length > 500 || typeof row.sku !== 'string' || row.sku.length > 100) throw new Error('Nieprawidłowa nazwa lub symbol towaru.');
    if (typeof row.price !== 'number' || !Number.isFinite(row.price) || row.price < 0 || typeof row.stock !== 'number' || !Number.isFinite(row.stock)) throw new Error('Nieprawidłowa cena lub stan magazynowy.');
    if (row.currency !== 'PLN' || typeof row.active !== 'boolean') throw new Error('Wymagana waluta PLN oraz pole active.');
    return { id: row.id, name: row.name.trim(), sku: row.sku.trim(), regular_price: row.price.toFixed(2), price: row.price.toFixed(2), sale_price: '', stock_quantity: row.stock, manage_stock: true, stock_status: row.stock > 0 ? 'instock' : 'outofstock', status: row.active ? 'publish' : 'draft', currency: 'PLN', source: 'subiekt', updated_at: new Date().toISOString() };
  });
}
