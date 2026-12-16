import { useEffect, useMemo, useState } from 'react';
import { Button, Pagination, Select, Tag } from 'antd';
import AdminAntProvider from '../ui/AdminAntProvider';
import { ProTable, type ProColumns } from '@ant-design/pro-table';
import { tableSkeletonRowCount } from '../../lib/table-skeleton';

export interface AllegroCatalogRow { id: string; name: string; sku: string; identifier: string; image?: string; status: string; statusKind: 'listed' | 'activating' | 'draft' | 'neutral'; stock: string; price: string; }
interface TableState { rows: AllegroCatalogRow[]; selected: string[]; loading: boolean; busy: boolean; page: number; pageSize: number; total: number; }
const skeletonRows = Array.from({ length: tableSkeletonRowCount() }, (_, index) => ({ id: `loading-${index}` }));
const skeletonClass = 'products-skeleton-shimmer block rounded bg-[var(--border)]';

function SkeletonCell({ column }: { column: number }) {
  // Selection is rendered separately by rowSelection, not included in this index.
  if (column === 0) return <div aria-hidden="true" className="al-catalog-product flex items-center gap-3"><span className={`al-thumb shrink-0 ${skeletonClass}`} /><div className="flex min-w-0 flex-1 flex-col gap-2"><span className={`${skeletonClass} h-3 w-3/4`} /><span className={`${skeletonClass} h-2 w-1/2`} /></div></div>;
  const shape = column === 1 ? 'h-7 w-24 !rounded-full'
    : column === 2 ? 'ml-auto h-3 w-12'
    : column === 3 ? 'ml-auto h-3 w-24'
    : 'ml-auto h-7 w-40 max-w-full';
  return <span aria-hidden="true" className={`${skeletonClass} ${shape}`} />;
}

