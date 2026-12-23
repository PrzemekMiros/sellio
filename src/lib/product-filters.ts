import type { CatalogProduct } from './products-table-store';

export const textFilters = [
  ['tags', 'Tagi'], ['attributes', 'Parametry przypisane'], ['categories', 'Kategoria'],
  ['manufacturer', 'Producent'], ['supplier', 'Dostawca'], ['name', 'Nazwa produktu'],
  ['id', 'Numer ID'], ['ean', 'EAN'], ['sku', 'SKU'], ['asin', 'ASIN'],
  ['tax_rate', 'VAT'], ['stock_location', 'Lokalizacja'],
] as const;
export const rangeFilters = [
  ['stock_quantity', 'Stan'], ['price', 'Cena'], ['weight', 'Waga'],
  ['height', 'Wysokość'], ['width', 'Szerokość'], ['length', 'Długość'],
] as const;
export type ProductFilters = Record<string, string | number | undefined>;
export const selectFilters = new Set(['categories', 'manufacturer', 'supplier']);
export function filterValues(value: unknown): string[] {
  if (value == null) return [];
  if (Array.isArray(value)) return value.flatMap(filterValues);
  if (typeof value === 'object') {
    const item = value as Record<string, unknown>;
    return [item.name ?? item.label, item.options ?? item.value].flatMap(filterValues);
  }
  return [String(value)].filter(value => value.trim() !== '');
}
export function productFilterValue(product: CatalogProduct, key: string): unknown {
  if (key === 'manufacturer') {
    const direct = [product.manufacturer, product.brand, product.brands].flatMap(filterValues);
    if (direct.some(value => value.trim())) return direct;
    // WooCommerce stores may expose the manufacturer as a product attribute.
    return (Array.isArray(product.attributes) ? product.attributes : [])
      .filter((attribute: { name?: string; slug?: string }) =>
        [attribute.name, attribute.slug].some(name =>
          /^(pa_)?(producent|marka|manufacturer|brand)$/i.test(String(name ?? '').trim())))
      .flatMap((attribute: { options?: unknown; value?: unknown }) => filterValues(attribute.options ?? attribute.value));
  }
  if (key === 'ean') return product.ean ?? product.global_unique_id;
  if (key === 'price') return product.price ?? product.regular_price;
  if (['weight', 'height', 'width', 'length'].includes(key)) return product[key] ?? product.dimensions?.[key];
  return product[key];
}
const normalized = (value: string) => value.trim().toLocaleLowerCase('pl');
export function matchesProductFilters(product: CatalogProduct, filters: ProductFilters): boolean {
  if (filters.issue && !productIssues(product).includes(filters.issue as ProductIssue)) return false;
  for (const [key] of textFilters) {
    const search = normalized(String(filters[key] ?? ''));
    if (!search) continue;
    const values = filterValues(productFilterValue(product, key));
    if (selectFilters.has(key)) {
      if (!values.some(value => normalized(value) === search)) return false;
    } else if (!normalized(values.join(' ')).includes(search)) return false;
  }
  for (const [key] of rangeFilters) {
    const min = filters[`${key}_min`], max = filters[`${key}_max`];
    if (min == null && max == null) continue;
    const raw = productFilterValue(product, key);
    const value = Number(String(raw ?? '').trim().replace(',', '.'));
    if (raw == null || String(raw).trim() === '' || !Number.isFinite(value)) return false;
    if (min != null && value < Number(min)) return false;
    if (max != null && value > Number(max)) return false;
  }
  return true;
}

export const issueLabels = {
  ean: 'Brak EAN', sku: 'Brak SKU', weight: 'Brak lub błędna waga',
  dimensions: 'Niepełne lub błędne wymiary', price: 'Brak lub błędna cena',
  image: 'Brak zdjęcia', description: 'Brak opisu',
};
export type ProductIssue = keyof typeof issueLabels;
export type ProductQuality = { total: number; affected: number; counts: Partial<Record<ProductIssue, number>> };

export function catalogIssue(search: string) {
  const key = new URLSearchParams(search).get('issue');
  return key && Object.hasOwn(issueLabels, key) ? key as ProductIssue : undefined;
}

// Local preview counterpart of public.catalog_issues.
function productIssues(p: CatalogProduct) {
  const issues: ProductIssue[] = [];
  const invalid = (key: string) => {
    const n = Number(String(productFilterValue(p, key) ?? '').trim().replace(',', '.'));
    return !Number.isFinite(n) || n <= 0;
  };
  if (!String(productFilterValue(p, 'ean') ?? '').trim()) issues.push('ean');
  if (!String(p.sku ?? '').trim()) issues.push('sku');
  if (invalid('weight')) issues.push('weight');
  if (['length', 'width', 'height'].some(invalid)) issues.push('dimensions');
  if (invalid('price')) issues.push('price');
  if (!Array.isArray(p.images) || !p.images.some((i: any) => String(i?.url ?? i?.src ?? '').trim())) issues.push('image');
  if (![p.description, p.short_description].some(v => String(v ?? '').replace(/<[^>]*>|&nbsp;|&#160;/gi, '').trim())) issues.push('description');
  return issues;
}

export function productQuality(products: CatalogProduct[]): ProductQuality {
  const counts: ProductQuality['counts'] = {};
  let affected = 0;
  for (const product of products) {
    const issues = productIssues(product);
    if (issues.length) affected++;
    for (const key of issues) counts[key] = (counts[key] ?? 0) + 1;
  }
  return { total: products.length, affected, counts };
}
