import { tableSkeleton } from '../ui/table-skeleton';
import { tableHeaderRow } from '../ui/table-layout';
import ListToolbar, { ListActionArrow, listActionLayout } from '../ui/ListToolbar';
import ListPagination from '../ui/ListPagination';
import { catalogTableLayout, catalogTitleCell, catalogTitleLink, expandedFilterButton } from './catalog-layout';
import { lazy, Suspense, useMemo, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Alert, Button, Card, Dropdown, Form, Input, InputNumber, Modal, Select, Space, Spin, Table, Tag, theme } from 'antd';
import AdminAntProvider from '../ui/AdminAntProvider';
import ProductFiltersPanel from './ProductFiltersPanel';
const ProductCatalogModal = lazy(() => import('./ProductCatalogModal'));
import { catalogIssue, type ProductFilters } from '../../lib/product-filters';
import type { TableColumnsType } from 'antd';
import { productKey, productStoreKey, productTable, type CatalogProduct } from '../../lib/products-table-store';
import { authenticatedFetch } from '../../lib/auth';
import { useTablePreference } from '../../lib/use-table-preference';

function ProductEditorLoading() {
  const { token } = theme.useToken();
  return <div data-product-editor-loading className="product-editor-loading [position:fixed] [inset:0_0_0_var(--sidebar-width)] [z-index:1001]" role="status" aria-label="Wczytywanie produktu"
    style={{ zIndex: 2, display: 'grid', placeItems: 'center', background: token.colorBgMask, borderRadius: token.borderRadiusLG }}>
    <Spin size="large" />
  </div>;
}

const statuses = [
  { value: 'publish', label: 'Aktywny' }, { value: 'draft', label: 'Szkic' },
  { value: 'private', label: 'Prywatny' }, { value: 'pending', label: 'Oczekujący' },
];
const price = (p: CatalogProduct) => Number(p.price ?? p.regular_price ?? 0);
// The first client render must match SSR at every viewport height.
const skeletonRows: CatalogProduct[] = Array.from({ length: 12 }, (_, index) => ({ id: `loading-${index}` }));
const skeletonClass = tableSkeleton + " block rounded ";

type SkeletonColumn = 'product' | 'store' | 'price' | 'stock' | 'status' | 'actions';

function SkeletonCell({ column }: { column: SkeletonColumn }) {
  if (column === 'product') return <div aria-hidden="true" className="products-skeleton-cell flex items-center gap-3 py-1">
    <span className={`${skeletonClass} size-10 shrink-0`} />
    <div className="flex min-w-0 w-full flex-col gap-2">
      <span className={`${skeletonClass} h-3 w-full max-w-[242px]`} />
      <span className={`${skeletonClass} h-2 w-3/5 max-w-[160px]`} />
    </div>
  </div>;

  const alignment = column === 'price' || column === 'stock' ? 'ml-auto' : 'mx-auto';
  const width = {
    store: 'w-[72%] max-w-[158px]',
    price: 'w-14',
    stock: 'w-16',
    status: 'w-24',
    actions: 'w-10',
  }[column];

  return <span aria-hidden="true" className={`${skeletonClass} ${alignment} h-3 ${width}`} />;
}

const skeletonColumns: SkeletonColumn[] = ['product', 'store', 'price', 'stock', 'status', 'actions'];

