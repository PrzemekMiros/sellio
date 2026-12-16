import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Checkbox, Dropdown, Input, List, Modal, Select, Table, Tag } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import AdminAntProvider from '../ui/AdminAntProvider';
import CurrentPage from '../ui/CurrentPage';
import { createOffersController, initialOffersState } from '../../lib/allegro-offers-controller';
import { tableSkeletonRowCount } from '../../lib/table-skeleton';

const statuses = [['ACTIVE', 'Trwające'], ['ENDED', 'Zakończone'], ['ACTIVATING', 'W kolejce'], ['INACTIVE', 'Szkice'], ['ERROR', 'Błędne']];
const statusNames: Record<string, string> = { ACTIVE: 'Trwająca', ENDED: 'Zakończona', ACTIVATING: 'W kolejce', INACTIVE: 'Szkic', ERROR: 'Błędna' };
const date = (value: string) => { const parsed = new Date(value); return Number.isNaN(parsed.getTime()) ? '—' : parsed.toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }); };

const skeletonRows = Array.from({ length: tableSkeletonRowCount() }, (_, index) => ({ id: `loading-${index}` }));
function SkeletonCell({ column }: { column: number }) {
  const bar = 'products-skeleton-shimmer offers-skeleton';
  if (column === 0) return <span className={`${bar} offers-skeleton-image`} />;
  if (column === 1) return <div className="offers-skeleton-title"><span className={bar} /><span className={bar} /></div>;
  return <span className={`${bar}${column === 3 ? ' offers-skeleton-price' : ''}`} />;
}

