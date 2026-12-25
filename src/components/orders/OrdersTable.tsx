import { offerStatuses, offerCount, offerCountColors } from '../allegro/offer-layout';
import { useEffect, useMemo, useState } from 'react';
import { Button, Input, Pagination, Select, Skeleton, Space, Table, Tag, Tooltip, Typography, theme } from 'antd';
import { authenticatedFetch } from '../../lib/auth';
import type { Office } from '../../lib/order-office';
import AdminAntProvider from '../ui/AdminAntProvider';
import OrdersFilters, { matchesOrderFilters, type OrderFilters } from './OrdersFilters';
import { NumberCell, ProductsCell, AmountCell, ShippingCell, StatusCell, StateCell, orderNumber, orderDate, type OrderRow, type OrderConfig } from './OrderCells';

type TableState = { rows: OrderRow[]; loading: boolean };
type OrderStatusFilter = 'all' | 'new' | 'to_ship' | 'shipped' | 'cancelled';
const shimmer = 'orders-skeleton-shimmer';

export function orderStatusFilterOf(row: OrderRow): Exclude<OrderStatusFilter, 'all'> | null {
  const status = String(row.order.status || '').toLowerCase().replace(/[-\s]/g, '_');
  if (!status) return null;
  if (/cancel|refund|return|fail/.test(status)) return 'cancelled';
  if (/sent|shipped|completed|picked_up|delivered/.test(status) || row.order.shipped_at) return 'shipped';
  if (/ready_for_shipment|ready_for_pickup|processing|awaiting_shipment|to_ship/.test(status)) return 'to_ship';
  if (/new|pending|on_hold|awaiting_payment|created/.test(status)) return 'new';
  return null;
}

const statusFilterItems: { key: OrderStatusFilter; label: string }[] = [
  { key: 'all', label: 'Wszystkie' },
  { key: 'new', label: 'Nowe zamówienia' },
  { key: 'to_ship', label: 'Do wysłania' },
  { key: 'shipped', label: 'Wysłane' },
  { key: 'cancelled', label: 'Anulowane' },
];

function SkeletonLines({ count = 2 }: { count?: number }) { return <div className="orders-skeleton-stack">{Array.from({ length: count }, (_, index) => <Skeleton.Input key={index} active size="small" className={shimmer} />)}</div>; }
function SkeletonCell({ column }: { column: number }) {
  if (column === 1 || column === 2 || column === 4 || column === 5) return <SkeletonLines />;
  if (column === 6) return <Skeleton.Button active size="small" className={shimmer} />;
  return <Skeleton.Input active size="small" className={shimmer} />;
}

export default function OrdersTable() { return <AdminAntProvider><OrdersTableContent /></AdminAntProvider>; }

