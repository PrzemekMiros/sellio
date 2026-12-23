import { Table, type TableProps } from 'antd';
import { offerTable } from '../allegro/offer-layout';
import { tableHeaderRow } from './table-layout';
import { tableSkeleton } from './table-skeleton';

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

type Props<T extends object> = Required<Pick<TableProps<T>, 'columns' | 'dataSource' | 'rowSelection'>> & {
  loading: boolean;
};

export default function MarketplaceOffersTable<T extends object>({ loading, columns, dataSource, rowSelection }: Props<T>) {
  const layout = {
    onHeaderRow: tableHeaderRow, tableLayout: 'fixed', className: offerTable,
    rowKey: 'id', size: 'small', pagination: false, 'aria-busy': loading,
  } as const;

  return <div data-offers-table aria-busy={loading} className="box-border">
    {loading ? <Table {...layout} dataSource={skeletonRows}
      columns={columns.map(({ title, width, align, className }, index) => ({
        title: typeof title === 'function' ? undefined : title, width, align, className,
        render: () => <SkeletonCell column={index} />,
      }))}
      onRow={(_, index) => ({
        ...((index ?? 0) < 6 ? { 'data-offers-skeleton-row': true } : { 'data-offers-skeleton-fill-row': true }),
        'aria-hidden': true,
      })}
      rowSelection={{
        selectedRowKeys: [], getCheckboxProps: () => ({ disabled: true }),
        renderCell: () => <span className={skeletonBar + ' offers-skeleton-checkbox mx-auto size-4'} />,
      }}
    /> : <Table<T> {...layout} columns={columns} dataSource={dataSource} rowSelection={rowSelection}
      locale={{ emptyText: 'Brak ofert spełniających filtry.' }} />}
  </div>;
}
