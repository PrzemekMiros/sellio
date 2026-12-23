/** Shared fixture for the demo panel and the localhost AI responder. Never reads marketplace accounts.
 * @param {'allegro' | 'ebay'} marketplace
 * @returns {import('./message-commerce-context.ts').MessageCommerceContext}
 */
export function demoMessageCommerceContext(marketplace) {
  return {
    products: [],
    orders: [{ id: 'DEMO-1042', related: marketplace === 'allegro', status: marketplace === 'ebay' ? 'FULFILLED' : 'SENT',
      total: '149.00', currency: 'PLN', products: [{ id: 'demo-product', name: 'Przykładowy produkt', sku: 'DEMO-01', quantity: 1 }] }],
    nextOffset: null, warnings: [], scope: 'Dane demonstracyjne — przykładowe zamówienie i produkt.',
  };
}
