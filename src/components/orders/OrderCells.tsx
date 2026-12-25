import { useState } from 'react';
import { Avatar, Button, Space, Tag, Tooltip, Typography, theme } from 'antd';
import { CreditCardOutlined, InboxOutlined, FileTextOutlined, UndoOutlined, TruckOutlined } from '@ant-design/icons';

export type OrderConfig = { backendUrl: string; storeId: string; provider: 'woocommerce' | 'prestashop' | 'allegro'; name: string };
export type OrderRow = { order: Record<string, any>; config: OrderConfig; statuses: [string, string][] };
export const openOrder = (row: OrderRow) => window.dispatchEvent(new CustomEvent('orders:open', { detail: row }));
export const orderNumber = (row: OrderRow) => String(row.order.number || row.order.id);
export const orderDate = (value: unknown) => {
  if (!value) return '—';
  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? '—' : parsed.toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' });
};
export function orderPayment(order: Record<string, any>) {
  const method = String(order.payment_method || '');
  if (order.date_paid || order.is_paid === true) return { label: 'Opłacone', color: 'success' };
  if (/pobran|cash.?on.?delivery|^cod$/i.test(method)) return { label: 'Za pobraniem', color: 'processing' };
  if (order.is_paid === false || order.payment_status === 'unpaid' || order.status === 'pending') return { label: 'Nieopłacone', color: 'warning' };
  return { label: 'Brak danych o płatności', color: 'default' };
}
export function orderMoney(order: Record<string, any>) {
  const amount = Number(String(order.total ?? '').replace(/\s/g, '').replace(',', '.'));
  if (order.total == null || order.total === '' || !Number.isFinite(amount)) return '—';
  try { return new Intl.NumberFormat('pl-PL', { style: 'currency', currency: order.currency || 'PLN' }).format(amount); }
  catch { return `${amount.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${order.currency || ''}`; }
}
export function NumberCell({ row }: { row: OrderRow }) {
  const { token } = theme.useToken();
  const source = row.order.source || (row.config.provider === 'allegro' ? 'Allegro' : row.config.name);
  return <Space direction="vertical" size={token.marginXXS}>
    <Button type="link" className="orders-number-link" aria-label={`Otwórz zamówienie ${orderNumber(row)}`} onClick={() => openOrder(row)}>{orderNumber(row)}</Button>
    <Typography.Text copyable={{ text: orderNumber(row), tooltips: ['Kopiuj numer', 'Skopiowano'] }} type="secondary">Kopiuj</Typography.Text>
    <Tag>{source}</Tag>
  </Space>;
}
function ProductThumbnail({ src, size }: { src: string; size: number }) {
  const [failed, setFailed] = useState(false);
  return failed ? null : <Avatar shape="square" size={size} src={src} onError={() => { setFailed(true); return false; }} />;
}
export function ProductsCell({ row }: { row: OrderRow }) {
  const { token } = theme.useToken();
  const items = Array.isArray(row.order.items) ? row.order.items : [];
  const [expanded, setExpanded] = useState(false);
  return <div className="orders-items-cell">
    {!items.length && <Typography.Text type="secondary">Brak danych o produktach</Typography.Text>}
    {(expanded ? items : items.slice(0, 2)).map((item: Record<string, any>, index: number) => {
      const image = typeof item.image === 'string' ? item.image : item.image?.src || item.image?.url || item.image_url;
      const shortage = Number(item.missing_quantity);
      return <div key={item.id || index} className="orders-product-line max-w-full" style={{ gap: token.marginXS }}>
        {typeof image === 'string' && image.trim() && <ProductThumbnail key={image} src={image} size={token.controlHeightSM} />}
        <div className="min-w-0 flex-1"><Typography.Text className="orders-product-title !block !whitespace-normal !break-words [font-weight:var(--list-title-weight)]">{item.quantity ?? 1} × {item.name || 'Produkt'}</Typography.Text>
          {Number.isFinite(shortage) && shortage > 0 && <div><Tag color="error">brak {shortage}</Tag></div>}
        </div>
      </div>;
    })}
    {items.length > 2 && <Button size="small" type="text" style={{ color: token.colorText }} onClick={() => setExpanded(!expanded)}>{expanded ? 'Zwiń produkty' : `+${items.length - 2} ${items.length === 3 ? 'pozycja' : 'pozycji'}`}</Button>}
  </div>;
}
export function AmountCell({ row }: { row: OrderRow }) {
  const payment = orderPayment(row.order);
  return <div className="orders-amount-cell"><Typography.Text strong>{orderMoney(row.order)}</Typography.Text><div><Tag className="!whitespace-normal !break-normal !font-normal" color={payment.color}>{payment.label}</Tag></div><Typography.Text type="secondary" style={{ fontSize: 12, fontWeight: 400 }}>{row.order.payment_method || '—'}</Typography.Text></div>;
}
export function ShippingCell({ row }: { row: OrderRow }) {
  const method = row.order.shipping_method;
  const carrier = row.order.carrier_name || row.order.shipping_carrier;
  return <Space direction="vertical" size="small"><Space size="small"><TruckOutlined /><Typography.Text>{typeof carrier === 'string' ? carrier : method || 'Brak danych o wysyłce'}</Typography.Text></Space>{carrier && method && <Typography.Text type="secondary">{method}</Typography.Text>}</Space>;
}
export function StatusCell({ row }: { row: OrderRow }) {
  const status = String(row.order.status || '');
  const label = row.statuses.find(([value]) => value === status)?.[1] || status || 'Brak statusu';
  const color = /cancel|fail|suspend/i.test(status) ? 'error' : /completed|picked_up/i.test(status) ? 'success' : /processing|ready|on-hold/i.test(status) ? 'warning' : 'processing';
  return <div className="orders-status-cell"><Button type="text" size="small" aria-label={`Szczegóły statusu zamówienia ${orderNumber(row)}`} onClick={() => openOrder(row)}><Tag className="!whitespace-normal !break-normal" color={color}>● {label}</Tag></Button>{row.order.status_note && <Typography.Text type="secondary">{String(row.order.status_note)}</Typography.Text>}</div>;
}
export function StateCell({ row }: { row: OrderRow }) {
  const { token } = theme.useToken();
  const payment = orderPayment(row.order);
  const shipped = !!row.order.shipped_at || (row.config.provider === 'allegro' && ['SENT', 'PICKED_UP'].includes(row.order.status));
  const indicators = [
    { Icon: CreditCardOutlined, text: payment.label, known: payment.color === 'success', color: token.colorSuccess },
    { Icon: InboxOutlined, text: shipped ? 'Wysłano przesyłkę' : 'Brak potwierdzenia wysyłki', known: shipped, color: token.colorInfo },
    { Icon: FileTextOutlined, text: row.order.invoice_number ? `Dokument: ${row.order.invoice_number}` : 'Brak danych o dokumencie', known: !!row.order.invoice_number, color: token.colorInfo },
    { Icon: UndoOutlined, text: row.order.status === 'refunded' || row.order.status === 'RETURNED' ? 'Zamówienie zwrócone' : 'Brak danych o zwrocie', known: row.order.status === 'refunded' || row.order.status === 'RETURNED', color: token.colorWarning },
  ];
  return <Space wrap size={token.marginXXS}>{indicators.map(({ Icon, text, known, color }) => <Tooltip key={text} title={text}><span tabIndex={0} role="img" aria-label={text} className="orders-state-icon" style={{ color: known ? color : token.colorTextTertiary, border: `${token.lineWidth}px ${token.lineType} ${token.colorBorderSecondary}`, borderRadius: token.borderRadiusSM, padding: token.paddingXXS }}><Icon /></span></Tooltip>)}</Space>;
}
