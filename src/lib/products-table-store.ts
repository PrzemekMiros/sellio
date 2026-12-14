/** Client-only adapter between the React list and the existing product editor/workflows. */
export type CatalogProduct = Record<string, any>;
export type CatalogQuery = { page: number; pageSize: number; search?: string; store?: string; status?: string; stock?: string; sort?: string; direction?: string; filters?: Record<string, string | number | undefined> };
export type ProductTableSnapshot = {
  products: CatalogProduct[];
  stores: { value: string; label: string }[];
  selected: string[];
  total: number;
  loading: boolean;
  busy: boolean;
  ready: boolean;
  facets?: Record<string, string[]>;
};
const initial: ProductTableSnapshot = { products: [], stores: [], selected: [], total: 0, loading: true, busy: false, ready: false };
let state = initial;
const listeners = new Set<() => void>();
export const productKey = (product: CatalogProduct): string => JSON.stringify([
  product.__sellioConnection?.provider, product.__sellioConnection?.store_id, String(product.id),
]);
export const productStoreKey = (product: CatalogProduct): string => JSON.stringify([
  product.__sellioConnection?.provider, product.__sellioConnection?.store_id,
]);
type Actions = {
  query?: (query: CatalogQuery) => Promise<void>;
  select: (keys: string[]) => void;
  view: (keys: string[]) => void;
  edit: (product: CatalogProduct) => void;
  associations: (product: CatalogProduct) => void;
  remove: (product?: CatalogProduct) => Promise<void>;
  ai: () => Promise<void>;
  reload: () => Promise<void>;
  bulkEdit: (values: { status?: string; stock_quantity?: number; regular_price?: string }) => Promise<boolean>;
};
let actions: Actions;
export const productTable = {
  subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  snapshot: () => state,
  serverSnapshot: () => initial,
  update(patch: Partial<ProductTableSnapshot>) { state = { ...state, ...patch }; listeners.forEach(listener => listener()); },
  connect(handlers: Actions) { actions = handlers; productTable.update({ ready: true }); },
  get actions() { return actions; },
};
