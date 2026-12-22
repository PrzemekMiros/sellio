import { offerColumnWidths, offerPrice, offerPanel, offerStatuses, offerSearch, offerThumbnail, offerTitle, offerTable, offerCount, offerCountColors } from './allegro/offer-layout';
import CatalogFiltersLayout from './ui/CatalogFiltersLayout';
import CatalogPagination from './ui/CatalogPagination';
import { useEffect, useRef, useState, type Key } from 'react';
import { Alert, Button, Card, ConfigProvider, Dropdown, Input, Modal, Select, Table, Tag, Typography, theme } from 'antd';
import { LeftOutlined, RightOutlined, SearchOutlined } from '@ant-design/icons';
import { ProTable } from '@ant-design/pro-table';
import AdminAntProvider from './ui/AdminAntProvider';
import CurrentPage from './ui/CurrentPage';
import ListToolbar, { ListActionArrow, listActionLayout, listPaginationLayout } from './ui/ListToolbar';
import { tableHeaderRow } from './ui/table-layout';
import EbayListingEditor from './EbayListingEditor';
import { authenticatedFetch } from '../lib/auth';
import { loadEbayOffers } from '../lib/ebay-offer-loader';

type Row = { listingId?: string; startTime?: string; endTime?: string; remote?: boolean; storeId?: string; currency?: string; id: string; name: string; sku: string; price: number; quantity: number; status: 'draft' | 'active' | 'ended'; description: string; category?: string; condition?: string; marketplace?: string; handlingDays?: number; imageUrl?: string };
type Props = { mode: 'listing' | 'offers'; demo?: boolean };
const storageKey = 'sellnexo:demo:ebay:v1';
const labels = { draft: 'Szkic', active: 'Aktywna', ended: 'Zakończona' };
const colors = { draft: 'warning', active: 'success', ended: 'default' };