export default function AllegroCatalogTable() {
  const [state, setState] = useState<TableState>({ rows: [], selected: [], loading: true, busy: false, page: 1, pageSize: 50, total: 0 });
  const loadingRows = state.loading;
  const locked = loadingRows || state.busy;

  useEffect(() => {
    const root = document.querySelector<HTMLElement>('[data-allegro-listing]');
    if (!root) return;
    root.querySelector<HTMLElement>('[data-products]')?.removeAttribute('data-products');
    const update = (event: Event) => setState((event as CustomEvent<TableState>).detail);
    const ready = () => window.dispatchEvent(new CustomEvent('allegro:table-ready'));
    const removeMeasureRow = () => root.querySelectorAll('.ant-table-measure-row').forEach(row => row.remove());
    const observer = new MutationObserver(removeMeasureRow);
    observer.observe(root, { childList: true, subtree: true });
    window.addEventListener('allegro:table-update', update);
    ready();
    const retryReady = window.setTimeout(ready, 0);
    return () => { observer.disconnect(); window.removeEventListener('allegro:table-update', update); window.clearTimeout(retryReady); };
  }, []);

  const columns = useMemo<ProColumns<AllegroCatalogRow>[]>(() => [
    { title: 'Produkt', dataIndex: 'name', key: 'name', width: 420, render: (_, row) => <div className="al-catalog-product flex items-center gap-3"><span className="al-thumb shrink-0">{row.image ? <img src={row.image} alt="" loading="lazy" /> : '◇'}</span><div className="min-w-0"><span className="al-product-title">{row.name}</span>{row.identifier && <small>{row.identifier}</small>}</div></div> },
    { title: 'Status Allegro', dataIndex: 'status', key: 'status', width: 160, render: (_, row) => <Tag color={row.statusKind === 'listed' ? 'success' : row.statusKind === 'draft' ? 'warning' : row.statusKind === 'activating' ? 'processing' : undefined}>{row.status.replace(/^[✓◷]\s*/, '')}</Tag> },
    { title: 'Stan', dataIndex: 'stock', key: 'stock', width: 110, align: 'right' },
    { title: 'Cena', dataIndex: 'price', key: 'price', width: 140, align: 'right', render: value => <span className="sellnexo-table-price">{value}</span> },
    { title: 'Wystaw', key: 'action', width: 190, align: 'right', render: (_, row) => <Button type="primary" aria-label="Formularz wystawiania" disabled={locked} onClick={() => window.dispatchEvent(new CustomEvent('allegro:table-open', { detail: { id: row.id } }))}>Formularz wystawiania »</Button> },
  ], [locked]);

  const dataSource = loadingRows ? skeletonRows.map(row => ({ id: row.id } as AllegroCatalogRow)) : state.rows;
  return <AdminAntProvider>
    <div className="flex flex-wrap items-center gap-3 border-b border-[var(--border)] px-3 py-2 text-[.8rem]">
      <span className="text-[var(--muted)]" role="status">{state.selected.length} zaznaczonych</span>
      <div className="ml-auto flex flex-wrap items-center justify-end gap-3">
        <strong className="whitespace-nowrap">{loadingRows ? '—' : state.total} produktów</strong>
        <label htmlFor="allegro-page-size" className="text-[var(--muted)]">Na stronę</label>
        <Select id="allegro-page-size" aria-label="rozmiar strony" className="!h-9 !w-20" disabled={locked} value={state.pageSize} options={[25,50,100].map(value => ({ value, label: String(value) }))} onChange={size => {
          const field = document.querySelector<HTMLSelectElement>('[data-allegro-listing] [data-page-size]');
          if (field) { field.value = String(size); field.dispatchEvent(new Event('change', { bubbles: true })); }
        }} />
        <Pagination current={state.page} pageSize={state.pageSize} total={state.total} disabled={locked} showSizeChanger={false} showLessItems
          className="flex flex-wrap justify-end gap-y-2 [&_.ant-pagination-item]:!size-10 [&_.ant-pagination-item]:!leading-10 [&_.ant-pagination-item_a]:!font-semibold [&_.ant-pagination-prev]:!size-10 [&_.ant-pagination-next]:!size-10 [&_.ant-pagination-item-link]:!rounded-md [&_.ant-pagination-item-link]:!border [&_.ant-pagination-item-link]:!border-[var(--border)]"
          onChange={page => window.dispatchEvent(new CustomEvent('allegro:table-page', { detail: { page } }))} />
      </div>
    </div>
    <div aria-busy={loadingRows} data-allegro-table className={`al-catalog-table relative pt-px ${loadingRows ? 'min-h-screen' : ''}`}>
    <ProTable<AllegroCatalogRow> components={{ body: { wrapper: (props: any) => <tbody {...props} data-products /> } }} columns={loadingRows ? columns.map((column, index) => ({ ...column, render: () => <SkeletonCell column={index} /> })) : columns} dataSource={dataSource} rowKey="id" search={false} size="small" cardBordered={false} cardProps={{ bodyStyle: { padding: 0 } }} options={false} toolBarRender={false} pagination={false} scroll={{ x: 920 }} locale={{ emptyText: 'Brak produktów spełniających filtry.' }} rowSelection={{ selectedRowKeys: loadingRows ? [] : state.selected, preserveSelectedRowKeys: true, onChange: keys => { const ids = keys.map(String); setState(current => ({ ...current, selected: ids })); window.dispatchEvent(new CustomEvent('allegro:table-selection', { detail: { ids } })); }, renderCell: (_checked, _record, _index, node) => loadingRows ? <span aria-hidden="true" className={`${skeletonClass} mx-auto size-4`} /> : node, getCheckboxProps: row => ({ disabled: locked, 'aria-label': `Zaznacz ${row.name || row.id}` }) }} tableAlertRender={false} onRow={(_, index) => loadingRows ? { ...(((index ?? 99) < 6) ? { 'data-products-skeleton-row': true } : { 'data-products-skeleton-fill-row': true }), 'aria-hidden': true } : {}} />
  </div></AdminAntProvider>;
}
