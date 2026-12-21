import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Collapse, Skeleton, Tag, Typography } from 'antd';
import { authenticatedFetch } from '../../lib/auth';
import type { MessageCommerceContext as Context, ConversationProduct } from '../../lib/message-commerce-context';

const statuses: Record<string, string> = { NEW: 'Nowe', PROCESSING: 'W realizacji', READY_FOR_SHIPMENT: 'Gotowe do wysyłki', SENT: 'Wysłane', PICKED_UP: 'Odebrane', CANCELLED: 'Anulowane', NOT_STARTED: 'Oczekuje na realizację', IN_PROGRESS: 'W realizacji', FULFILLED: 'Zrealizowane', RETURNED: 'Zwrócone', SUSPENDED: 'Wstrzymane' };
const date = (value?: string) => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleDateString('pl-PL', { timeZone: 'Europe/Warsaw' }) : '';

export default function MessageCommerceContext({ marketplace, threadId, conversationOffset = 0, demo }: { marketplace: 'allegro' | 'ebay'; threadId: string; conversationOffset?: number; demo: boolean }) {
  const [data, setData] = useState<Context | null>(null);
  const [busy, setBusy] = useState(true), [error, setError] = useState('');
  const controller = useRef<AbortController | null>(null);
  async function load(offset = 0) {
    controller.current?.abort();
    const request = new AbortController(); controller.current = request;
    setBusy(true); setError('');
    try {
      if (demo) {
        setData({ products: [], orders: [{ id: 'DEMO-1042', related: marketplace === 'allegro', status: 'SENT', total: '149.00', currency: 'PLN', products: [{ id: 'demo-product', name: 'Przykładowy produkt', sku: 'DEMO-01', quantity: 1 }] }], nextOffset: null, warnings: [], scope: 'Dane demonstracyjne — przykładowe zamówienie i produkt.' });
        return;
      }
      const query = new URLSearchParams({ threadId, conversationOffset: String(conversationOffset), offset: String(offset) });
      const response = await authenticatedFetch(`/v1/admin/${marketplace}/messaging-context?${query}`, { signal: AbortSignal.any([request.signal, AbortSignal.timeout(90000)]) });
      const next = await response.json();
      if (!response.ok) throw new Error(next?.error || 'Nie udało się pobrać danych.');
      if (!Array.isArray(next.orders) || !Array.isArray(next.products) || !Array.isArray(next.warnings) || typeof next.scope !== 'string'
        || (next.nextOffset !== null && (!Number.isSafeInteger(next.nextOffset) || next.nextOffset <= offset))) throw new Error('Nieprawidłowe dane zamówień.');
      if (request.signal.aborted) return;
      setData(previous => offset && previous ? { ...next, products: previous.products,
        orders: [...new Map([...previous.orders, ...next.orders].map(order => [order.id, order])).values()] } : next);
    } catch (e) { if (!request.signal.aborted) setError(e instanceof Error ? e.message : 'Nie udało się pobrać danych.'); }
    finally { if (!request.signal.aborted) setBusy(false); }
  }
  useEffect(() => { void load(); return () => controller.current?.abort(); }, [marketplace, threadId, conversationOffset, demo]);
  function product(item: ConversationProduct, index: number) {
    return <div key={`${item.id}:${index}`} style={{ display: 'flex', gap: 8, minWidth: 0, marginTop: 8 }}>
      {item.imageUrl && <img src={item.imageUrl} alt="" width={44} height={44} loading="lazy" style={{ objectFit: 'contain', flexShrink: 0 }} />}
      <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
        {item.url ? <a href={item.url} target="_blank" rel="noopener noreferrer">{item.name}</a> : <Typography.Text>{item.name}</Typography.Text>}
        <div><Typography.Text type="secondary">{item.quantity !== undefined ? `${item.quantity} szt.` : ''}{item.sku ? ` · SKU: ${item.sku}` : ''}{!item.quantity && !item.sku ? `ID: ${item.id}` : ''}</Typography.Text></div>
      </div>
    </div>;
  }
  return <section aria-label="Zamówienia i produkty rozmówcy" className="am-commerce-context" style={{ minWidth: 0 }}>
    <Collapse size="small" className="!overflow-hidden !rounded-lg !border !border-solid !border-[var(--border)] [&_.ant-collapse-header]:!rounded-none [&_.ant-collapse-header]:!bg-[var(--surface)] [&_.ant-collapse-header]:!px-3 [&_.ant-collapse-header]:!py-3 [&_.ant-collapse-content]:!bg-[var(--surface)] [&_.ant-collapse-content]:!border-[var(--border)] [&_.ant-collapse-content-box]:!p-3" defaultActiveKey={[]} items={[{ key: 'context', label: 'Zamówienia i produkty', children:
      <div style={{ maxHeight: 280, overflow: 'auto', overflowWrap: 'anywhere' }}>
        {busy && !data && <Skeleton active title={false} paragraph={{ rows: 2 }} />}
        {error && <Alert type="error" showIcon message={error} action={<Button htmlType="button" size="small" onClick={() => void load()}>Ponów</Button>} />}
        {data && <>
          <Typography.Paragraph type="secondary" style={{ fontSize: 12, marginBottom: 8 }}>{data.scope}</Typography.Paragraph>
          {data.products.length > 0 && <div>{marketplace !== 'ebay' && <Typography.Text strong>Produkty z rozmowy</Typography.Text>}{data.products.map(product)}</div>}
          {data.orders.map(order => <div key={order.id} style={{ borderTop: '1px solid var(--border)', paddingTop: 8, marginTop: 12 }}>
            <Typography.Text strong>Zamówienie {order.id}</Typography.Text>
            <div style={{ marginTop: 4 }}>{order.related && <Tag color="blue">Z rozmowy</Tag>}{order.status && <Tag>{statuses[order.status] || order.status}</Tag>}<Typography.Text type="secondary">{date(order.createdAt)}</Typography.Text></div>
            {order.total && <Typography.Text>Wartość: {order.total} {order.currency}</Typography.Text>}
            {order.products.map(product)}
          </div>)}
          {!data.orders.length && !data.warnings.length && <Typography.Paragraph type="secondary">{data.nextOffset !== null ? 'Nie znaleziono zamówień rozmówcy w sprawdzonej części listy.' : 'Brak zamówień rozmówcy w sprawdzonym zakresie.'}</Typography.Paragraph>}
          {data.warnings.map((warning, index) => <Alert key={index} type="warning" showIcon message={warning} style={{ marginTop: 8 }} />)}
          {data.warnings.length > 0 && <Button htmlType="button" size="small" disabled={busy} onClick={() => void load()}>Ponów pobieranie danych</Button>}
          {data.nextOffset !== null && <Button htmlType="button" size="small" loading={busy} onClick={() => void load(data.nextOffset!)} style={{ marginTop: 8 }}>{marketplace === 'ebay' ? 'Przeszukaj kolejne zamówienia' : 'Wczytaj kolejne zamówienia'}</Button>}
        </>}
      </div> }]} />
  </section>;
}
