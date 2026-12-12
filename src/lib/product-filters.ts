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
  if (key === 'manufacturer') return product.manufacturer ?? product.brand;
  if (key === 'ean') return product.ean ?? product.global_unique_id;
  if (key === 'price') return product.price ?? product.regular_price;
  if (['weight', 'height', 'width', 'length'].includes(key)) return product[key] ?? product.dimensions?.[key];
  return product[key];
}
const normalized = (value: string) => value.trim().toLocaleLowerCase('pl');
export function matchesProductFilters(product: CatalogProduct, filters: ProductFilters): boolean {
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
