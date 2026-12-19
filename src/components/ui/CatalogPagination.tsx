import { Pagination, type PaginationProps } from 'antd';

/** Shared catalog pagination for marketplace product tables. */
export default function CatalogPagination(props: PaginationProps) {
  return <Pagination {...props} showSizeChanger={false} showLessItems
    className="flex flex-wrap justify-end gap-y-2 [&_.ant-pagination-item_a]:!font-semibold [&_.ant-pagination-item-link]:!rounded-md [&_.ant-pagination-item-link]:!border [&_.ant-pagination-item-link]:!border-[var(--border)]" />;
}
