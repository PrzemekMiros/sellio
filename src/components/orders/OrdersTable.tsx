import { useEffect, useMemo, useState } from 'react';
import { Button, Select, Skeleton, Table } from 'antd';
import AdminAntProvider from '../ui/AdminAntProvider';

type OrderConfig = { backendUrl: string; storeId: string; provider: 'woocommerce' | 'prestashop' | 'allegro'; name: string };
type OrderRow = { order: Record<string, any>; config: OrderConfig; statuses: [string, string][] };
type TableState = { rows: OrderRow[]; loading: boolean };
const shimmer = 'orders-skeleton-shimmer';
const platformName = (provider: OrderConfig['provider']) => provider === 'allegro' ? 'Allegro' : provider === 'prestashop' ? 'PrestaShop' : 'WooCommerce';
const date = (value: unknown) => { if (!value) return '-'; const parsed = new Date(String(value)); return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toLocaleString('pl-PL', { dateStyle: 'medium', timeStyle: 'short' }); };
const money = (value: unknown, currency: string) => value === null || value === undefined || value === '' ? '-' : `${value} ${currency}`;

function SkeletonLines({ count = 2 }: { count?: number }) { return <div className="orders-skeleton-stack">{Array.from({ length: count }, (_, index) => <Skeleton.Input key={index} active size="small" className={shimmer} />)}</div>; }
function SkeletonCell({ column }: { column: number }) {
  if (column === 1 || column === 2 || column === 4 || column === 5) return <SkeletonLines />;
  if (column === 6) return <Skeleton.Button active size="small" className={shimmer} />;
  return <Skeleton.Input active size="small" className={shimmer} />;
}

