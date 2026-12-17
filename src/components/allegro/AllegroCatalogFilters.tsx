import { useEffect, useRef, useState } from 'react';
import { Input, Select } from 'antd';
import AdminAntProvider from '../ui/AdminAntProvider';
import { readTablePreference } from '../../lib/table-preferences';

type StoreOption = { value: string; label: string };

const stockOptions = [
  { value: 'available', label: 'W magazynie' },
  { value: 'empty', label: 'Brak w magazynie' },
  { value: 'unknown', label: 'Nieokreślony stan' },
];

const statusOptions = [{ value: 'listed', label: 'Wystawiony' }, { value: 'activating', label: 'W kolejce' }, { value: 'draft', label: 'Szkic' }, { value: 'missing', label: 'Brak oferty' }, { value: 'checking', label: 'Sprawdzanie' }, { value: 'no-sku', label: 'Brak indeksu' }, { value: 'disconnected', label: 'Połącz konto' }];

export default function AllegroCatalogFilters() {
  const storeRef = useRef<HTMLSelectElement>(null);
  const statusRef = useRef<HTMLSelectElement>(null);
  const [status, setStatus] = useState('');
  const stockRef = useRef<HTMLSelectElement>(null);
  const [query, setQuery] = useState('');
  const [store, setStore] = useState('');
  const [stock, setStock] = useState<string>(() => readTablePreference('stock', ''));
  const [stores, setStores] = useState<StoreOption[]>([]);
  const [locked, setLocked] = useState(false);

  useEffect(() => {
    const updateStores = (event: Event) => {
      const options = (event as CustomEvent<{ stores?: StoreOption[] }>).detail.stores || [];
      setStores(options);
      setStore(storeRef.current?.value || '');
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
    <div className="grid grid-cols-1 gap-3 border-b border-[var(--border)] px-3 py-3 md:grid-cols-2 xl:grid-cols-[minmax(0,2.4fr)_minmax(0,1.55fr)_minmax(0,1fr)_minmax(0,1fr)]" data-products-filters>
      <Input className="!h-[42px] !px-3 !text-sm" classNames={{ input: 'focus:!outline-none focus:!shadow-none' }} aria-label="Filtruj produkty" placeholder="Filtruj produkty po nazwie lub SKU"
        prefix={<svg className="mr-2 size-5 text-[var(--muted)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><circle cx="10" cy="10" r="7" /><path d="m15 15 5 5" /></svg>}
        allowClear disabled={locked} value={query} onChange={event => setQuery(event.target.value)} />
      <Select data-products-store data-filter-selected={Boolean(store)} className="!h-[42px] !text-sm !font-semibold" aria-label="Wybierz magazyn" disabled={locked || !stores.length} value={store} options={[{ value: '', label: stores.length ? 'Wszystkie magazyny' : 'Wszystkie magazyny' }, ...stores]} onChange={value => {
        setStore(value);
        if (storeRef.current) { storeRef.current.value = value; notify(storeRef.current, 'change'); }
      }} />
      <Select data-filter-selected={Boolean(stock)} className="!h-[42px] !min-w-0 !flex-1 !text-sm" aria-label="Filtruj dostępność" placeholder="Każda dostępność" allowClear disabled={locked} value={stock || undefined} options={stockOptions} onChange={value => {
        setStock(value);
        if (stockRef.current) { stockRef.current.value = value || ''; notify(stockRef.current, 'change'); }
      }} />
      <Select data-filter-selected={Boolean(status)} className="!h-[42px] !min-w-0 !text-sm" aria-label="Filtruj status Allegro" placeholder="Status" allowClear disabled={locked} value={status || undefined} options={statusOptions} onChange={value => {
        setStatus(value || '');
        if (statusRef.current) { statusRef.current.value = value || ''; notify(statusRef.current, 'change'); }
      }} />
      <select hidden ref={statusRef} data-products-status-native aria-hidden="true" tabIndex={-1} defaultValue=""><option value="">Wszystkie statusy</option>{statusOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
      <select hidden ref={storeRef} data-products-store-native aria-hidden="true" tabIndex={-1} defaultValue=""><option value="">Wszystkie magazyny</option>{stores.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
      <select hidden ref={stockRef} data-products-stock-native aria-hidden="true" tabIndex={-1} defaultValue={stock}><option value="">Każda dostępność</option>{stockOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
    </div>
  </AdminAntProvider>;
}
