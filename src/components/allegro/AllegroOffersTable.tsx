import { tableSkeleton } from '../ui/table-skeleton';
import { tableHeaderRow } from '../ui/table-layout';
import { LeftOutlined, RightOutlined } from '@ant-design/icons';
import ListToolbar, { ListActionArrow, listActionLayout, listPaginationLayout } from '../ui/ListToolbar';
import { offerPanel, offerStatuses, offerSearch, offerThumbnail, offerTitle, offerTable, offerCount, offerCountColors } from './offer-layout';
import { useEffect, useRef, useState } from 'react';
import { Alert, Button, ConfigProvider, Dropdown, Input, List, Modal, Select, Table, Tag } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import AdminAntProvider from '../ui/AdminAntProvider';
import CurrentPage from '../ui/CurrentPage';
import { createOffersController, initialOffersState } from '../../lib/allegro-offers-controller';


const statuses = [['ACTIVE', 'Trwające'], ['ENDED', 'Zakończone'], ['ACTIVATING', 'W kolejce'], ['INACTIVE', 'Szkice'], ['ERROR', 'Błędne']];
const statusNames: Record<string, string> = { ACTIVE: 'Trwająca', ENDED: 'Zakończona', ACTIVATING: 'W kolejce', INACTIVE: 'Szkic', ERROR: 'Błędna' };
const date = (value: string) => { const parsed = new Date(value); return Number.isNaN(parsed.getTime()) ? '—' : parsed.toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }); };

const skeletonRows = Array.from({ length: 12 }, (_, index) => ({ id: `loading-${index}` }));
const skeletonBar = tableSkeleton + " offers-skeleton block max-w-full shrink-0 rounded motion-reduce:after:animate-none";
function SkeletonCell({ column }: { column: number }) {
  if (column === 0) return <span aria-hidden="true" className={skeletonBar + ' offers-skeleton-image h-11 w-[54px] rounded-md'} />;
  if (column === 1) return <div aria-hidden="true" className="offers-skeleton-title flex h-11 flex-col justify-center gap-2">
    <span className={skeletonBar + ' h-3 w-3/4'} /><span className={skeletonBar + ' h-2.5 w-1/2'} />
  </div>;
  if (column === 4) return <span aria-hidden="true" className={skeletonBar + ' h-[22px] w-20'} />;
  if (column === 5) return <div aria-hidden="true" className="flex h-11 flex-col justify-center gap-2">
    <span className={skeletonBar + ' h-3 w-28'} /><span className={skeletonBar + ' h-2.5 w-24'} />
  </div>;
  return <span aria-hidden="true" className={skeletonBar + (column === 3 ? ' offers-skeleton-price ml-auto h-3 w-16' : ' h-3 w-12')} />;
}