export default function AllegroOffersTable() {
  const host = useRef<HTMLDivElement>(null);
  const controller = useRef<ReturnType<typeof createOffersController>>();
  const [state, setState] = useState(initialOffersState);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<React.Key[]>([]);
  const [removal, setRemoval] = useState<{ action: 'end' | 'delete-draft'; rows: any[] } | null>(null);
  useEffect(() => {
    controller.current = createOffersController(host.current!.closest('[data-offer-manager]') as HTMLElement, next => {
      setState(next); if (next.loading) setSelected([]);
    });
    return () => controller.current?.dispose();
  }, []);
  const ids = selected.map(String);
  const drafts = state.offers.filter(row => ids.includes(String(row.id)) && row.publication?.status === 'INACTIVE').map(row => String(row.id));
  const exportCSV = () => {
    const rows = state.offers.filter(row => !ids.length || ids.includes(String(row.id)));
    const cell = (value: unknown) => `"${String(value ?? '').replace(/^[=+@-]/, "'$&").replace(/"/g, '""')}"`;
    const csv = [['ID oferty', 'Nazwa', 'Sygnatura', 'Ilość', 'Cena', 'Waluta', 'Status'], ...rows.map(row => [row.id, row.name, row.external?.id, row.stock?.available, row.sellingMode?.price?.amount, row.sellingMode?.price?.currency, row.publication?.status])].map(row => row.map(cell).join(';')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = 'oferty-allegro.csv'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const columns: ColumnsType<any> = [
    { title: 'Zdjęcie', width: 72, className: 'offer-column-image', render: (_, row) => row.primaryImage?.url ? <img className="offer-thumbnail" src={row.primaryImage.url} alt="" loading="lazy" /> : <span className="offer-thumbnail offer-no-image">—</span> },
    { title: 'Tytuł oferty / identyfikatory', width: 330, render: (_, row) => <><a className="offer-title" href={`https://allegro.pl/oferta/${encodeURIComponent(String(row.id))}`} target="_blank" rel="noopener noreferrer">{row.name}</a><small>Allegro ID: {row.id}{row.external?.id ? ` · Sygnatura: ${row.external.id}` : ''}</small></> },
    { title: 'Ilość w ofercie', width: 110, className: 'offer-column-stock', render: (_, row) => <>{row.stock?.available == null ? '—' : `${row.stock.available} szt.`}{row.stock?.sold != null && <small>{row.stock.sold} sprzedanych</small>}</> },
    { title: 'Cena', width: 112, align: 'right', render: (_, row) => { const price = row.sellingMode?.price; return price?.amount == null ? '—' : <strong className="sellnexo-table-price">{Number(price.amount).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {price.currency || ''}</strong>; } },
    { title: 'Status', width: 132, className: 'offer-column-status', render: (_, row) => <div className="offer-status"><Tag color={row.publication?.status === 'ACTIVE' ? 'success' : row.publication?.status === 'ERROR' ? 'red' : undefined}>{statusNames[row.publication?.status] || 'Nieznany'}</Tag>{row.publication?.status === 'INACTIVE' && <Button disabled={state.busy} onClick={() => controller.current?.repair(String(row.id))}>Popraw szkic</Button>}</div> },
    { title: 'Czas trwania', width: 170, onCell: () => ({ className: 'offer-duration' }), render: (_, row) => <>{row.publication?.startedAt ? `Od ${date(row.publication.startedAt)}` : 'Nie rozpoczęto'}<small>{row.publication?.endedAt ? `Do ${date(row.publication.endedAt)}` : 'Brak daty zakończenia'}</small></> },
  ];
  const hasNext = state.total == null ? state.offers.length === state.pageSize : state.page * state.pageSize < state.total;
  return <AdminAntProvider><div ref={host} className="offers-ant-panel">
    <div className="offers-ant-statuses" role="group" aria-label="Status ofert">
      {statuses.map(([value, label]) => <Button key={value} type="text" className={state.status === value ? 'is-active' : undefined} disabled={state.busy} aria-label={`Pokaż oferty: ${label} (${state.counts[value] ?? 0})`} aria-pressed={state.status === value} onClick={() => controller.current?.status(value)}>{label}<span className={`offer-count offer-count-${value.toLowerCase()}`}>{state.counts[value] ?? '—'}</span></Button>)}
    </div>
    <form className="offers-ant-search" onSubmit={event => { event.preventDefault(); controller.current?.refresh(); }}>
      <Input aria-label="Filtruj oferty" placeholder="Filtruj produkty po nazwie lub SKU" allowClear value={query} onChange={event => { setQuery(event.target.value); controller.current?.search(event.target.value); }}
        prefix={<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><circle cx="10" cy="10" r="7" /><path d="m15 15 5 5" /></svg>} />
      <Button htmlType="submit" disabled={state.busy}>Szukaj / odśwież</Button>
    </form>
    <div className="offers-ant-tools">
      <Checkbox disabled={state.busy || !state.offers.length} checked={!!state.offers.length && selected.length === state.offers.length} indeterminate={!!selected.length && selected.length < state.offers.length} onChange={event => setSelected(event.target.checked ? state.offers.map(row => String(row.id)) : [])}>Zaznacz wszystko</Checkbox>
      <Dropdown trigger={['click']} menu={{ items: [
        { key: 'update', label: 'Zaktualizuj', disabled: state.busy || !ids.length, onClick: () => controller.current?.update(ids) },
        { key: 'activate', label: 'Wystaw szkice', disabled: state.busy || !drafts.length, onClick: () => void controller.current?.activate(drafts) },
        { key: 'relist', label: 'Wystaw ponownie', disabled: state.busy || state.status !== 'ENDED' || !ids.length || state.offers.some(row => ids.includes(String(row.id)) && row.publication?.status !== 'ENDED'), onClick: () => void controller.current?.relist(ids) },
        { key: 'end', label: 'Zakończ oferty', danger: true, disabled: state.busy || !ids.length || state.offers.some(row => ids.includes(String(row.id)) && row.publication?.status !== 'ACTIVE'), onClick: () => setRemoval({ action: 'end', rows: state.offers.filter(row => ids.includes(String(row.id))) }) },
        { key: 'delete', label: 'Usuń szkice', danger: true, disabled: state.busy || !ids.length || drafts.length !== ids.length, onClick: () => setRemoval({ action: 'delete-draft', rows: state.offers.filter(row => ids.includes(String(row.id))) }) },
      ] }}><Button className="offers-actions" data-update-selected disabled={state.busy}>Akcje <span aria-hidden="true">⌄</span></Button></Dropdown>
      <Button disabled={state.busy || !state.offers.length} onClick={exportCSV}>Eksportuj CSV</Button>
      <span className="offers-selected" data-selected-count>Wybrano: {selected.length}</span>
      <nav className="offers-ant-pagination" aria-label="Strony ofert"><strong>{state.total ?? state.offers.length} ofert</strong>
        <label htmlFor="offers-page-size">Na stronę</label><Select id="offers-page-size" aria-label="Na stronę" disabled={state.busy} value={state.pageSize} options={[25, 50, 100].map(value => ({ value, label: String(value) }))} onChange={size => controller.current?.page(1, size)} />
        <Button aria-label="Poprzednia strona" disabled={state.busy || state.page === 1} onClick={() => controller.current?.page(state.page - 1, state.pageSize)}>‹</Button>
        <CurrentPage page={state.page} />
        <Button aria-label="Następna strona" disabled={state.busy || !hasNext} onClick={() => controller.current?.page(state.page + 1, state.pageSize)}>›</Button>
      </nav>
    </div>
    {/Warunk.{0,30}Ochrony Marek|ochron.{0,20}marek|mark.{0,20}chronion/i.test(state.message) && <a className="offers-list-message" href="https://help.allegro.com/pl/sell/a/jak-dbamy-o-ochrone-marek-na-allegro-LR0OEab6vU9" target="_blank" rel="noopener noreferrer">Sprawdź, jak potwierdzić Warunki Ochrony Marek.</a>}
    <div data-offers-table aria-busy={state.loading}>
    <Table columns={state.loading ? columns.map((column, index) => ({ ...column, render: () => <SkeletonCell column={index} /> })) : columns} dataSource={state.loading ? skeletonRows : state.offers} rowKey={row => String(row.id)} size="small" pagination={false} aria-busy={state.loading} locale={{ emptyText: 'Brak ofert spełniających filtry.' }}
      onRow={(_, index) => state.loading ? { ...(((index ?? 99) < 6) ? { 'data-offers-skeleton-row': true } : { 'data-offers-skeleton-fill-row': true }), 'aria-hidden': true } : {}}
      rowSelection={{ selectedRowKeys: state.loading ? [] : selected, onChange: setSelected, renderCell: (_checked, _record, _index, node) => state.loading ? <span className="products-skeleton-shimmer offers-skeleton offers-skeleton-checkbox" /> : node, getCheckboxProps: row => ({ disabled: state.busy, 'aria-label': `Zaznacz ofertę ${row.name}` }) }} />
    </div>
  </div><Modal open={!!removal} title={removal?.action === 'end' ? 'Zakończyć zaznaczone oferty?' : 'Trwale usunąć zaznaczone szkice?'} onCancel={() => setRemoval(null)} okText={removal?.action === 'end' ? 'Zakończ oferty' : 'Usuń szkice'} cancelText="Anuluj" okButtonProps={{ danger: true }} onOk={() => { if (!removal) return; const { rows, action } = removal; setRemoval(null); setSelected([]); void controller.current?.remove(rows.map(row => String(row.id)), action); }}>
    <Alert showIcon type="warning" message={removal?.action === 'end' ? 'Oferty przestaną być dostępne do zakupu i trafią do zakończonych.' : 'Szkice zostaną trwale usunięte z Allegro. Tej operacji nie można cofnąć.'} />
    <List dataSource={removal?.rows || []} style={{ maxHeight: '40vh', overflowY: 'auto' }} renderItem={row => <List.Item>{row.name} · Allegro ID: {row.id} · SKU: {row.external?.id || '—'}</List.Item>} />
  </Modal></AdminAntProvider>;
}
