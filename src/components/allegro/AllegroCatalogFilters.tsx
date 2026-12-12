import { useEffect, useRef, useState } from 'react';
import { Input, Select } from 'antd';
import AdminAntProvider from '../ui/AdminAntProvider';

type StoreOption = { value: string; label: string };

const sortOptions = [
  { value: 'default', label: 'Domyślne' },
  { value: 'name', label: 'Nazwa A–Z' },
  { value: 'price-desc', label: 'Cena: od najwyższej' },
  { value: 'stock-desc', label: 'Stan: od najwyższego' },
];

export default function AllegroCatalogFilters() {
  const storeRef = useRef<HTMLSelectElement>(null);
  const sortRef = useRef<HTMLSelectElement>(null);
  const [query, setQuery] = useState('');
  const [store, setStore] = useState('');
  const [sort, setSort] = useState('default');
  const [stores, setStores] = useState<StoreOption[]>([]);
  const [locked, setLocked] = useState(false);

  useEffect(() => {
    const updateStores = (event: Event) => {
      const options = (event as CustomEvent<{ stores?: StoreOption[] }>).detail.stores || [];
      setStores(options);
    };
    const updateLock = (event: Event) => setLocked((event as CustomEvent<{ locked: boolean }>).detail.locked);
    window.addEventListener('allegro:filters-stores', updateStores);
    window.addEventListener('allegro:filters-lock', updateLock);
    window.dispatchEvent(new Event('allegro:filters-ready'));
    return () => {
      window.removeEventListener('allegro:filters-stores', updateStores);
      window.removeEventListener('allegro:filters-lock', updateLock);
    };
  }, []);

  const notify = (element: HTMLInputElement | HTMLSelectElement, type: 'input' | 'change') => {
    element.dispatchEvent(new Event(type, { bubbles: true }));
  };

  return <AdminAntProvider>
    <div className="grid grid-cols-1 gap-3 border-b border-[var(--border)] px-3 py-3 md:grid-cols-2 xl:grid-cols-[minmax(0,2.4fr)_minmax(0,1.55fr)_minmax(0,1fr)]" data-products-filters>
      <Input className="!h-[42px] !px-3 !text-sm" classNames={{ input: 'focus:!outline-none focus:!shadow-none' }} aria-label="Filtruj produkty" placeholder="Filtruj produkty po nazwie lub SKU" data-products-search
        prefix={<svg className="mr-2 size-5 text-[var(--muted)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><circle cx="10" cy="10" r="7" /><path d="m15 15 5 5" /></svg>}
        allowClear disabled={locked} value={query} onChange={event => setQuery(event.target.value)} />
      <Select data-products-store className="!h-[42px] !text-sm !font-semibold" aria-label="Wybierz magazyn" disabled={locked || !stores.length} value={store} options={[{ value: '', label: stores.length ? 'Wszystkie magazyny' : 'Wszystkie magazyny' }, ...stores]} onChange={value => {
        setStore(value);
        if (storeRef.current) { storeRef.current.value = value; notify(storeRef.current, 'change'); }
      }} />
      <Select data-products-sort className="!h-[42px] !text-sm" aria-label="Sortowanie" value={sort} options={sortOptions} disabled={locked} onChange={value => {
        setSort(value);
        if (sortRef.current) { sortRef.current.value = value; notify(sortRef.current, 'change'); }
      }} />
      <select hidden ref={storeRef} data-products-store-native aria-hidden="true" tabIndex={-1} defaultValue=""><option value="">Wszystkie magazyny</option></select>
      <select hidden ref={sortRef} data-products-sort-native aria-hidden="true" tabIndex={-1} defaultValue="default"><option value="default">Domyślne</option></select>
    </div>
  </AdminAntProvider>;
}
