import { Button, Select } from 'antd';
import { LeftOutlined, RightOutlined } from '@ant-design/icons';
import CurrentPage from './CurrentPage';
import { listPaginationLayout } from './ListToolbar';

type Props = {
  id: string;
  total: number | string;
  unit: 'produktów' | 'ofert';
  page: number;
  pageSize: number;
  sizes: number[];
  disabled: boolean;
  hasNext: boolean;
  onPage: (page: number) => void;
  onSize: (size: number) => void;
};

export default function ListPagination({ id, total, unit, page, pageSize, sizes, disabled, hasNext, onPage, onSize }: Props) {
  return <nav className={'offers-ant-pagination ' + listPaginationLayout} aria-label={'Strony ' + unit}>
    <strong className="whitespace-nowrap">{total} {unit}</strong>
    <label className="text-[var(--muted)]" htmlFor={id}>Na stronę</label>
    <Select className="!w-20 shrink-0" data-filter-selected="false" id={id} aria-label={unit === 'ofert' ? 'Na stronę' : 'rozmiar strony'}
      disabled={disabled} value={pageSize} options={sizes.map(value => ({ value, label: String(value) }))} onChange={onSize} />
    <div className="flex shrink-0 items-center gap-2">
      <Button className="w-[42px]" aria-label="Poprzednia strona" disabled={disabled || page <= 1} onClick={() => onPage(page - 1)} icon={<LeftOutlined className="text-xs" />} />
      <CurrentPage page={page} />
      <Button className="w-[42px]" aria-label="Następna strona" disabled={disabled || !hasNext} onClick={() => onPage(page + 1)} icon={<RightOutlined className="text-xs" />} />
    </div>
  </nav>;
}