export default function OrdersTable() {
  const [state, setState] = useState<TableState>({ rows: [], loading: true });
  const [selected, setSelected] = useState<string[]>([]);
  useEffect(() => {
    const update = (event: Event) => setState({ rows: (event as CustomEvent<OrderRow[]>).detail || [], loading: false });
    const setLoading = (event: Event) => setState(current => ({ ...current, loading: (event as CustomEvent<boolean>).detail }));
    const syncStatus = (event: Event) => { const { order, config } = (event as CustomEvent<{ order: Record<string, any>; config: OrderConfig }>).detail; setState(current => ({ ...current, rows: current.rows.map(row => row.order === order && row.config.storeId === config.storeId ? { ...row, order: { ...row.order, ...order } } : row) })); };
    const selectAll = () => setSelected(current => { const keys = state.rows.map(row => `${row.config.storeId}:${row.order.id}`); const next = current.length === keys.length ? [] : keys; window.dispatchEvent(new CustomEvent('orders:selection', { detail: { keys: next, all: next.length === keys.length && keys.length > 0 } })); return next; });
    window.addEventListener('orders:table-update', update); window.addEventListener('orders:table-loading', setLoading); window.addEventListener('orders:table-status-sync', syncStatus); window.addEventListener('orders:select-all', selectAll);
    const initial = window as Window & { __ordersTableRows?: OrderRow[]; __ordersTableLoading?: boolean }; (window as Window & { __ordersTableReady?: boolean }).__ordersTableReady = true;
    if (initial.__ordersTableRows || initial.__ordersTableLoading === false) setState({ rows: initial.__ordersTableRows || [], loading: initial.__ordersTableLoading ?? false });
    return () => { window.removeEventListener('orders:table-update', update); window.removeEventListener('orders:table-loading', setLoading); window.removeEventListener('orders:table-status-sync', syncStatus); window.removeEventListener('orders:select-all', selectAll); };
  }, [state.rows]);

  const keyOf = (row: OrderRow) => `${row.config.storeId}:${row.order.id}`;
  const columns = useMemo(() => [
    { title: 'Numer', dataIndex: ['order', 'number'], width: 130, ellipsis: true, render: (_: unknown, row: OrderRow) => <Button type="link" className="!px-0 !font-semibold" style={{ maxWidth: '100%' }} title={String(row.order.number || row.order.id)} aria-label={`Otwórz zamówienie ${row.order.number || row.order.id}`} onClick={() => window.dispatchEvent(new CustomEvent('orders:open', { detail: row }))}><span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{row.order.number || row.order.id}</span></Button> },
    { title: <>Imię i nazwisko<small>źródło</small></>, key: 'customer', width: 250, render: (_: unknown, row: OrderRow) => <div className="orders-customer-cell"><span>{[row.order.billing?.first_name || row.order.customer?.first_name, row.order.billing?.last_name || row.order.customer?.last_name].filter(Boolean).join(' ') || row.order.billing?.company || 'Brak danych klienta'}</span><small>{platformName(row.config.provider)} · {row.config.name}</small></div> },
    { title: 'Przedmioty', key: 'items', width: 300, render: (_: unknown, row: OrderRow) => { const items = Array.isArray(row.order.items) ? row.order.items : []; return <div className="orders-items-cell">{items.length ? items.slice(0, 2).map((item: Record<string, any>) => <strong key={`${item.name}-${item.sku || ''}`}>{item.quantity || 1}× {item.name || 'Produkt'}</strong>) : <small>{items.reduce((sum: number, item: Record<string, any>) => sum + Number(item.quantity || 0), 0)} pozycji</small>}{items.length > 2 && <small>oraz {items.length - 2} więcej</small>}</div>; } },
    { title: 'Kwota', key: 'amount', width: 140, align: 'right' as const, render: (_: unknown, row: OrderRow) => <span className="orders-amount-cell sellnexo-table-price">{money(row.order.total, row.order.currency || '')}</span> },
    { title: <>Informacje dodatkowe<small>status · sposób wysyłki</small></>, key: 'status', width: 220, render: (_: unknown, row: OrderRow) => <div className="orders-status-cell"><Select aria-label={`Status zamówienia ${row.order.number || row.order.id}`} value={row.order.status} disabled={row.config.provider === 'allegro'} options={row.statuses.map(([value, label]) => ({ value, label }))} onChange={status => window.dispatchEvent(new CustomEvent('orders:status-change', { detail: { ...row, status } }))} /><span>{row.order.shipping_method || 'Brak danych o wysyłce'}</span></div> },
    { title: <>Data złożenia<small>ostatnia zmiana</small></>, key: 'date', width: 180, render: (_: unknown, row: OrderRow) => <div className="orders-date-cell"><span>{date(row.order.created_at)}</span><small>{date(row.order.modified_at || row.order.created_at)}</small></div> },
    { title: 'Akcje', key: 'actions', width: 100, render: (_: unknown, row: OrderRow) => <Button type="primary" disabled={row.config.provider === 'allegro'} title={row.config.provider === 'allegro' ? 'Status Allegro zmieniaj w Centrum Sprzedaży Allegro' : undefined} onClick={() => window.dispatchEvent(new CustomEvent('orders:status-save', { detail: row }))}>Zapisz</Button> },
  ], []);
  // The items column absorbs remaining space; fixed-width columns never stretch.
  const layoutColumns = useMemo(() => columns.map(column => column.key === 'items' ? { ...column, width: undefined } : column), [columns]);
  const skeletonColumns = useMemo(() => layoutColumns.map((column, index) => ({ ...column, render: () => <SkeletonCell column={index} /> })), [layoutColumns]);
  const loadingRows = Array.from({ length: 8 }, (_, index) => ({ key: `skeleton-${index}` }));
  const selection = { selectedRowKeys: selected, onChange: (keys: React.Key[]) => { const next = keys.map(String); setSelected(next); window.dispatchEvent(new CustomEvent('orders:selection', { detail: { keys: next, all: next.length === state.rows.length && next.length > 0 } })); } };
  return <AdminAntProvider><div className="orders-ant-table" aria-busy={state.loading}>{state.loading ? <div className="orders-skeleton-table" role="status" aria-label="Ładowanie zamówień"><Table tableLayout="fixed" columns={skeletonColumns} dataSource={loadingRows} rowKey="key" pagination={false} size="small" scroll={{ x: 1180 }} showHeader rowSelection={{ selectedRowKeys: [], getCheckboxProps: () => ({ disabled: true }) }} /></div> : <Table<OrderRow> tableLayout="fixed" rowKey={keyOf} columns={layoutColumns} dataSource={state.rows} pagination={false} size="small" scroll={{ x: 1180 }} locale={{ emptyText: 'Brak zamówień.' }} rowSelection={selection} />}</div></AdminAntProvider>;
}
