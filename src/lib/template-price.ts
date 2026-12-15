export function productTemplatePrice(product: Record<string, unknown>): string {
  for (const candidate of [product.price, product.sale_price, product.regular_price]) {
    const value = typeof candidate === 'number' ? candidate : typeof candidate === 'string' && candidate.trim() ? Number(candidate.replace(/[\s\u00a0]/g, '').replace(',', '.')) : NaN;
    if (Number.isFinite(value) && value > 0) return String(value);
  }
  return '';
}

export function formatTemplatePrice(value: string): string {
  const amount = productTemplatePrice({ price: value });
  return amount ? new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN', useGrouping: false }).format(Number(amount)) : '';
}
