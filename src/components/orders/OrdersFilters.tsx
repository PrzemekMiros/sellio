import { Button, DatePicker, Select, theme } from 'antd';
import dayjs from 'dayjs';
import type { OrderRow } from './OrderCells';
import { orderPayment } from './OrderCells';

export type OrderFilters = { from?: string; to?: string; shipping?: string; payment?: string; channel?: string };
export const channelOf = (row: OrderRow) => row.config.provider;
export function matchesOrderFilters(row: OrderRow, filters: OrderFilters) {
  const created = dayjs(row.order.created_at || 'invalid');
  if ((filters.from || filters.to) && !created.isValid()) return false;
  if (filters.from && created.valueOf() < dayjs(filters.from).startOf('day').valueOf()) return false;
  if (filters.to && created.valueOf() > dayjs(filters.to).endOf('day').valueOf()) return false;
  if (filters.shipping && (row.order.shipping_method || '__missing') !== filters.shipping) return false;
  if (filters.payment && orderPayment(row.order).color !== filters.payment) return false;
  return !filters.channel || channelOf(row) === filters.channel;
}

export default function OrdersFilters({ rows, value, onChange, loading }: { rows: OrderRow[]; value: OrderFilters; onChange: (value: OrderFilters) => void; loading: boolean }) {
  const { token } = theme.useToken();
  const shipping = [...new Set(rows.map(row => String(row.order.shipping_method || '__missing')))].sort((a, b) => a.localeCompare(b, 'pl'));
  const channels = [...new Set(rows.map(channelOf))];
  const names = { allegro: 'Allegro', woocommerce: 'WooCommerce', prestashop: 'PrestaShop' };
  const update = (key: keyof OrderFilters, next: string | undefined) => onChange({ ...value, [key]: next });
  return <div className="orders-filters grid grid-cols-1 items-end gap-3 p-3 min-[576px]:grid-cols-2 lg:grid-cols-[4fr_4fr_5fr_5fr_4fr_2fr]" aria-label="Filtry zamówień" style={{ background: token.colorBgContainer, borderBottom: `${token.lineWidth}px ${token.lineType} ${token.colorBorderSecondary}` }}>
      <DatePicker data-filter-selected={!!value.from} aria-label="Złożone od" placeholder="Złożone od" format="DD.MM.YYYY" value={value.from ? dayjs(value.from) : null} disabled={loading} className="w-full min-w-0" disabledDate={date => !!value.to && date.isAfter(dayjs(value.to), 'day')} onChange={date => update('from', date?.format('YYYY-MM-DD'))} />
      <DatePicker data-filter-selected={!!value.to} aria-label="Złożone do" placeholder="Złożone do" format="DD.MM.YYYY" value={value.to ? dayjs(value.to) : null} disabled={loading} className="w-full min-w-0" disabledDate={date => !!value.from && date.isBefore(dayjs(value.from), 'day')} onChange={date => update('to', date?.format('YYYY-MM-DD'))} />
      <Select className="w-full min-w-0" data-filter-selected={!!value.shipping} aria-label="Filtr wysyłki" placeholder="Wysyłka: wszystkie" allowClear showSearch optionFilterProp="label" disabled={loading} value={value.shipping} options={shipping.map(item => ({ value: item, label: item === '__missing' ? 'Brak danych o wysyłce' : item }))} onChange={next => update('shipping', next)} />
      <Select className="w-full min-w-0" data-filter-selected={!!value.payment} aria-label="Filtr płatności" placeholder="Płatność: wszystkie" allowClear disabled={loading} value={value.payment} options={[{ value: 'success', label: 'Opłacone' }, { value: 'processing', label: 'Za pobraniem' }, { value: 'warning', label: 'Nieopłacone' }, { value: 'default', label: 'Brak danych' }]} onChange={next => update('payment', next)} />
      <Select className="w-full min-w-0" data-filter-selected={!!value.channel} aria-label="Filtr kanału" placeholder="Kanał: wszystkie" allowClear disabled={loading} value={value.channel} options={channels.map(channel => ({ value: channel, label: names[channel] }))} onChange={next => update('channel', next)} />
      <Button disabled={loading || !Object.values(value).some(Boolean)} onClick={() => onChange({})}>Wyczyść</Button>
  </div>;
}
