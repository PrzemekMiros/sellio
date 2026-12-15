import { Button, Col, ConfigProvider, DatePicker, Form, Row, Select, theme } from 'antd';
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
  const filterLabel = (label: string) => <span className="orders-filter-label">{label}</span>;
  const shipping = [...new Set(rows.map(row => String(row.order.shipping_method || '__missing')))].sort((a, b) => a.localeCompare(b, 'pl'));
  const channels = [...new Set(rows.map(channelOf))];
  const names = { allegro: 'Allegro', woocommerce: 'WooCommerce', prestashop: 'PrestaShop' };
  const update = (key: keyof OrderFilters, next: string | undefined) => onChange({ ...value, [key]: next });
  return <ConfigProvider componentSize="middle" theme={{ token: { controlHeight: 42, fontSize: 14 } }}><Form className="orders-filters" layout="vertical" component="div" aria-label="Filtry zamówień" style={{ padding: token.paddingSM, background: token.colorBgContainer, borderBottom: `${token.lineWidth}px ${token.lineType} ${token.colorBorderSecondary}` }}>
    <Row gutter={[token.marginSM, token.marginXS]} align="bottom">
      <Col xs={24} sm={12} lg={4}><Form.Item label={filterLabel('Złożone od')} style={{ marginBottom: 0 }}><DatePicker aria-label="Złożone od" placeholder="dd.mm.rrrr" format="DD.MM.YYYY" value={value.from ? dayjs(value.from) : null} disabled={loading} style={{ width: '100%' }} disabledDate={date => !!value.to && date.isAfter(dayjs(value.to), 'day')} onChange={date => update('from', date?.format('YYYY-MM-DD'))} /></Form.Item></Col>
      <Col xs={24} sm={12} lg={4}><Form.Item label={filterLabel('do')} style={{ marginBottom: 0 }}><DatePicker aria-label="Złożone do" placeholder="dd.mm.rrrr" format="DD.MM.YYYY" value={value.to ? dayjs(value.to) : null} disabled={loading} style={{ width: '100%' }} disabledDate={date => !!value.from && date.isBefore(dayjs(value.from), 'day')} onChange={date => update('to', date?.format('YYYY-MM-DD'))} /></Form.Item></Col>
      <Col xs={24} sm={12} lg={5}><Form.Item label={filterLabel('Wysyłka')} style={{ marginBottom: 0 }}><Select aria-label="Filtr wysyłki" placeholder="Wszystkie" allowClear showSearch optionFilterProp="label" disabled={loading} value={value.shipping} options={shipping.map(item => ({ value: item, label: item === '__missing' ? 'Brak danych o wysyłce' : item }))} onChange={next => update('shipping', next)} /></Form.Item></Col>
      <Col xs={24} sm={12} lg={5}><Form.Item label={filterLabel('Płatność')} style={{ marginBottom: 0 }}><Select aria-label="Filtr płatności" placeholder="Wszystkie" allowClear disabled={loading} value={value.payment} options={[{ value: 'success', label: 'Opłacone' }, { value: 'processing', label: 'Za pobraniem' }, { value: 'warning', label: 'Nieopłacone' }, { value: 'default', label: 'Brak danych' }]} onChange={next => update('payment', next)} /></Form.Item></Col>
      <Col xs={24} sm={12} lg={4}><Form.Item label={filterLabel('Kanał')} style={{ marginBottom: 0 }}><Select aria-label="Filtr kanału" placeholder="Wszystkie" allowClear disabled={loading} value={value.channel} options={channels.map(channel => ({ value: channel, label: names[channel] }))} onChange={next => update('channel', next)} /></Form.Item></Col>
      <Col xs={24} sm={12} lg={2}><Button disabled={loading || !Object.values(value).some(Boolean)} onClick={() => onChange({})}>Wyczyść</Button></Col>
    </Row>
  </Form></ConfigProvider>;
}