function OrdersTableContent() {
  const [labels,setLabels] = useState<Map<string,Office['statusy'][number]>>(new Map());
  const [tags,setTags]=useState<Record<string,string[]>>({});
  const [scanner,setScanner]=useState(false);
  const [scanCode,setScanCode]=useState('');
  const [scanError,setScanError]=useState('');
  useEffect(()=>{
    let active=true;
    authenticatedFetch('/v1/admin/order-office?view=labels').then(async response=>{
      if(!response.ok)return;
      const {statusy,assigned,tags,pageSize,scanner}:Pick<Office,'statusy'|'assigned'>&{tags?:Record<string,string[]>;pageSize?:number;scanner?:boolean}=await response.json();
      const byId=new Map(statusy.map(s=>[s.id,s]));
      const next=new Map<string,Office['statusy'][number]>();
      for(const [key,id] of Object.entries(assigned)){
        const status=byId.get(id);
        if(status)next.set(key,status);
      }
      if(active){
        setLabels(next);setTags(tags??{});setScanner(!!scanner);
        if(pageSize && [25,50,100].includes(pageSize))setPageSize(pageSize);
      }
    }).catch(()=>{ /* The source order list remains available without internal labels. */ });
    return ()=>{active=false};
  },[]);
  const { token } = theme.useToken();
  const [state, setState] = useState<TableState>({ rows: [], loading: true });
  const [selected, setSelected] = useState<string[]>([]);
  const [filters, setFilters] = useState<OrderFilters>({});
  const [statusFilter, setStatusFilter] = useState<OrderStatusFilter>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const statusCounts = useMemo(() => statusFilterItems.reduce<Record<OrderStatusFilter, number>>((counts, item) => {
    counts[item.key] = item.key === 'all' ? state.rows.length : state.rows.filter(row => orderStatusFilterOf(row) === item.key).length;
    return counts;
  }, { all: 0, new: 0, to_ship: 0, shipped: 0, cancelled: 0 }), [state.rows]);
  const filteredRows = useMemo(() => state.rows.filter(row => (statusFilter === 'all' || orderStatusFilterOf(row) === statusFilter) && matchesOrderFilters(row, filters)), [state.rows, filters, statusFilter]);
  const visibleRows = useMemo(() => filteredRows.slice((page - 1) * pageSize, page * pageSize), [filteredRows, page, pageSize]);
  const changeFilters = (next: OrderFilters) => {
    setFilters(next); setSelected([]);
    setPage(1);
    window.dispatchEvent(new CustomEvent('orders:selection', { detail: { keys: [], all: false } }));
  };
  const changeStatusFilter = (next: OrderStatusFilter) => {
    setStatusFilter(next); setSelected([]); setPage(1);
    window.dispatchEvent(new CustomEvent('orders:selection', { detail: { keys: [], all: false } }));
  };
  useEffect(() => {
    const update = (event: Event) => { setPage(1); setState({ rows: (event as CustomEvent<OrderRow[]>).detail || [], loading: false }); };
    const refresh = (event: Event) => { setState({ rows: (event as CustomEvent<OrderRow[]>).detail || [], loading: false }); };
    window.addEventListener('orders:table-refresh', refresh);
    const setLoading = (event: Event) => setState(current => ({ ...current, loading: (event as CustomEvent<boolean>).detail }));
    const syncStatus = (event: Event) => { const { order, config } = (event as CustomEvent<{ order: Record<string, any>; config: OrderConfig }>).detail; setState(current => ({ ...current, rows: current.rows.map(row => row.order === order && row.config.storeId === config.storeId ? { ...row, order: { ...row.order, ...order } } : row) })); };
    const selectAll = () => setSelected(current => { const keys = filteredRows.map(row => `${row.config.storeId}:${row.order.id}`); const next = current.length === keys.length ? [] : keys; window.dispatchEvent(new CustomEvent('orders:selection', { detail: { keys: next, all: next.length === keys.length && keys.length > 0 } })); return next; });
    window.addEventListener('orders:table-update', update); window.addEventListener('orders:table-loading', setLoading); window.addEventListener('orders:table-status-sync', syncStatus); window.addEventListener('orders:select-all', selectAll);
    const initial = window as Window & { __ordersTableRows?: OrderRow[]; __ordersTableLoading?: boolean }; (window as Window & { __ordersTableReady?: boolean }).__ordersTableReady = true;
    if (initial.__ordersTableRows || initial.__ordersTableLoading === false) setState({ rows: initial.__ordersTableRows || [], loading: initial.__ordersTableLoading ?? false });
    return () => { window.removeEventListener('orders:table-refresh', refresh); window.removeEventListener('orders:table-update', update); window.removeEventListener('orders:table-loading', setLoading); window.removeEventListener('orders:table-status-sync', syncStatus); window.removeEventListener('orders:select-all', selectAll); };
  }, [state.rows, filteredRows]);

  const keyOf = (row: OrderRow) => `${row.config.storeId}:${row.order.id}`;
  const columns = useMemo(() => [
    { title: 'Numer', key: 'number', width: 150, sorter: (a: OrderRow, b: OrderRow) => orderNumber(a).localeCompare(orderNumber(b), 'pl', { numeric: true }), render: (_: unknown, row: OrderRow) => <NumberCell row={row} /> },
    { title: 'Klient', key: 'customer', width: 140, render: (_: unknown, row: OrderRow) => <div className="orders-customer-cell">{[row.order.billing?.first_name || row.order.customer?.first_name, row.order.billing?.last_name || row.order.customer?.last_name].filter(Boolean).join(' ') || row.order.billing?.company || '—'}</div> },
    { title: 'Produkty', key: 'items', width: 300, render: (_: unknown, row: OrderRow) => <ProductsCell row={row} /> },
    { title: 'Kwota', key: 'amount', width: 185, align: 'right' as const, sorter: (a: OrderRow, b: OrderRow) => Number(a.order.total || 0) - Number(b.order.total || 0), render: (_: unknown, row: OrderRow) => <AmountCell row={row} /> },
    { title: 'Wysyłka', key: 'shipping', width: 120, render: (_: unknown, row: OrderRow) => <ShippingCell row={row} /> },
    { title: 'Status', key: 'status', width: 145, render: (_: unknown, row: OrderRow) => {
      const key=JSON.stringify([row.config.provider,row.config.storeId,String(row.order.id)]);
      const status=labels.get(key);
      return <><StatusCell row={row} />{status && <Tag color={status.color} title="Status SellNexo" className="max-w-full truncate">{status.name}</Tag>}{tags[key]?.map(tag=><Tag key={tag} title={tag} className="max-w-full truncate">#{tag}</Tag>)}</>;
    } },
    { title: 'Stan', key: 'state', width: 140, render: (_: unknown, row: OrderRow) => <StateCell row={row} /> },
    { title: 'Data', key: 'date', width: 155, defaultSortOrder: 'descend' as const, sorter: (a: OrderRow, b: OrderRow) => (Date.parse(a.order.created_at) || 0) - (Date.parse(b.order.created_at) || 0), render: (_: unknown, row: OrderRow) => <Tooltip title={`Ostatnia zmiana: ${orderDate(row.order.modified_at)}`}><span className="orders-date-cell">{orderDate(row.order.created_at).split(',').map((part, index) => <span key={index}>{part.trim()}</span>)}</span></Tooltip> },
  ], [labels,tags]);
  // Flexible columns fit the panel; products use the remaining width.
  const layoutColumns = useMemo(() => {
    const widths: Record<string, string> = { number: '11%', customer: '11%', amount: '15%', shipping: '9%', status: '12%', state: '10%', date: '11%' };
    return columns.map(column => ({ ...column, width: widths[column.key] }));
  }, [columns]);
  const skeletonColumns = useMemo(() => layoutColumns.map(({ sorter, defaultSortOrder, ...column }, index) => ({ ...column, render: () => <SkeletonCell column={index} /> })), [layoutColumns]);
  const loadingRows = Array.from({ length: 8 }, (_, index) => ({ key: `skeleton-${index}` }));
  const selection = { selectedRowKeys: selected, onChange: (keys: React.Key[]) => { const next = keys.map(String); setSelected(next); window.dispatchEvent(new CustomEvent('orders:selection', { detail: { keys: next, all: next.length === filteredRows.length && next.length > 0 } })); } };
  function runAction(action:string) {
    const keys=new Set(selected);
    const ids=state.rows.filter(row=>keys.has(keyOf(row))).map(row=>JSON.stringify([row.config.provider,row.config.storeId,String(row.order.id)]));
    if(!ids.length)return;
    const section=action==='change-status'?'statusy':action==='issue-invoices'?'faktury':action;
    const token=crypto.randomUUID();
    sessionStorage.setItem('order-action:'+token,JSON.stringify(ids));
    location.assign((location.pathname.startsWith('/demo/')?'/demo/':'/admin/')+'zamowienia/'+section+'/#'+token);
  }
  const toolbar = <div className="orders-table-toolbar flex min-h-[62px] flex-wrap items-center gap-4 border-b border-[var(--border)] bg-[var(--surface)] p-[var(--list-cell-padding)]" aria-label="Narzędzia tabeli zamówień">
    <Typography.Text type="secondary" className="orders-selection-count whitespace-nowrap">{selected.length} zaznaczonych</Typography.Text>
    <Select className="w-[220px]" aria-label="Akcje" placeholder="Akcje" onChange={runAction} options={[{ value: 'change-status', label: 'Zmień status', disabled:selected.length>100 }, { value: 'issue-invoices', label: 'Wystaw faktury' },{value:'wydruki-i-eksporty',label:'Wydruki i eksporty'},{value:'automatyczne-akcje',label:'Automatyczne akcje'}]} disabled={state.loading || selected.length === 0} />
    {scanner&&<div className="w-52"><Input aria-label="Skaner zamówień" placeholder="Skanuj numer zamówienia" disabled={state.loading} allowClear value={scanCode} onChange={event=>{setScanCode(event.target.value);setScanError('')}} onPressEnter={event=>{
      const code=event.currentTarget.value.trim();
      if(!code)return;
      const matches=state.rows.filter(r=>[String(r.order.id),String(r.order.number??'')].includes(code));
      if(matches.length!==1){setScanError(matches.length?'Numer występuje w kilku sklepach.':'Nie znaleziono zamówienia.');return}
      setScanCode('');setScanError('');window.dispatchEvent(new CustomEvent('orders:open',{detail:matches[0]}));
    }}/>{scanError&&<span role="alert">{scanError}</span>}</div>}
    <Button className="[.wordpress-orders:not([data-allegro-connected])_&]:!hidden" data-orders-sync disabled={state.loading}>Importuj z Allegro</Button>
    <Space className="orders-table-pagination ml-auto items-center whitespace-nowrap max-[760px]:ml-0 max-[760px]:w-full max-[760px]:justify-between max-[760px]:overflow-x-auto" size={token.marginSM}>
      <Typography.Text strong>{filteredRows.length} zamówień</Typography.Text>
      <Typography.Text>Na stronę</Typography.Text>
      <Select className="orders-page-size w-[100px]" aria-label="Liczba zamówień na stronę" value={pageSize} options={[25, 50, 100].map(size => ({ value: size, label: String(size) }))} onChange={nextSize => { setPage(1); setPageSize(nextSize); }} />
      <Pagination current={page} pageSize={pageSize} total={filteredRows.length} showSizeChanger={false} onChange={nextPage => setPage(nextPage)} showLessItems />
    </Space>
  </div>;
  const statusTabs = <div className={`offers-ant-statuses flex gap-1 p-[8px_12px] overflow-x-auto ${offerStatuses}`} role="group" aria-label="Status zamówień">
    {statusFilterItems.map(item => <Button key={item.key} type="text" className={statusFilter === item.key ? 'is-active' : undefined} disabled={state.loading} aria-label={`Pokaż zamówienia: ${item.label} (${statusCounts[item.key]})`} aria-pressed={statusFilter === item.key} onClick={() => changeStatusFilter(item.key)}>
      {item.label}<span className={`offer-count offer-count-${item.key === 'all' || item.key === 'new' ? 'active' : item.key === 'to_ship' ? 'activating' : item.key === 'shipped' ? 'inactive' : 'error'} ${offerCount} ${offerCountColors[item.key === 'all' || item.key === 'new' ? 'active' : item.key === 'to_ship' ? 'activating' : item.key === 'shipped' ? 'inactive' : 'error']}`}>{statusCounts[item.key]}</span>
    </Button>)}
  </div>;
  return <div style={{ '--orders-gap': `${token.marginXXS}px`, '--orders-cell-padding': `${token.paddingSM}px`, '--orders-font': `${token.fontSizeSM}px`, '--orders-selected': token.controlItemBgActive, '--orders-hover': token.controlItemBgHover, '--orders-tab-border': token.colorBorderSecondary, '--orders-tab-active': token.colorPrimary, '--orders-tab-bg': token.colorBgContainer } as React.CSSProperties} className="orders-ant-table [&_.ant-table-thead>tr>th]:h-12" aria-busy={state.loading}>{statusTabs}<OrdersFilters rows={state.rows} value={filters} onChange={changeFilters} loading={state.loading} />{toolbar}{state.loading ? <div className="orders-skeleton-table" role="status" aria-label="Ładowanie zamówień"><Table tableLayout="fixed" columns={skeletonColumns} dataSource={loadingRows} rowKey="key" pagination={false} size="small" scroll={{ x: 960 }} showHeader rowSelection={{ selectedRowKeys: [], getCheckboxProps: () => ({ disabled: true }) }} /></div> : <Table<OrderRow> tableLayout="fixed" rowKey={keyOf} columns={layoutColumns} dataSource={visibleRows} pagination={false} size="small" scroll={{ x: 960 }} locale={{ emptyText: state.rows.length ? 'Brak zamówień spełniających filtry.' : 'Brak zamówień.' }} rowSelection={selection} />}</div>;
}