export default function AllegroOffersTable() {
  const host = useRef<HTMLDivElement>(null);
  const controller = useRef<ReturnType<typeof createOffersController>>();
  const [state, setState] = useState(initialOffersState);
  const [query, setQuery] = useState('');
  const [operationIds, setOperationIds] = useState<string[]>([]);
  const [operations, setOperations] = useState<{ kind?: string; value: string }[]>([{ value: '' }]);
  const [operationError, setOperationError] = useState('');
  const [operationBounds, setOperationBounds] = useState({ left: 0, right: 0 });
  const [removal, setRemoval] = useState<{ action: 'end' | 'delete-draft' | 'hide-ended'; rows: any[] } | null>(null);
  useEffect(() => {
    if (!operationIds.length && !removal) return;
    const shell = host.current?.closest('.page-shell');
    if (!shell) return;
    const measure = () => {
      const rect = shell.getBoundingClientRect();
      setOperationBounds({ left: Math.max(0, rect.left), right: Math.max(0, document.documentElement.clientWidth - rect.right) });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(shell);
    window.addEventListener('resize', measure);
    return () => { observer.disconnect(); window.removeEventListener('resize', measure); };
  }, [operationIds.length, removal]);
  const operationOptions = [
    { value: 'name', label: 'Zaktualizuj tytuł' },
    { value: 'content', label: 'Zaktualizuj opis i zdjęcia' },
    { value: 'price', label: 'Zaktualizuj cenę' },
  ];
  function executeOperations() {
    try {
      const patch: Record<string, unknown> = {};
      let content = false;
      let nameFromSource = false;
      let priceFromSource = false;
      for (const operation of operations) {
        if (!operation.kind) throw new Error('Wybierz operację w każdym wierszu.');
        if (operation.kind === 'content') content = true;
        if (operation.kind === 'name') nameFromSource = true;
        if (operation.kind === 'price') priceFromSource = true;
      }
      controller.current?.update(operationIds, { content, nameFromSource, priceFromSource, patch });
      setOperationIds([]);
    } catch (error) { setOperationError((error as Error).message); }
  }
  const [selected, setSelected] = useState<React.Key[]>([]);
  useEffect(() => {
    controller.current = createOffersController(host.current!.closest('[data-offer-manager]') as HTMLElement, next => {
      setState(next); if (next.loading) setSelected([]);
    });
    return () => controller.current?.dispose();
  }, []);
  const ids = selected.map(String);
  const drafts = state.offers.filter(row => ids.includes(String(row.id)) && row.publication?.status === 'INACTIVE').map(row => String(row.id));
  const exportCSV = () => {
    if (state.busy || !ids.length) return;
    const rows = state.offers.filter(row => ids.includes(String(row.id)));
    if (!rows.length) return;
    const cell = (value: unknown) => `"${String(value ?? '').replace(/^[=+@-]/, "'$&").replace(/"/g, '""')}"`;
    const csv = [['ID oferty', 'Nazwa', 'Sygnatura', 'Ilość', 'Cena', 'Waluta', 'Status'], ...rows.map(row => [row.id, row.name, row.external?.id, row.stock?.available, row.sellingMode?.price?.amount, row.sellingMode?.price?.currency, row.publication?.status])].map(row => row.map(cell).join(';')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = 'oferty-allegro.csv'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const columns: ColumnsType<any> = [
    { title: 'Zdjęcie', width: 88, className: 'offer-column-image max-[991px]:!hidden', render: (_, row) => row.primaryImage?.url ? <img className={`offer-thumbnail ${offerThumbnail}`} src={row.primaryImage.url} alt={`Zdjęcie produktu: ${row.name}`} loading="lazy" /> : <span className={`offer-thumbnail offer-no-image ${offerThumbnail} !grid place-items-center text-[var(--muted)]`} aria-label="Brak zdjęcia">—</span> },
    { title: 'Tytuł oferty / identyfikatory', width: 330, render: (_, row) => <><a className={`offer-title ${offerTitle}`} href={`https://allegro.pl/oferta/${encodeURIComponent(String(row.id))}`} target="_blank" rel="noopener noreferrer">{row.name}</a><small>Allegro ID: {row.id}{row.external?.id ? ` · Sygnatura: ${row.external.id}` : ''}</small></> },
    { title: 'Ilość w ofercie', width: 144, className: 'offer-column-stock max-[767px]:!hidden', render: (_, row) => <>{row.stock?.available == null ? '—' : `${row.stock.available} szt.`}{row.stock?.sold != null && <small>{row.stock.sold} sprzedanych</small>}</> },
    { title: 'Cena', width: 112, align: 'right', render: (_, row) => { const price = row.sellingMode?.price; return price?.amount == null ? '—' : <strong className="sellnexo-table-price">{Number(price.amount).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {price.currency || ''}</strong>; } },
    { title: 'Status', width: 132, className: 'offer-column-status max-[991px]:!hidden', render: (_, row) => <div className="offer-status flex flex-col items-start gap-1.5"><Tag color={row.publication?.status === 'ACTIVE' ? 'success' : row.publication?.status === 'ERROR' ? 'red' : undefined}>{statusNames[row.publication?.status] || 'Nieznany'}</Tag>{row.publication?.status === 'INACTIVE' && <Button disabled={state.busy} onClick={() => controller.current?.repair(String(row.id))}>Popraw szkic</Button>}</div> },
    { title: 'Czas trwania', width: 170, className: 'max-[767px]:!hidden', onCell: () => ({ className: 'offer-duration max-[767px]:!hidden' }), render: (_, row) => <>{row.publication?.startedAt ? `Od ${date(row.publication.startedAt)}` : 'Nie rozpoczęto'}<small>{row.publication?.endedAt ? `Do ${date(row.publication.endedAt)}` : 'Brak daty zakończenia'}</small></> },
  ];
  const hasNext = state.total == null ? state.offers.length === state.pageSize : state.page * state.pageSize < state.total;
  return <AdminAntProvider><div ref={host} className={`offers-ant-panel ${offerPanel}`}>
    <div className={`offers-ant-statuses flex gap-1 p-[8px_12px] [overflow-x:auto] ${offerStatuses}`} role="group" aria-label="Status ofert">
      {statuses.map(([value, label]) => <Button key={value} type="text" className={state.status === value ? 'is-active' : undefined} disabled={state.busy} aria-label={`Pokaż oferty: ${label} (${state.counts[value] ?? 0})`} aria-pressed={state.status === value} onClick={() => controller.current?.status(value)}>{label}<span className={`offer-count offer-count-${value.toLowerCase()} ${offerCount} ${offerCountColors[value.toLowerCase()] || ''}`}>{state.counts[value] ?? '—'}</span></Button>)}
    </div>
    <ListToolbar className="offers-ant-tools">
      <span className="text-[var(--muted)]" role="status" data-selected-count>{selected.length} zaznaczonych</span>
      <Dropdown trigger={['click']} menu={{ items: [
        { key: 'update', label: 'Zaktualizuj', disabled: state.busy || !ids.length, onClick: () => { if (state.status !== 'ACTIVE') { controller.current?.update(ids); return; } setOperationIds([...ids]); setOperations([{ value: '' }]); setOperationError(''); } },
        { key: 'activate', label: 'Wystaw szkice', disabled: state.busy || !drafts.length, onClick: () => void controller.current?.activate(drafts) },
        { key: 'relist', label: 'Wystaw ponownie', disabled: state.busy || state.status !== 'ENDED' || !ids.length || state.offers.some(row => ids.includes(String(row.id)) && row.publication?.status !== 'ENDED'), onClick: () => void controller.current?.relist(ids) },
        { key: 'export', label: 'Eksportuj CSV', disabled: state.busy || !ids.length, onClick: exportCSV },
        { key: 'end', label: 'Zakończ oferty', danger: true, disabled: state.busy || !ids.length || state.offers.some(row => ids.includes(String(row.id)) && row.publication?.status !== 'ACTIVE'), onClick: () => setRemoval({ action: 'end', rows: state.offers.filter(row => ids.includes(String(row.id))) }) },
        { key: 'delete', label: 'Usuń szkice', danger: true, disabled: state.busy || !ids.length || drafts.length !== ids.length, onClick: () => setRemoval({ action: 'delete-draft', rows: state.offers.filter(row => ids.includes(String(row.id))) }) },
        ...(state.status === 'ENDED' ? [{ key: 'hide-ended', label: 'Usuń z listy Sellnexo', danger: true, disabled: state.busy || !ids.length || state.offers.some(row => ids.includes(String(row.id)) && row.publication?.status !== 'ENDED'), onClick: () => setRemoval({ action: 'hide-ended', rows: state.offers.filter(row => ids.includes(String(row.id))) }) }] : []),
      ] }}><Button className={`offers-actions ${listActionLayout}`} data-update-selected disabled={state.busy}>Akcje <ListActionArrow /></Button></Dropdown>
      <form className={`offers-ant-search offers-ant-search-inline flex gap-3 p-3 [@media(max-width:600px)]:flex-wrap ${offerSearch}`} onSubmit={event => { event.preventDefault(); controller.current?.refresh(); }}>
        <Input data-filter-selected={!!query.trim()} aria-label="Filtruj oferty" placeholder="Filtruj produkty po nazwie lub SKU" allowClear value={query} onChange={event => { setQuery(event.target.value); controller.current?.search(event.target.value); }}
          prefix={<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><circle cx="10" cy="10" r="7" /><path d="m15 15 5 5" /></svg>} />
      </form>
      <nav className={`offers-ant-pagination ${listPaginationLayout}`} aria-label="Strony ofert"><strong>{state.loading && state.total == null ? '—' : state.total ?? state.offers.length} ofert</strong>
        <label className="text-[var(--muted)]" htmlFor="offers-page-size">Na stronę</label><Select className="!w-20 shrink-0" data-filter-selected="false" id="offers-page-size" aria-label="Na stronę" disabled={state.busy} value={state.pageSize} options={[25, 50, 100].map(value => ({ value, label: String(value) }))} onChange={size => controller.current?.page(1, size)} />
        <Button className="w-[42px]" aria-label="Poprzednia strona" disabled={state.busy || state.page === 1} onClick={() => controller.current?.page(state.page - 1, state.pageSize)} icon={<LeftOutlined className="text-xs" />} />
        <CurrentPage page={state.page} />
        <Button className="w-[42px]" aria-label="Następna strona" disabled={state.busy || !hasNext} onClick={() => controller.current?.page(state.page + 1, state.pageSize)} icon={<RightOutlined className="text-xs" />} />
      </nav>
    </ListToolbar>
    {/Warunk.{0,30}Ochrony Marek|ochron.{0,20}marek|mark.{0,20}chronion/i.test(state.message) && <a className="offers-list-message px-3 py-2 text-xs empty:hidden" href="https://help.allegro.com/pl/sell/a/jak-dbamy-o-ochrone-marek-na-allegro-LR0OEab6vU9" target="_blank" rel="noopener noreferrer">Sprawdź, jak potwierdzić Warunki Ochrony Marek.</a>}
    <div data-offers-table aria-busy={state.loading} className="box-border">
    <Table onHeaderRow={tableHeaderRow} tableLayout="fixed" className={offerTable + ' max-[991px]:[&_col:nth-child(2)]:hidden max-[991px]:[&_col:nth-child(6)]:hidden max-[767px]:[&_col:nth-child(4)]:hidden max-[767px]:[&_col:nth-child(7)]:hidden max-[767px]:[&_col:nth-child(3)]:!w-auto max-[767px]:[&_col:nth-child(5)]:!w-24'} columns={state.loading ? columns.map((column, index) => ({ ...column, render: () => <SkeletonCell column={index} /> })) : columns} dataSource={state.loading ? skeletonRows : state.offers} rowKey={row => String(row.id)} size="small" pagination={false} aria-busy={state.loading} locale={{ emptyText: 'Brak ofert spełniających filtry.' }}
      onRow={(_, index) => state.loading ? { ...(((index ?? 99) < 6) ? { 'data-offers-skeleton-row': true } : { 'data-offers-skeleton-fill-row': true }), 'aria-hidden': true } : {}}
      rowSelection={{ selectedRowKeys: state.loading ? [] : selected, onChange: setSelected, renderCell: (_checked, _record, _index, node) => state.loading ? <span className={skeletonBar + ' offers-skeleton-checkbox mx-auto size-4'} /> : node, getCheckboxProps: row => ({ disabled: state.busy || state.loading, 'aria-label': `Zaznacz ofertę ${row.name}` }) }} />
    </div>
  </div><Modal open={!!removal} centered styles={{ wrapper: { ...operationBounds, width: 'auto', alignItems: 'center' } }} title={removal?.action === 'end' ? 'Zakończyć zaznaczone oferty?' : removal?.action === 'hide-ended' ? 'Usunąć zakończone oferty z listy Sellnexo?' : 'Trwale usunąć zaznaczone szkice?'} onCancel={() => setRemoval(null)} okText={removal?.action === 'end' ? 'Zakończ oferty' : removal?.action === 'hide-ended' ? 'Usuń z listy Sellnexo' : 'Usuń szkice'} cancelText="Anuluj" okButtonProps={{ danger: true }} onOk={() => { if (!removal) return; const { rows, action } = removal; setRemoval(null); setSelected([]); void controller.current?.remove(rows.map(row => String(row.id)), action); }}>
    <Alert showIcon type="warning" message={removal?.action === 'end' ? 'Oferty przestaną być dostępne do zakupu i trafią do zakończonych.' : removal?.action === 'hide-ended' ? 'Zaznaczone oferty znikną z listy zakończonych w Sellnexo, także po odświeżeniu. Oferty pozostaną na Allegro. Produkty i zamówienia pozostaną bez zmian.' : 'Szkice zostaną trwale usunięte z Allegro. Tej operacji nie można cofnąć.'} />
    <List dataSource={removal?.rows || []} style={{ maxHeight: '40vh', overflowY: 'auto' }} renderItem={row => <List.Item>{row.name} · Allegro ID: {row.id} · SKU: {row.external?.id || '—'}</List.Item>} />
  </Modal>
  <ConfigProvider componentSize="large" theme={{ token: { controlHeightLG: 44 } }}>
  <Modal open={!!operationIds.length} centered styles={{ wrapper: operationBounds }} style={{ maxWidth: 'calc(100% - 32px)' }} title="Operacje na ofertach" width={1000} onCancel={() => setOperationIds([])} onOk={executeOperations} okText="Wykonaj" cancelText="Anuluj" okButtonProps={{ size: 'large', disabled: state.busy || operations.some(item => !item.kind) }} cancelButtonProps={{ size: 'large' }} className="offer-operations-modal [&_.ant-alert]:!block">
    <p>Operacja zostanie wykonana dla {operationIds.length} ofert.</p>
    <div style={{ display: 'grid', gap: 16, marginBlock: 24 }}>
      {operations.map((operation, index) => <div key={index} style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'flex-start' }}>
        <Select aria-label={`Operacja ${index + 1}`} placeholder="Wybierz operację" style={{ width: 260, maxWidth: '100%' }} value={operation.kind} options={operationOptions.map(option => ({ ...option, disabled: operations.some((item, other) => other !== index && item.kind === option.value) }))} onChange={kind => setOperations(items => items.map((item, other) => other === index ? { kind, value: '' } : item))} />
        <div style={{ flex: '1 1 300px', minWidth: 0 }}>
          {!operation.kind && <Alert showIcon type="info" message="Wybierz operację, którą chcesz wykonać. Możesz połączyć kilka zmian przyciskiem „Kolejna zmiana”." />}
          {operation.kind === 'content' && <Alert showIcon type="info" message="Opis i zdjęcia zostaną pobrane z powiązanego produktu Sellnexo." />}
          {operation.kind === 'name' && <Alert showIcon type="info" message="Tytuł zostanie pobrany z powiązanego produktu Sellnexo." />}
          {operation.kind === 'price' && <Alert showIcon type="info" message="Cena zostanie pobrana z powiązanego produktu Sellnexo." />}
        </div>
        <Button aria-label={`Usuń zmianę ${index + 1}`} disabled={operations.length === 1} onClick={() => setOperations(items => items.filter((_, other) => other !== index))}>×</Button>
      </div>)}
    </div>
    <Button disabled={operations.length >= 3} onClick={() => setOperations(items => [...items, { value: '' }])}>+ Kolejna zmiana</Button>
    <p style={{ marginTop: 24 }}>Zmiany zostaną wykonane po kliknięciu „Wykonaj”. Pozostań na stronie do zakończenia przetwarzania.</p>
    {operationError && <Alert showIcon type="error" message={operationError} />}
  </Modal></ConfigProvider></AdminAntProvider>;
}
