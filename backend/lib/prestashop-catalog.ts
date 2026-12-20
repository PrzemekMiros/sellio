/** A page must explicitly enumerate every parent's combinations, including an empty list. */
export function completePrestaShopPage(products: Record<string, any>[]): boolean {
  const parents = products.filter(product => !String(product.id).includes(':'));
  const rows = new Map(products.map(product => [product.id, product]));
  if (rows.size !== products.length) return false;
  const expected = new Set<string>();
  for (const parent of parents) {
    if (!Array.isArray(parent.combination_ids) || parent.combination_ids.some((id: unknown) => typeof id !== 'string' || !/^[1-9]\d*$/.test(id))
      || new Set(parent.combination_ids).size !== parent.combination_ids.length
      || (parent.type === 'variable' && !parent.combination_ids.length)) return false;
    expected.add(parent.id);
    for (const id of parent.combination_ids) {
      const key = `${parent.id}:${id}`, variant = rows.get(key);
      if (!variant || variant.product_id !== parent.id || variant.variation_id !== id || variant.type !== 'variation') return false;
      expected.add(key);
    }
  }
  return expected.size === products.length && products.every(product => expected.has(product.id));
}