export default function ProductsTable() {
  const state = useSyncExternalStore(productTable.subscribe, productTable.snapshot, productTable.serverSnapshot);
  const [catalogProduct, setCatalogProduct] = useState<CatalogProduct>();
  const [query, setQuery] = useState('');
  const [fromDashboard, setFromDashboard] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const initialIssuePending = useRef(false);
  const [advancedFilters, setAdvancedFilters] = useState<ProductFilters>({});
  const issue = advancedFilters.issue;
  const filterCount = Object.values(advancedFilters).filter(value => value != null && value !== '').length;
  const [store, setStore] = useState<string | undefined>();
  const [storeRestored, setStoreRestored] = useState(false);
  useEffect(() => {
    const selectedIssue = catalogIssue(location.search);
    if (selectedIssue) {
      initialIssuePending.current = true;
      setFromDashboard(true);
      setAdvancedFilters({ issue: selectedIssue });
      setFiltersOpen(true);
      return;
    }
    try { setStore(sessionStorage.getItem(`${location.pathname.startsWith('/demo') ? 'demo' : 'admin'}:products:warehouse`) || undefined); }
    catch { /* Optional browser storage. */ }
    setStoreRestored(true);
  }, []);
  useEffect(() => {
    if (!storeRestored) return;
    try {
      const key = `${location.pathname.startsWith('/demo') ? 'demo' : 'admin'}:products:warehouse`;
      if (store) sessionStorage.setItem(key, store);
      else sessionStorage.removeItem(key);
    } catch { /* Storage can be unavailable in private browser contexts. */ }
  }, [store, storeRestored]);
  // A dashboard drill-down covers all stores and must not overwrite saved catalog filters.
  const savedStatus = useTablePreference('status', '');
  const savedStock = useTablePreference('stock', '');
  const dashboardStatus = useState('');
  const dashboardStock = useState('');
  const [status, setStatus] = fromDashboard ? dashboardStatus : savedStatus;
  const [stock, setStock] = fromDashboard ? dashboardStock : savedStock;
  const [sort, setSort] = useState<{ key: 'price' | 'stock_quantity'; order: 'ascend' | 'descend' }>();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useTablePreference('pageSize', 50);
  const [editing, setEditing] = useState(false);
  const [bulkError, setBulkError] = useState('');
  const [associationProduct, setAssociationProduct] = useState<CatalogProduct | null>(null);
  const [associationLinks, setAssociationLinks] = useState<CatalogProduct[]>([]);
  const [associationSku, setAssociationSku] = useState('');
  const [associationAddOpen, setAssociationAddOpen] = useState(false);
  const [associationFeedback, setAssociationFeedback] = useState('');
  const [allegroMatches, setAllegroMatches] = useState<Array<{ id: string; name?: string; title?: string; status: string; sku?: string }>>([]);
  const [allegroMatchesLoading, setAllegroMatchesLoading] = useState(false);
  const [productEditorOpen, setProductEditorOpen] = useState(false);
  const [aiVisible, setAiVisible] = useState(false);
  const productEditorHost = useCallback((host: HTMLDivElement | null) => {
    if (!host) return;
    const source = document.querySelector<HTMLElement>('[data-product-editor]');
    if (source) {
      source.hidden = false;
      host.appendChild(source);
    }
  }, []);
  const tableHost = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!state.busy || state.loading) return;
    const host = tableHost.current;
    if (!host) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const container = host.querySelector<HTMLElement>('.ant-spin-nested-loading');
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const top = Math.max(0, rect.top);
      const bottom = Math.min(window.innerHeight, rect.bottom);
      host.style.setProperty('--products-spinner-top', `${Math.max(0, (top + bottom) / 2 - rect.top)}px`);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    window.addEventListener('scroll', schedule, { passive: true, capture: true });
    window.addEventListener('resize', schedule);
    const observer = new ResizeObserver(schedule);
    observer.observe(host);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
    };
  }, [state.busy, state.loading]);
  const [form] = Form.useForm();
  useEffect(() => {
    const open = () => { setAiVisible(false); setProductEditorOpen(true); };
    const close = () => { setAiVisible(false); setProductEditorOpen(false); };
    const aiView = (event: Event) => setAiVisible(!!(event as CustomEvent<boolean>).detail);
    window.addEventListener('product-ai:view', aiView);
    window.addEventListener('product-editor:open', open);
    window.addEventListener('product-editor:close', close);
    return () => { window.removeEventListener('product-ai:view', aiView); window.removeEventListener('product-editor:open', open); window.removeEventListener('product-editor:close', close); };
  }, []);
  const filtersDisabled = !state.ready || state.busy;
  const locked = filtersDisabled || state.loading;
  useEffect(() => {
    if (!initialIssuePending.current || filtersDisabled || !filtersOpen || !issue) return;
    const field = document.getElementById('product-filter-issue');
    if (!field) return;
    // The catalog can still be hidden behind the initial page loader.
    const observer = new ResizeObserver(() => {
      if (!field.getClientRects().length || field.matches(':disabled')) return;
      observer.disconnect();
      initialIssuePending.current = false;
      field.focus({ preventScroll: true });
      field.scrollIntoView({ block: 'center', inline: 'nearest' });
    });
    observer.observe(field);
    return () => observer.disconnect();
  }, [filtersDisabled, filtersOpen, issue]);
  const booting = !state.ready;
  const loadingRows = booting || state.loading;
  const rows = state.products;
  useEffect(() => {
    if (!state.ready) return;
    const timer = window.setTimeout(() => {
      void productTable.actions.query?.({ page, pageSize, search: query, store, status, stock,
        sort: sort?.key, direction: sort?.order === 'descend' ? 'desc' : 'asc', filters: advancedFilters });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [state.ready, page, pageSize, query, store, status, stock, sort, advancedFilters]);
  useEffect(() => { if (state.ready) productTable.actions.view(rows.map(productKey)); }, [rows, state.ready]);
  useEffect(() => {
    if (!state.loading) setPage(current => Math.min(current, Math.max(1, Math.ceil(state.total / pageSize))));
  }, [state.total, state.loading, pageSize]);
  const filterChanged = () => { setPage(1); productTable.actions.select([]); };
  function changeAdvancedFilters(next: ProductFilters) {
    if (next.issue !== issue) {
      const url = new URL(location.href);
      if (next.issue) url.searchParams.set('issue', String(next.issue));
      else url.searchParams.delete('issue');
      history.replaceState(history.state, '', url);
    }
    setAdvancedFilters(next);
    filterChanged();
  }
  const columns = useMemo<TableColumnsType<CatalogProduct>>(() => [
    { title: 'Produkt', dataIndex: 'name', width: 310, onCell: () => ({ className: `products-title-cell ${catalogTitleCell}` }),
      render: (_, p) => <div className="flex min-w-0 items-center gap-3">
        {p.images?.[0]?.url ? <img src={p.images[0].thumbnailUrl || p.images[0].url} alt="" loading="lazy" className="h-10 w-10 shrink-0 rounded object-contain" /> : <span aria-hidden="true" className="h-10 w-10 shrink-0 rounded bg-black/5" />}
        <div className="min-w-0"><Button type="link" className={`!h-auto !whitespace-normal !border-0 !p-0 !text-left !text-[var(--text)] ${catalogTitleLink}`} disabled={locked} onClick={() => productTable.actions.edit(p)}>{p.name || 'Bez nazwy'}</Button>
          <div className="text-xs opacity-60">SKU: {p.sku || '—'} · ID: {p.id}</div></div>
      </div> },
    { title: 'Magazyn', key: 'store', width: 190, render: (_, p) => <span className="text-xs text-[var(--muted)]">{state.stores.find(s => s.value === productStoreKey(p))?.label || '—'}</span> },
    { title: 'Cena', key: 'price', dataIndex: 'price', width: 120, align: 'right', sorter: !locked, render: (_, p) => p.price == null && p.regular_price == null ? '—' : <span className="sellnexo-table-price">{price(p).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {p.currency || 'PLN'}</span> },
    { title: 'Stan', dataIndex: 'stock_quantity', width: 90, align: 'right',
      sorter: !locked,
      render: (_, p) => p.stock_quantity ?? '—' },
    { title: 'Status', dataIndex: 'status', width: 140,
      render: (_, p) => <Tag color={p.status === 'publish' ? 'success' : undefined}>{p.__sellioConnection?.provider === 'csv' && p.status === 'draft' ? 'Zaimportowany' : statuses.find(s => s.value === p.status)?.label || p.status || 'Brak statusu'}</Tag> },
    { title: 'Akcje', width: 90, render: (_, p) => <Dropdown menu={{ items: [
      { key: 'edit', label: 'Edytuj produkt', onClick: () => productTable.actions.edit(p) },
      { key: 'catalog-data', label: 'Dane katalogowe', disabled: !p.__sellioConnection?.store_id, onClick: () => setCatalogProduct(p) },
      { key: 'links', label: 'Powiązania', onClick: () => { setAssociationProduct(p); setAssociationLinks([p]); setAssociationFeedback(''); setAllegroMatches([]); void loadAllegroMatches(p); } },
      { key: 'delete', label: 'Usuń z katalogu', danger: true, onClick: () => void productTable.actions.remove(p) },
    ] }} trigger={['click']}><Button disabled={locked} aria-label={`Akcje produktu ${p.name}`}>•••</Button></Dropdown> },
  ], [locked, state.stores]);
  const addAssociation = async () => {
    const sku = associationSku.trim();
    if (!sku) { setAssociationFeedback('Wpisz SKU produktu.'); return; }
    if (!associationProduct) return;
    const connection = associationProduct.__sellioConnection;
    const provider = connection?.provider === 'prestashop' ? 'prestashop' : connection?.provider === 'csv' ? 'csv' : connection?.provider === 'subiekt' ? 'subiekt' : 'wordpress';
    try {
      const response = await authenticatedFetch(`/v1/admin/${provider}/stores/${encodeURIComponent(String(connection?.store_id || ''))}/product-links`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ source_product_id: String(associationProduct.id), target_sku: sku }) });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || 'Nie udało się zapisać powiązania.');
      const detailsResponse = await authenticatedFetch(`/v1/admin/${provider}/stores/${encodeURIComponent(String(connection?.store_id || ''))}/products/${encodeURIComponent(result.link.target_product_id)}`);
      const details = await detailsResponse.json();
      if (!detailsResponse.ok) throw new Error('Zapisano powiązanie, ale nie udało się odczytać produktu.');
      const match = { ...details.product, __sellioConnection: connection };
      setAssociationLinks(current => [...current.filter(link => String(link.id) !== String(match.id)), match]); setAssociationAddOpen(false); setAssociationFeedback('');
    } catch (error) { setAssociationFeedback(error instanceof Error ? error.message : 'Nie udało się zapisać powiązania.'); }
  };
  async function loadAllegroMatches(product: CatalogProduct) {
    const connection = product.__sellioConnection;
    if (!product.sku || !connection?.store_id) return;
    setAllegroMatchesLoading(true);
    try {
      const response = await authenticatedFetch(`/v1/admin/allegro/product-links?store_id=${encodeURIComponent(String(connection.store_id))}&sku=${encodeURIComponent(String(product.sku))}`);
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || 'Nie udało się pobrać dopasowań Allegro.');
      setAllegroMatches([...(result?.offers || []), ...(result?.drafts || [])]);
    } catch (error) { setAssociationFeedback(error instanceof Error ? error.message : 'Nie udało się pobrać dopasowań Allegro.'); }
    finally { setAllegroMatchesLoading(false); }
  }
  return <AdminAntProvider>
{catalogProduct && <Suspense fallback={<div role="status">Wczytywanie danych katalogowych...</div>}><ProductCatalogModal product={catalogProduct} close={() => setCatalogProduct(undefined)} /></Suspense>}
<div className="min-w-0 [&_.ant-table-thead_th]:!text-[var(--text)] [&_.ant-table-cell]:!border-[var(--border)] [&_.ant-pagination-item-link]:!border-[var(--border)]">
      <div className="grid grid-cols-1 gap-3 border-b border-[var(--border)] px-3 py-3 md:grid-cols-2 xl:grid-cols-[minmax(0,2.4fr)_minmax(0,1.55fr)_minmax(0,1fr)_minmax(0,1.8fr)]" data-products-filters>
        <Input data-filter-selected={!!query.trim()} className="products-search-ant  " classNames={{input:'focus:!outline-none focus:!shadow-none'}} aria-label="Filtruj produkty" placeholder="Filtruj produkty po nazwie lub SKU" disabled={filtersDisabled}
          prefix={<svg className="mr-2 size-5 text-[var(--muted)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><circle cx="10" cy="10" r="7" /><path d="m15 15 5 5" /></svg>}
          allowClear value={query} onChange={e => { setQuery(e.target.value); filterChanged(); }} />
        <Select data-filter-selected={!!store} className="products-warehouse-select  " aria-label="Wybierz magazyn" loading={locked} disabled={filtersDisabled || !state.stores.length} value={store || ''} options={[{value:'',label:!state.ready || state.loading || state.stores.length ? 'Wszystkie magazyny' : 'Brak połączonych magazynów'}, ...state.stores]} onChange={value => { setStore(value || undefined); filterChanged(); }} />
        <Select data-filter-selected={!!status}  aria-label="Filtruj status" placeholder="Wszystkie statusy" allowClear disabled={filtersDisabled} value={status || undefined} options={statuses}
          onChange={value => { setStatus(value || ''); filterChanged(); }} />
        <div className="flex min-w-0 items-center gap-3">
        <Select data-filter-selected={!!stock} className=" !min-w-0 !flex-1 " aria-label="Filtruj dostępność" placeholder="Każda dostępność" allowClear disabled={filtersDisabled} value={stock || undefined}
          options={[{value:'available',label:'W magazynie'}, {value:'empty',label:'Brak w magazynie'}, {value:'unknown',label:'Nieokreślony stan'}]}
          onChange={value => { setStock(value || ''); filterChanged(); }} />
        <Button data-filter-selected={filterCount > 0} className={`shrink-0 ${expandedFilterButton}`} disabled={filtersDisabled} aria-expanded={filtersOpen} aria-pressed={filtersOpen} aria-controls="products-advanced-filters" onClick={() => setFiltersOpen(open => !open)}
          icon={<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M4 5h16l-6 7v6l-4 2v-8z" /></svg>}>
          Filtry{filterCount ? ` (${filterCount})` : ''}
        </Button>
        </div>
      </div>
      <div hidden={!filtersOpen}>
        <ProductFiltersPanel products={state.products} facets={state.facets} value={advancedFilters} disabled={filtersDisabled} onChange={changeAdvancedFilters} />
      </div>
      <ListToolbar data-products-actions>
        <span role="status" className="whitespace-nowrap text-[var(--muted)]">{state.selected.length} zaznaczonych</span>
        <Dropdown trigger={['click']} menu={{items:[
          {key:'edit',label:'Edytuj zbiorczo',disabled:locked || !state.selected.length,onClick:()=>{form.resetFields();setBulkError('');setEditing(true);}},
          {key:'ai',label:'Generuj opisy z AI',disabled:locked || !state.selected.length,onClick:()=>void productTable.actions.ai()},
          {key:'delete',label:'Usuń zaznaczone',danger:true,disabled:locked || !state.selected.length,onClick:()=>void productTable.actions.remove()},
          {key:'clear',label:'Wyczyść zaznaczenie',disabled:locked || !state.selected.length,onClick:()=>productTable.actions.select([])},
        ]}}><Button disabled={locked} className={listActionLayout}>Akcje <ListActionArrow /></Button></Dropdown>
        <ListPagination id="products-page-size" unit="produktów" total={loadingRows ? '—' : state.total}
          page={page} pageSize={pageSize} sizes={[20, 50]} disabled={locked} hasNext={page * pageSize < state.total}
          onSize={size => { setPageSize(size); setPage(1); }}
          onPage={value => { productTable.actions.select([]); setPage(value); }} />
      </ListToolbar>
      <div ref={tableHost} aria-busy={loadingRows || state.busy} data-products-table className={`products-catalog-table ${catalogTableLayout} relative pt-px ${loadingRows ? 'min-h-screen' : ''}`}>
      <Table<CatalogProduct> onHeaderRow={tableHeaderRow} tableLayout="fixed" columns={loadingRows ? columns.map((column, index) => ({ ...column, render: () => <SkeletonCell column={skeletonColumns[index]} /> })) : columns} dataSource={loadingRows ? skeletonRows : rows} rowKey={productKey} size="small"
        onRow={(_, index) => loadingRows ? { ...((index ?? 99) < 6 ? { 'data-products-skeleton-row': true } : { 'data-products-skeleton-fill-row': true }), 'aria-hidden': true } : {}}
        loading={!loadingRows && state.busy} scroll={{ x: 940 }}
        locale={{ emptyText: state.products.length ? 'Brak produktów spełniających filtry.' : 'Brak produktów w połączonych magazynach.' }}
        rowSelection={{ selectedRowKeys: loadingRows ? [] : state.selected, preserveSelectedRowKeys: false, onChange: keys => productTable.actions.select(keys.map(String)),
          renderCell: (_checked, _record, _index, node) => loadingRows ? <span aria-hidden="true" className={`${skeletonClass} mx-auto size-4`} /> : node,
          getCheckboxProps: p => ({ disabled: locked, 'aria-label': `Zaznacz ${p.name || p.id}` }) }}
        pagination={false}
        onChange={(_, _filters, sorter, extra) => {
          if (locked || extra.action !== 'sort') return;
          const current = Array.isArray(sorter) ? sorter[0] : sorter;
          const key = current.columnKey;
          setSort(current.order && (key === 'price' || key === 'stock_quantity') ? { key, order: current.order } : undefined);
          setPage(1);
        }}
      />
      </div>
    </div>
    <Modal open={productEditorOpen} onCancel={() => window.dispatchEvent(new Event('product-editor:close'))} closable={false} footer={null} title={null} width="min(1520px, calc(100vw - var(--sidebar-width) - 32px))" className={`product-editor-ant-modal${productEditorOpen ? '' : ' product-editor-ant-modal--closed'}`} rootClassName={`product-editor-ant-root${productEditorOpen ? '' : ' product-editor-ant-root--closed'}`} wrapClassName={`product-editor-ant-modal-wrap${productEditorOpen ? '' : ' product-editor-ant-modal-wrap--closed'}`} getContainer={() => document.querySelector('.page-shell') as HTMLElement} styles={{ body: { padding: 0 } }}>
      <div ref={productEditorHost} className={`product-editor-ant-host flex [flex:1_1_auto] w-full h-full min-w-0 min-h-0 overflow-hidden${aiVisible ? ' !hidden' : ''}`} aria-busy={state.busy} {...(state.busy ? { inert: '' } : {})} />
      <div data-product-ai-host className={`${aiVisible ? 'flex' : 'hidden'} flex-1 h-full min-h-0 min-w-0 overflow-hidden`} />
      {state.busy && <ProductEditorLoading />}
    </Modal>
    <Modal title={`Edycja ${state.selected.length} produktów`} open={editing} onCancel={() => { if (!state.busy) setEditing(false); }} onOk={() => form.submit()} okText="Zapisz zmiany" cancelText="Anuluj" confirmLoading={state.busy} cancelButtonProps={{ disabled: state.busy }} closable={!state.busy} maskClosable={!state.busy}>
      <p>Zmienione zostaną tylko uzupełnione pola w katalogu Sellnexo. Pozostałe wartości pozostaną bez zmian.</p>
      <Form form={form} layout="vertical" disabled={state.busy} onFinish={async values => {
        const patch = Object.fromEntries(Object.entries(values).filter(([, value]) => value != null && value !== ''));
        if (!Object.keys(patch).length) { form.setFields([{ name: 'status', errors: ['Wybierz status lub podaj stan magazynowy.'] }]); return; }
        setBulkError('');
        if (await productTable.actions.bulkEdit(patch)) setEditing(false);
        else setBulkError('Nie zapisano wszystkich zmian. Nieudane produkty pozostają zaznaczone. Zamknij okno, aby sprawdzić szczegółowy raport nad tabelą.');
      }}>
        <Form.Item name="status" label="Nowy status"><Select allowClear options={statuses} placeholder="Bez zmian" /></Form.Item>
        <Form.Item name="stock_quantity" label="Nowy stan magazynowy" rules={[{ type: 'integer', min: 0, message: 'Podaj liczbę całkowitą nie mniejszą niż zero.' }]}><InputNumber min={0} precision={0} placeholder="Bez zmian" className="!w-full" /></Form.Item>
      </Form>
      {bulkError && <Alert type="error" role="alert" message={bulkError} />}
    </Modal>
    <Modal
      open={!!associationProduct}
      title={associationProduct ? `Powiązania produktu „${associationProduct.name || 'Produkt'}”` : 'Powiązania produktu'}
      onCancel={() => setAssociationProduct(null)}
      footer={<Button onClick={() => setAssociationProduct(null)}>Zamknij</Button>}
      width="min(1150px, calc(100vw - var(--sidebar-width) - 48px))"
      className="product-associations-modal !max-w-[calc(100vw-var(--sidebar-width)-48px)] max-[900px]:!max-w-[calc(100vw-24px)]"
      wrapClassName="product-associations-modal-wrap !left-[var(--sidebar-width)] !w-[calc(100%-var(--sidebar-width))] max-[900px]:!left-0 max-[900px]:!w-full"
      getContainer={() => document.querySelector('.page-shell') as HTMLElement}
      destroyOnHidden
    >
      <Alert className="!mb-4" type="info" showIcon message="Produkt z katalogu Sellio można powiązać zarówno z magazynem zewnętrznym, jak i z ofertą marketplace." />
      <Card title="Produkt z listy produktów" extra={<Button onClick={() => associationProduct && void loadAllegroMatches(associationProduct)}>Odśwież</Button>}>
        <div data-associations-body>
        <Table size="small" pagination={false} rowKey="id"
          dataSource={associationLinks.map(link => ({ id: String(link.id), integration: link.__sellioConnection?.label || 'Katalog Sellio', productId: link.id, variantId: link.type === 'variation' ? link.id : link.parent_id, stock: link.stock_quantity == null ? 'Stan nieokreślony' : `${link.stock_quantity} szt.` }))}
          columns={[{ title: 'Integracja', dataIndex: 'integration' }, { title: 'ID produktu', dataIndex: 'productId' }, { title: 'ID wariantu', dataIndex: 'variantId', render: value => value || '-' }, { title: 'Stan w sklepie', dataIndex: 'stock' }, { title: 'Akcje', key: 'actions', width: 130, render: () => <Space><Button aria-label="Edytuj powiązanie" onClick={() => { const product = associationProduct; setAssociationProduct(null); if (product) productTable.actions.edit(product); }}>Edytuj</Button><Button aria-label="Usuń powiązanie" disabled>Usuń</Button></Space> }]} />
        </div>
      </Card>
      <Card className="mt-4" title="Powiązania z ofertami Allegro" extra={<Space wrap><Button type="primary" onClick={() => { if (!associationProduct) return; const connection = associationProduct.__sellioConnection; if (!connection?.store_id) { setAssociationFeedback('Brak magazynu produktu.'); return; } const route = window.location.pathname.startsWith('/demo') ? '/demo/allegro/wystawianie' : '/admin/allegro/wystawianie'; const params = new URLSearchParams({ productId: String(associationProduct.id), storeId: String(connection.store_id) }); window.location.assign(`${route}?${params.toString()}`); }}>Wystaw produkt</Button><Button onClick={() => associationProduct && void loadAllegroMatches(associationProduct)}>Odśwież</Button></Space>}>
          {allegroMatchesLoading ? <span className="text-[var(--muted)]">Dopasowywanie po SKU…</span> : allegroMatches.length ? <Table size="small" pagination={false} rowKey="id" dataSource={allegroMatches} columns={[{ title: 'ID oferty / szkicu', dataIndex: 'id' }, { title: 'Nazwa', render: (_, row) => row.name || row.title || '—' }, { title: 'SKU', dataIndex: 'sku' }, { title: 'Status', dataIndex: 'status' }]} /> : <span className="text-[var(--muted)]">Brak ofert Allegro dopasowanych po SKU.</span>}
      </Card>
    </Modal>
    <Modal
      open={associationAddOpen}
      title="Dodaj powiązanie po SKU"
      onCancel={() => setAssociationAddOpen(false)}
      okText="Powiąż produkt"
      cancelText="Anuluj"
      onOk={addAssociation}
    >
      <p>Wpisz dokładne SKU produktu ze sklepu, aby dodać go do powiązań.</p>
      <Input autoFocus aria-label="SKU produktu do powiązania" placeholder="np. DEMO-LED" value={associationSku} onChange={event => setAssociationSku(event.target.value)} onPressEnter={() => void addAssociation()} />
      {associationFeedback && <Alert className="mt-3" type="error" showIcon message={associationFeedback} />}
    </Modal>
  </AdminAntProvider>;
}
