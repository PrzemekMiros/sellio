export const plans = [
  { name: 'Starter', limit: 100, price: 29, note: 'na start' },
  { name: 'Basic', limit: 500, price: 89 },
  { name: 'Professional', limit: 2000, price: 199 },
  { name: 'Business', limit: 5000, price: 399 },
].map(plan => ({
  ...plan,
  orders: `Do ${plan.limit.toLocaleString('pl-PL', { useGrouping: 'always' })} zamówień/mies.`,
}));

export const planForOrders = (count: number) =>
  plans.find(plan => count <= plan.limit) ?? plans[plans.length - 1];