function Content({ mode, demo = true }: Props) {
  const { token } = theme.useToken();
  const [warehouses, setWarehouses] = useState<{ value: string; label: string }[]>([]);
  const [environment, setEnvironment] = useState('');
  const [saving, setSaving] = useState(false);
  async function api(path: string, init?: RequestInit) {
    const response = await authenticatedFetch(path, init);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Nie udało się pobrać danych.');
    return data;
  }
  const [products, setProducts] = useState<Row[]>([]);
  const [offers, setOffers] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const loadController = useRef<AbortController | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const [stock, setStock] = useState('');
  const [store, setStore] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [ending, setEnding] = useState(false);
  const [selected, setSelected] = useState<Key[]>([]);
  const [editing, setEditing] = useState<Row | null>(null);

  const listing = mode === 'listing';
  async function load() {
    loadController.current?.abort();
    const controller = new AbortController();
    loadController.current = controller;
    const read = (path: string) => api(path, { signal: controller.signal });
    setLoading(true); setRefreshing(true); setError('');
    try {
      if (!demo) {
        setProducts([]); setOffers([]);
        if (!listing) {
          const failures: string[] = [];
          await Promise.all([
            read('/v1/admin/ebay/drafts').then(saved => {
              controller.signal.throwIfAborted();
              setOffers(current => [...saved.drafts, ...current.filter(row => row.remote)]);
            }).catch(error => {
              if (!controller.signal.aborted) failures.push(`Szkice: ${error instanceof Error ? error.message : 'Błąd pobierania.'}`);
            }),
            loadEbayOffers<Row>(
              (source, offset) => read(`/v1/admin/ebay/offers?source=${source}&offset=${offset}`),
              (remote, environment) => {
                setEnvironment(environment);
                setOffers(current => [...current.filter(row => !row.remote), ...remote]);
                setLoading(false);
              },
              controller.signal,
            ).then(warnings => { failures.push(...warnings); }),
          ]);
          if (!controller.signal.aborted) {
            if (failures.length) setError(`Lista ofert jest niepełna. ${failures.join(' ')}`);
            setSelected([]);
          }
          return;
        }
        const saved = await read('/v1/admin/ebay/drafts');
        controller.signal.throwIfAborted();
        setOffers(saved.drafts);
        if (listing) {
          const sources = await read('/v1/admin/integrations/stores');
          setWarehouses(sources.map((source: any) => ({ value: source.id, label: source.name })));
          const all: Row[] = [];
          for (const source of sources) {
            const route = ['prestashop', 'csv', 'subiekt'].includes(source.provider) ? source.provider : 'wordpress';
            if (source.provider === 'fakturownia') continue;
            let offset = 0;
            while (true) {
              const data = await read(`/v1/admin/${route}/stores/${encodeURIComponent(source.external_id)}/products?limit=2000&offset=${offset}&store_id=${encodeURIComponent(source.id)}`);
              all.push(...data.products.map((p: any) => ({ id: `${source.id}:${p.id}`, storeId: source.id, name: p.name, sku: p.sku || '', price: Number(p.price) || 0, quantity: Math.max(0, Number(p.stock_quantity) || 0), status: 'draft', description: p.description || '', imageUrl: typeof p.images?.[0] === 'string' ? p.images[0] : p.images?.[0]?.url || p.images?.[0]?.src })));
              offset += data.products.length;
              if (offset >= Number(data.total || 0)) break;
              if (!data.products.length) throw new Error('Nie udało się pobrać całego katalogu.');
            }
          }
          setProducts(all); setOffers(saved.drafts);
        }
        if (!controller.signal.aborted) setSelected([]);
        return;
      }
      const { previewRequest } = await import('../lib/local-preview');
      const response = await previewRequest('/v1/admin/wordpress/stores/wp_local/products?limit=2000');
      if (!response.ok) throw new Error('Nie udało się wczytać katalogu demo.');
      const data = await response.json();
      const rows: Row[] = data.products.map((p: any) => ({ id: String(p.id), name: p.name, sku: p.sku || '', price: Number(p.price) || 0, quantity: Math.max(0, Number(p.stock_quantity) || 0), status: 'draft', description: p.description || '', imageUrl: typeof p.images?.[0] === 'string' ? p.images[0] : p.images?.[0]?.url || p.images?.[0]?.src }));
      const saved = localStorage.getItem(storageKey);
      const initial: Row[] = saved ? JSON.parse(saved) : rows.slice(0, 8).map((row, i) => ({ ...row, status: i < 5 ? 'active' : i === 5 ? 'ended' : 'draft' }));
      if (!Array.isArray(initial) || initial.some(row => !row.id || !row.name || !(row.status in labels))) throw new Error('Nie można odczytać zapisanych ofert demo.');
      setProducts(rows); setOffers(initial); setSelected([]);
    } catch (e) { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Nie udało się wczytać danych.'); }
    finally { if (!controller.signal.aborted) { setLoading(false); setRefreshing(false); } }
  }
  useEffect(() => { void load(); return () => loadController.current?.abort(); }, []);
  function persist(next: Row[]) {
    try { localStorage.setItem(storageKey, JSON.stringify(next)); setOffers(next); setError(''); return true; }
    catch { setError('Nie można zapisać zmian w przeglądarce. Sprawdź dostępne miejsce i ustawienia prywatności.'); return false; }
  }
  function open(row: Row) { if (!demo && row.remote) return; setEditing({ ...row, ...offers.find(o => o.id === row.id), imageUrl: offers.find(o => o.id === row.id)?.imageUrl || row.imageUrl }); window.scrollTo({ top: 0 }); }
  async function saveDraft(row: Row) {
    setSaving(true);
    try { const result = await api('/v1/admin/ebay/drafts', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...row, status: 'draft' }) }); setOffers(current => [...current.filter(o => o.id !== row.id), result.draft]); setNotice('Szkic zapisany na serwerze.'); return true; }
    catch (e) { setError(e instanceof Error ? e.message : 'Nie udało się zapisać szkicu.'); return false; }
    finally { setSaving(false); }
  }
  function createDrafts() {
    if (!demo) { setError('Otwórz formularz produktu, aby uzupełnić i zapisać szkic.'); return; }
    const added = products.filter(p => selected.includes(p.id) && !offers.some(o => o.id === p.id));
    if (persist([...offers, ...added])) { setNotice(`Zapisano szkice: ${added.length}. Istniejące oferty zachowano.`); setSelected([]); }
  }
  function changeStatus(nextStatus: Row['status']) {
    if (!demo) return;
    if (persist(offers.map(row => selected.includes(row.id) && (nextStatus === 'active' ? row.status === 'draft' && row.quantity > 0 && row.price > 0 : row.status === 'active') ? { ...row, status: nextStatus } : row))) {
      setNotice(nextStatus === 'active' ? 'Zasymulowano publikację zaznaczonych szkiców. Nic nie wysłano do eBay.' : 'Zakończono zaznaczone aktywne oferty w demo.'); setSelected([]);
    }
  }
  const rows: Row[] = (listing ? products.map(p => ({ ...p, status: offers.find(o => o.id === p.id)?.status as Row['status'] })) : offers)
    .filter(row => `${row.name} ${row.sku}`.toLocaleLowerCase('pl').includes(query.toLocaleLowerCase('pl')) && (!listing || !store || demo || row.storeId === store) && (status === 'all' || (row.status || 'none') === status) && (!listing || !stock || (stock === 'available' ? row.quantity > 0 : stock === 'empty' ? row.quantity === 0 : false)));
  const chosen = offers.filter(row => selected.includes(row.id));
  const currentPage = Math.min(page, Math.max(1, Math.ceil(rows.length / pageSize)));
  const visible = rows.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const filterChanged = () => { setPage(1); setSelected([]); };
  const search = <Input data-filter-selected={!!query.trim()} disabled={loading} className={listing ? '  ' : undefined} classNames={listing ? { input: 'focus:!outline-none focus:!shadow-none ' } : undefined} aria-label="Szukaj po nazwie lub SKU" placeholder="Filtruj produkty po nazwie lub SKU" allowClear value={query} onChange={e => { setQuery(e.target.value); filterChanged(); }} prefix={listing ? <SearchOutlined className="mr-2 text-xl text-[var(--muted)]" /> : <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><circle cx="10" cy="10" r="7" /><path d="m15 15 5 5" /></svg>} />;
  const sizes = <Select id="ebay-offers-page-size" aria-label="Na stronę" className={listing ? '!h-9 !w-20' : '!w-20 shrink-0'} disabled={loading} value={pageSize} options={[25, 50, 100].map(value => ({ value, label: String(value) }))} onChange={value => { setPageSize(value); filterChanged(); }} />;
  const selection = { selectedRowKeys: selected, onChange: setSelected, preserveSelectedRowKeys: true, getCheckboxProps: (row: Row) => ({ disabled: loading, 'aria-label': `Zaznacz ${row.name}` }) };
  const price = (value: number, currency = 'PLN') => <strong className={offerPrice}>{value.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {currency}</strong>;
  const badge = (value: Row['status']) => <Tag color={colors[value]}>{labels[value] || 'Brak oferty'}</Tag>;
  const actions = <Dropdown trigger={['click']} menu={{ items: listing ? [
    { key: 'save', label: 'Zapisz jako szkice', disabled: !demo || !selected.length, onClick: createDrafts },
  ] : [
    { key: 'edit', label: 'Edytuj ofertę', disabled: chosen.length !== 1 || (!demo && Boolean(chosen[0]?.remote)), onClick: () => open(chosen[0]) },
    { key: 'publish', label: demo ? 'Symuluj publikację' : 'Publikacja — w przygotowaniu', disabled: !demo || !chosen.some(r => r.status === 'draft' && r.quantity > 0 && r.price > 0), onClick: () => changeStatus('active') },
    { key: 'end', label: 'Zakończ oferty', danger: true, disabled: !demo || !chosen.some(r => r.status === 'active'), onClick: () => setEnding(true) },
  ] }}><Button className={listing ? undefined : `offers-actions ${listActionLayout}`} disabled={loading}>Akcje <ListActionArrow /></Button></Dropdown>;
  return <div className={editing ? 'grid min-w-0 gap-5' : listing ? 'al-listing' : 'al-listing ao'} data-ebay-demo={demo || undefined} data-offer-manager={listing ? undefined : true}>
    {error && <Alert type="error" showIcon message={error} style={{ marginBottom: token.margin }} action={<Button disabled={refreshing} onClick={load}>Spróbuj ponownie</Button>} />}
    {notice && <Alert type="success" showIcon message={notice} closable onClose={() => setNotice('')} />}
    <div className="min-w-0" hidden={!!editing}>
    {listing ? <Card styles={{ body: { padding: 0 } }}>
      <ConfigProvider componentSize="middle" theme={{ components: { Select: { selectorBg: 'var(--control-background)' } } }}><CatalogFiltersLayout>
        {search}
        <ConfigProvider theme={{ components: { Select: { selectorBg: 'var(--surface)' } } }}><Select className="  !font-normal" data-filter-selected={Boolean(store)} aria-label="Wybierz magazyn" disabled={loading} placeholder="Wszystkie magazyny" value={store || undefined} options={[{ value: '', label: 'Wszystkie magazyny' }, ...(demo ? [{ value: 'wp_local', label: 'Sklep testowy' }] : warehouses)]} onChange={value => { setStore(value); filterChanged(); }} /></ConfigProvider>
        <Select className=" !min-w-0 !flex-1 " data-filter-selected={Boolean(stock)} aria-label="Filtruj dostępność" placeholder="Każda dostępność" allowClear disabled={loading} value={stock || undefined} options={[{ value: 'available', label: 'W magazynie' }, { value: 'empty', label: 'Brak w magazynie' }, { value: 'unknown', label: 'Nieokreślony stan' }]} onChange={value => { setStock(value || ''); filterChanged(); }} />
        <Select className=" !min-w-0 " data-filter-selected={status !== 'all'} aria-label="Status eBay" placeholder="Status" allowClear disabled={loading} value={status === 'all' ? undefined : status} options={[{ value: 'none', label: 'Brak oferty' }, ...Object.entries(labels).map(([value, label]) => ({ value, label }))]} onChange={value => { setStatus(value || 'all'); filterChanged(); }} />
      </CatalogFiltersLayout></ConfigProvider>
      <div className="flex flex-wrap items-center gap-3 border-b border-[var(--border)] px-3 py-2 text-[.8rem]">
        <span className="text-[var(--muted)]" role="status">{selected.length} zaznaczonych</span>{selected.length > 0 && actions}
        <div className="ml-auto flex flex-wrap items-center justify-end gap-3"><strong className="whitespace-nowrap">{rows.length} produktów</strong><span className="text-[var(--muted)]">Na stronę</span>{sizes}
          <CatalogPagination current={currentPage} pageSize={pageSize} total={rows.length} disabled={loading} onChange={setPage} />
        </div>
      </div>
      <div className="al-catalog-table relative pt-px w-full" aria-busy={loading}>
        <Table<Row> loading={loading} dataSource={visible} rowKey="id" size="small" pagination={false} scroll={{ x: 920 }} rowSelection={selection} locale={{ emptyText: 'Brak produktów spełniających filtry.' }} columns={[
          { title: 'Produkt', width: 420, render: (_, row) => <div className="al-catalog-product flex items-center gap-3 min-w-[280px] max-w-[780px]"><span className="al-thumb shrink-0">◇</span><div className="min-w-0"><span className="al-product-title">{row.name}</span><small>[SKU {row.sku}]</small></div></div> },
          { title: 'Status eBay', width: 160, render: (_, row) => badge(row.status) },
          { title: 'Stan', width: 110, align: 'right', render: (_, row) => `${row.quantity} szt.` },
          { title: 'Cena', width: 140, align: 'right', render: (_, row) => price(row.price, row.currency) },
          { title: 'Wystaw', width: 190, align: 'right', render: (_, row) => <Button type="default" size="small" disabled={loading} aria-label="Formularz wystawiania" onClick={() => open({ ...row, status: row.status || 'draft' })}>Formularz wystawiania »</Button> },
        ]} />
      </div>
    </Card> : <div className={`offers-ant-panel ${offerPanel}`}>
      <div className={`offers-ant-statuses flex gap-1 p-[8px_12px] [overflow-x:auto] ${offerStatuses}`} role="group" aria-label="Status ofert">
        {[['all', 'Wszystkie'], ['active', 'Aktywne'], ['draft', 'Szkice'], ['ended', 'Zakończone']].map(([value, label]) => <Button key={value} type="text" className={status === value ? 'is-active' : undefined} disabled={loading} aria-pressed={status === value} onClick={() => { setStatus(value); filterChanged(); }}>{label}<span className={`offer-count offer-count-${value === 'draft' ? 'inactive' : value} ${offerCount} ${offerCountColors[value === 'draft' ? 'inactive' : value] || ''}`}>{value === 'all' ? offers.length : offers.filter(row => row.status === value).length}</span></Button>)}
      </div>
      <ListToolbar className="offers-ant-tools"><span className="text-[var(--muted)]" role="status">{selected.length} zaznaczonych</span>{actions}
        <form className={`offers-ant-search offers-ant-search-inline flex gap-3 p-3 [@media(max-width:600px)]:flex-wrap ${offerSearch}`} onSubmit={event => event.preventDefault()}>{search}</form>
        <nav className={`offers-ant-pagination ${listPaginationLayout}`} aria-label="Strony ofert"><strong>{rows.length} ofert</strong><label className="text-[var(--muted)]" htmlFor="ebay-offers-page-size">Na stronę</label>{sizes}<div className="flex shrink-0 items-center gap-2"><Button className="w-[42px]" aria-label="Poprzednia strona" disabled={loading || currentPage === 1} onClick={() => setPage(currentPage - 1)} icon={<LeftOutlined className="text-xs" />} /><CurrentPage page={currentPage} /><Button className="w-[42px]" aria-label="Następna strona" disabled={loading || currentPage * pageSize >= rows.length} onClick={() => setPage(currentPage + 1)} icon={<RightOutlined className="text-xs" />} /></div></nav>
      </ListToolbar>
      <div data-offers-table><Table<Row> onHeaderRow={tableHeaderRow} tableLayout="fixed" className={offerTable} loading={loading} dataSource={visible} rowKey="id" size="small" pagination={false} rowSelection={selection} locale={{ emptyText: 'Brak ofert spełniających filtry.' }} columns={[
        { title: 'Zdjęcie', width: offerColumnWidths.image, className: 'offer-column-image max-[991px]:!hidden', render: (_, row) => row.imageUrl ? <img className={`offer-thumbnail ${offerThumbnail}`} src={row.imageUrl} alt={`Zdjęcie produktu: ${row.name}`} loading="lazy" /> : <span className={`offer-thumbnail offer-no-image ${offerThumbnail} !grid place-items-center text-[var(--muted)]`} aria-label="Brak zdjęcia">—</span> },
        { title: 'Tytuł oferty / identyfikatory', width: offerColumnWidths.title, render: (_, row) => <>{!demo && row.remote ? (row.listingId && /^\d+$/.test(row.listingId) ? <Button type="link" className={`offer-title ${offerTitle}`} href={`https://www.${environment === 'sandbox' ? 'sandbox.' : ''}ebay.com/itm/${row.listingId}`} target="_blank" rel="noopener noreferrer" title="Otwórz ofertę na eBay">{row.name}</Button> : <span className={`offer-title ${offerTitle}`} title="Edycja ofert Inventory nie jest jeszcze dostępna">{row.name}</span>) : <Button type="link" className={`offer-title ${offerTitle}`} onClick={() => open(row)}>{row.name}</Button>}<small>ID: {row.listingId || row.id} · Sygnatura: {row.sku}</small></> },
        { title: 'Ilość w ofercie', width: offerColumnWidths.stock, className: 'offer-column-stock max-[767px]:!hidden', render: (_, row) => `${row.quantity} szt.` },
        { title: 'Cena', width: offerColumnWidths.price, align: 'right', render: (_, row) => price(row.price, row.currency) },
        { title: 'Status', width: offerColumnWidths.status, className: 'offer-column-status max-[991px]:!hidden', render: (_, row) => <div className="offer-status flex flex-col items-start gap-1.5">{badge(row.status)}{row.status === 'draft' && <Button disabled={!demo && row.remote} title={!demo && row.remote ? 'Edycja szkiców Inventory nie jest jeszcze dostępna' : undefined} onClick={() => open(row)}>Popraw szkic</Button>}</div> },
        { title: 'Czas trwania', width: offerColumnWidths.duration, className: 'offer-duration max-[767px]:!hidden', render: () => <>{demo ? 'Dane demonstracyjne' : '—'}<small>Brak dat publikacji</small></> },
      ]} /></div>
    </div>}
    <p className="ao-source-note !mt-3 !text-xs">{demo ? 'Wersja demonstracyjna eBay. Zmiany zapisują się w tej przeglądarce; publikacja jest symulacją.' : `Podgląd aktywnych aukcji eBay${environment === 'sandbox' ? ' — środowisko testowe' : ''} działa także przy wyłączonej synchronizacji produktów. Nie zmienia cen ani stanów i nie przejmuje obsługi od Base.com. Szkice zapisujemy na serwerze. Publikacja i zmiana ofert eBay są jeszcze niedostępne.`}</p>
    <Modal open={ending} title="Zakończyć zaznaczone oferty w demo?" okText="Zakończ oferty" cancelText="Anuluj" onCancel={() => setEnding(false)} onOk={() => { changeStatus('ended'); setEnding(false); }}><Typography.Text>Aktywne oferty zostaną oznaczone jako zakończone w tej przeglądarce.</Typography.Text></Modal>
    </div>
    {editing && <EbayListingEditor key={editing.id} demo={demo} saving={saving} offer={editing} onCancel={() => setEditing(null)} onSave={async next => {
      if (!demo) { const ok = await saveDraft(next); if (ok) setEditing(null); return ok; }
      if (!persist([...offers.filter(o => o.id !== editing.id), next])) return false;
      setEditing(null); setNotice('Zapisano ofertę w tej przeglądarce.'); return true;
    }} />}
  </div>;
}
export default function EbayDemoApp(props: Props) { return <AdminAntProvider><Content {...props} /></AdminAntProvider>; }
