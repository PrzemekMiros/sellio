import { useMemo } from 'react';
import { Button, Input, InputNumber, Select } from 'antd';
import type { CatalogProduct } from '../../lib/products-table-store';
import { filterValues, productFilterValue, rangeFilters, selectFilters, textFilters, type ProductFilters } from '../../lib/product-filters';

export default function ProductFiltersPanel({ products, facets, value, onChange, disabled }: {
  products: CatalogProduct[]; facets?: Record<string, string[]>; value: ProductFilters; onChange: (value: ProductFilters) => void; disabled: boolean;
}) {
  const options = useMemo(() => Object.fromEntries([...selectFilters].map(key => [key,
    [...new Set(facets ? facets[key] || [] : products.flatMap(product => filterValues(productFilterValue(product, key))))]
      .sort((a, b) => a.localeCompare(b, 'pl')).map(label => ({ value: label, label })),
  ])), [products, facets]);
  const update = (key: string, next: string | number | undefined) => onChange({ ...value, [key]: next });
  return <section id="products-advanced-filters" aria-label="Filtry zaawansowane" className="product-advanced-filters min-[768px]:max-[1279px]:px-3.5 border-b border-[var(--border)] bg-[var(--surface)] px-3 py-3.5">
    <div className="grid grid-cols-1 gap-x-3 gap-y-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
      {textFilters.map(([key, label]) => <div key={key} className="min-w-0">
        <label htmlFor={`product-filter-${key}`} className="mb-1.5 block text-xs text-[var(--muted)]">{label}</label>
        {selectFilters.has(key) ? <Select data-filter-selected={value[key] != null && value[key] !== ''} id={`product-filter-${key}`} aria-label={label} className="!w-full" allowClear showSearch optionFilterProp="label"
          disabled={disabled} placeholder="Wszystkie" notFoundContent="Brak danych w produktach" options={options[key]} value={value[key] as string | undefined}
          onChange={next => update(key, next)} /> : <Input data-filter-selected={value[key] != null && value[key] !== ''} id={`product-filter-${key}`} aria-label={label} allowClear disabled={disabled}
          value={value[key] ?? ''} onChange={event => update(key, event.target.value)} />}
      </div>)}
      {rangeFilters.map(([key, label]) => <fieldset key={key} className="m-0 min-w-0 border-0 p-0">
        <legend className="!mb-1.5 !w-auto !border-0 !p-0 !text-xs !text-[var(--muted)]">{label}</legend>
        <div className="flex min-w-0 gap-2">
          {(['min', 'max'] as const).map(bound => <InputNumber data-filter-selected={value[`${key}_${bound}`] != null && value[`${key}_${bound}`] !== ''} key={bound} aria-label={`${label} ${bound === 'min' ? 'od' : 'do'}`}
            className="!w-full !min-w-0" placeholder={bound === 'min' ? 'Od' : 'Do'} disabled={disabled}
            value={value[`${key}_${bound}`] as number | undefined} onChange={next => update(`${key}_${bound}`, next ?? undefined)} />)}
        </div>
      </fieldset>)}
    </div>
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
      <span className="text-sm text-[var(--muted)]">Filtry działają łącznie w całym wybranym katalogu.</span>
      <Button disabled={disabled || !Object.values(value).some(v => v != null && v !== '')} onClick={() => onChange({})}>Wyczyść filtry zaawansowane</Button>
    </div>
  </section>;
}
