import { catalogTableLayout, catalogTitleCell, catalogTitleLink, expandedFilterButton } from '../products/catalog-layout';
import { useState, type Key } from 'react';
import { Alert, Button, Dropdown, Input, InputNumber, Modal, Pagination, Select, Space, Tag } from 'antd';
import { FilterOutlined, SearchOutlined } from '@ant-design/icons';
import { ProTable, type ProColumns } from '@ant-design/pro-table';

type Product = { id: number; name: string; sku: string; store: string; price: number; stock: number; status: string };
const products: Product[] = Array.from({ length: 25 }, (_, index) => ({
  id: index + 1,
  name: `${['Donica tarasowa z włókna szklanego', 'Grill gazowy stalowy PatioChef', 'Hamak ogrodowy z moskitierą'][index % 3]} ${index + 1}`,
  sku: `DEMO-${String(index + 1).padStart(3, '0')}`,
  store: index % 4 === 3 ? 'PrestaShop · Sklep testowy' : 'WooCommerce · Sklep testowy',
  price: 349 + index * 217, stock: index % 5 === 0 ? 0 : 11 + index,
  status: index % 3 === 2 ? 'draft' : 'publish',
}));

/** Local fixture only: never connects to the catalog store, API or editor events. */
export default function CatalogExample() {
  const [query, setQuery] = useState('');
  const [store, setStore] = useState('');
  const [status, setStatus] = useState('');
  const [stock, setStock] = useState('');
  const [minPrice, setMinPrice] = useState<number | null>(null);
  const [advanced, setAdvanced] = useState(false);
  const [selected, setSelected] = useState<Key[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [mode, setMode] = useState('ready');
  const [preview, setPreview] = useState<Product>();
  const [notice, setNotice] = useState('');
  const reset = () => { setPage(1); setSelected([]); };
  const filtered = mode === 'empty' ? [] : products.filter(p =>
    `${p.name} ${p.sku}`.toLocaleLowerCase('pl').includes(query.toLocaleLowerCase('pl')) &&
    (!store || p.store.startsWith(store)) && (!status || p.status === status) &&
    (!stock || (stock === 'available' ? p.stock > 0 : p.stock === 0)) && (minPrice == null || p.price >= minPrice));
  const loading = mode === 'loading';
  const columns: ProColumns<Product>[] = [
    { title: 'Produkt', dataIndex: 'name', width: 310, onCell: () => ({ className: `products-title-cell ${catalogTitleCell}` }), render: (_, p) => <div className="flex min-w-0 items-center gap-3">
      <span aria-hidden="true" className="h-10 w-10 shrink-0 rounded bg-black/5" />
      <div className="min-w-0"><Button type="link" className={`!h-auto !whitespace-normal !border-0 !p-0 !text-left  !text-[var(--text)] ${catalogTitleLink}`} onClick={() => setPreview(p)}>{p.name}</Button><div className="text-xs opacity-60">SKU: {p.sku} · ID: demo-product-{p.id}</div></div>
    </div> },
    { title: 'Magazyn', dataIndex: 'store', width: 190, render: (_, p) => <span className="text-xs text-[var(--muted)]">{p.store}</span> },
    { title: 'Cena', dataIndex: 'price', width: 120, align: 'right', sorter: (a, b) => a.price - b.price, render: (_, p) => <span className="sellnexo-table-price">{p.price.toLocaleString('pl-PL', { minimumFractionDigits: 2 })} PLN</span> },
    { title: 'Stan', dataIndex: 'stock', width: 90, align: 'right', sorter: (a, b) => a.stock - b.stock },
    { title: 'Status', dataIndex: 'status', width: 140, render: (_, p) => <Tag color={p.status === 'publish' ? 'success' : undefined}>{p.status === 'publish' ? 'Opublikowany' : 'Szkic'}</Tag> },
    { title: 'Akcje', valueType: 'option', width: 90, render: (_, p) => <Dropdown trigger={['click']} menu={{ items: [
      { key: 'edit', label: 'Edytuj produkt', onClick: () => setPreview(p) },
      { key: 'links', label: 'Powiązania', onClick: () => setNotice('Przykład powiązania: WooCommerce · Sklep testowy. Dane katalogu nie są zmieniane.') },
      { key: 'delete', label: 'Usuń z katalogu', danger: true, onClick: () => setNotice('To podgląd komponentu. Produkt nie został usunięty.') },
    ] }}><Button aria-label={`Akcje produktu ${p.name}`}>•••</Button></Dropdown> },
  ];
  return <Space direction="vertical" size={16} className="design-ant-full w-full">
    <Space wrap><span>Stan tabeli</span><Select aria-label="Stan tabeli" value={mode} onChange={value => { setMode(value); reset(); }} options={[{ value: 'ready', label: 'Produkty' }, { value: 'loading', label: 'Ładowanie' }, { value: 'empty', label: 'Brak wyników' }, { value: 'error', label: 'Błąd pobierania' }]} /></Space>
    {notice && <Alert type="info" showIcon closable message={notice} afterClose={() => setNotice('')} />}
    {mode === 'error' ? <Alert type="error" showIcon message="Nie udało się pobrać produktów" action={<Button onClick={() => setMode('ready')}>Spróbuj ponownie</Button>} /> : <section className="wordpress-products design-catalog-example border border-[var(--border)]" aria-label="Przykładowa lista produktów">
      <div className="grid grid-cols-1 gap-3 border-b border-[var(--border)] px-3 py-3 md:grid-cols-2 xl:grid-cols-[minmax(0,2.4fr)_minmax(0,1.55fr)_minmax(0,1fr)_minmax(0,1.8fr)]" data-products-filters>
        <Input data-filter-selected={!!query.trim()} aria-label="Filtruj produkty" prefix={<SearchOutlined />} placeholder="Filtruj produkty po nazwie lub SKU" allowClear disabled={loading} value={query} onChange={e => { setQuery(e.target.value); reset(); }} />
        <Select className="" data-filter-selected={!!store} aria-label="Wybierz magazyn" value={store} disabled={loading} options={[{ value: '', label: 'Wszystkie magazyny' }, ...['WooCommerce', 'PrestaShop'].map(value => ({ value, label: value }))]} onChange={value => { setStore(value); reset(); }} />
        <Select className="" data-filter-selected={!!status} aria-label="Filtruj status" value={status} disabled={loading} options={[{ value: '', label: 'Wszystkie statusy' }, { value: 'publish', label: 'Opublikowany' }, { value: 'draft', label: 'Szkic' }]} onChange={value => { setStatus(value); reset(); }} />
        <div className="flex min-w-0 items-center gap-3"><Select className=" !min-w-0 !flex-1" data-filter-selected={!!stock} aria-label="Filtruj dostępność" value={stock} disabled={loading} options={[{ value: '', label: 'Każda dostępność' }, { value: 'available', label: 'W magazynie' }, { value: 'empty', label: 'Brak w magazynie' }]} onChange={value => { setStock(value); reset(); }} /><Button className={expandedFilterButton} icon={<FilterOutlined />} disabled={loading} aria-expanded={advanced} onClick={() => setAdvanced(!advanced)}>Filtry</Button></div>
      </div>
      {advanced && <div className="p-3 border-b border-[var(--border)]"><Space wrap><label htmlFor="design-min-price">Cena od</label><InputNumber data-filter-selected={minPrice != null} id="design-min-price" min={0} value={minPrice} onChange={value => { setMinPrice(value); reset(); }} /><Button onClick={() => { setQuery(''); setStore(''); setStatus(''); setStock(''); setMinPrice(null); reset(); }}>Wyczyść filtry</Button></Space></div>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-[var(--border)] px-3 py-2 text-[13px]" data-products-actions>
        <span role="status">{selected.length} zaznaczonych</span><Dropdown trigger={['click']} menu={{ items: [{ key: 'edit', label: 'Edytuj zbiorczo', disabled: !selected.length, onClick: () => setNotice(`Wybrano ${selected.length} produktów. Edycja demonstracyjna nie zmienia katalogu.`) }, { key: 'clear', label: 'Wyczyść zaznaczenie', disabled: !selected.length, onClick: () => setSelected([]) }] }}><Button className="!flex !h-9 !w-44 !items-center !justify-between " disabled={loading}>Akcje <span aria-hidden="true">⌄</span></Button></Dropdown>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-3"><strong>{loading ? '—' : filtered.length} produktów</strong><label htmlFor="design-page-size">Na stronę</label><Select id="design-page-size" className="!h-9 !w-20" value={pageSize} disabled={loading} options={[20, 50].map(value => ({ value, label: String(value) }))} onChange={value => { setPageSize(value); reset(); }} /><Pagination current={page} pageSize={pageSize} total={filtered.length} showSizeChanger={false} disabled={loading} onChange={value => { setPage(value); setSelected([]); }} /></div>
      </div>
      <div className={`products-catalog-table ${catalogTableLayout}`} aria-busy={loading}>
        <ProTable<Product> tableLayout="fixed" size="small" columns={loading ? columns.map((column, i) => ({ ...column, sorter: false, render: () => i === 0 ? <div className="flex items-center gap-3"><span className="products-skeleton-shimmer block size-10 shrink-0 rounded bg-[var(--border)] relative overflow-hidden" /><span className="products-skeleton-shimmer block h-3 w-3/5 rounded bg-[var(--border)] relative overflow-hidden" /></div> : <span className="products-skeleton-shimmer block h-3 w-3/5 rounded bg-[var(--border)] relative overflow-hidden" /> })) : columns}
          dataSource={loading ? products.slice(0, 6) : filtered} rowKey="id" search={false} options={false} toolBarRender={false} cardBordered={false} cardProps={{ bodyStyle: { padding: 0 } }} tableAlertRender={false} scroll={{ x: 940 }}
          pagination={{ current: page, pageSize, position: ['none'] }} rowSelection={{ selectedRowKeys: selected, onChange: setSelected, columnWidth: 42, getCheckboxProps: p => ({ disabled: loading, 'aria-label': `Zaznacz ${p.name}` }) }} />
      </div>
    </section>}
    <Modal title={preview?.name} open={!!preview} onCancel={() => setPreview(undefined)} footer={<Button onClick={() => setPreview(undefined)}>Zamknij</Button>}><Alert type="info" showIcon message="Podgląd komponentu" description="W katalogu ten przycisk otwiera edycję produktu. Tutaj używane są wyłącznie dane przykładowe." /></Modal>
  </Space>;
}
