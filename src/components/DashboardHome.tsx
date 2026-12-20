import { useEffect, useState } from 'react';
import { Alert, Button, Card, Col, Empty, List, Row, Skeleton, Space, Statistic, Tag, Typography, theme } from 'antd';
import AdminAntProvider from './ui/AdminAntProvider';
import { authenticatedFetch } from '../lib/auth';
import { loadOrderStores, type OrderStore } from '../lib/wordpress';

type Order = Record<string, any>;
type Entry = { order: Order; store: OrderStore; statuses: Record<string, string> };
const metricConfig = [
  ['new', 'Nowe zamówienia', 'Zamówienia czekające na obsługę'],
  ['shipping', 'Do wysłania', 'Opłacone zamówienia w realizacji'],
  ['errors', 'Błędy synchronizacji', 'Sklepy, z których nie pobrano danych'],
] as const;
const statusNames: Record<string, string> = { pending: 'Oczekuje', 'on-hold': 'Wstrzymane', processing: 'W realizacji', completed: 'Zrealizowane', cancelled: 'Anulowane', refunded: 'Zwrócone', failed: 'Nieudane' };
const normalizedStatus = (order: Order) => String(order.status || '').trim().toLowerCase();
const orderDate = (order: Order) => new Date(String(order.modified_at || order.created_at || 0));
const customerName = (order: Order) => [order.billing?.first_name || order.customer?.first_name, order.billing?.last_name || order.customer?.last_name].filter(Boolean).join(' ') || order.email || order.customer?.email || 'Klient';
const formatMoney = (order: Order) => `${new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(order.total || 0))} ${String(order.currency || '')}`.trim();
const statusTone = (status: string) => /(cancel|refund|fail|anul|zwr|błąd|nieud)/.test(status) ? 'error' : /(pending|on-hold|oczek|wstrzym)/.test(status) ? 'warning' : /(processing|realiz|przygot|wysył)/.test(status) ? 'processing' : 'success';

const demoStore: OrderStore = { id: 'demo-store', external_id: 'demo-store', provider: 'woocommerce', name: 'Sklep demonstracyjny', site_url: 'https://demo.sellnexo.local', credentials: { backend_url: '' } };
const demoStatuses = { pending: 'Oczekuje', processing: 'W realizacji', completed: 'Zrealizowane', 'on-hold': 'Wstrzymane', cancelled: 'Anulowane' };
function createDemoEntries(): Entry[] {
  const customers = ['Anna Kowalska', 'Michal Nowak', 'Katarzyna Wisniewska', 'Piotr Zielinski', 'Monika Wojcik', 'Tomasz Kaminski', 'Natalia Lewandowska', 'Pawel Dabrowski', 'Julia Mazur', 'Marcin Krawczyk', 'Oliwia Piotrowska', 'Jakub Grabowski'];
  const statuses = ['processing', 'pending', 'completed', 'processing', 'on-hold', 'completed', 'pending', 'processing', 'completed', 'pending', 'cancelled', 'processing'];
  const totals = [1299, 458.5, 2450, 799, 189, 3499, 679, 1120, 259.99, 899, 320, 1749];
  return customers.map((name, index) => {
    const date = new Date(Date.now() - index * 86400000 - (index % 4) * 3600000);
    const [first_name, last_name] = name.split(' ');
    return { order: { id: `demo-order-${index + 1}`, number: `DEMO-${String(1201 + index).padStart(4, '0')}`, status: statuses[index], total: totals[index], currency: 'PLN', created_at: date.toISOString(), modified_at: date.toISOString(), billing: { first_name, last_name } }, store: demoStore, statuses: demoStatuses };
  });
}

async function fetchOrders(store: OrderStore) {
  const base = String(store.credentials.backend_url).replace(/\/$/, '');
  const path = store.provider === 'allegro' ? '/v1/admin/allegro/orders' : `/v1/admin/${store.provider === 'prestashop' ? 'prestashop' : 'wordpress'}/stores/${encodeURIComponent(store.external_id)}/orders`;
  const response = await authenticatedFetch(`${base}${path}`);
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error || `HTTP ${response.status}`);
  let statuses: Record<string, string> = {};
  if (store.provider === 'prestashop') {
    const statusResponse = await authenticatedFetch(`${base}/v1/admin/prestashop/stores/${encodeURIComponent(store.external_id)}/order-statuses`);
    const statusData = await statusResponse.json().catch(() => null);
    if (statusResponse.ok && Array.isArray(statusData?.statuses)) statuses = Object.fromEntries(statusData.statuses.map((item: any) => [String(item.value).toLowerCase(), String(item.label)]));
  }
  return { store, statuses, orders: Array.isArray(data?.orders) ? data.orders as Order[] : [] };
}

function DashboardHomeContent() {
  const { token } = theme.useToken();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [entries, setEntries] = useState<Entry[]>([]);
  const [failures, setFailures] = useState(0);
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const stores = await loadOrderStores();
        try {
          const response = await authenticatedFetch('/v1/admin/allegro/status');
          const data = await response.json().catch(() => null);
          if (response.ok && data?.connected && data.account?.id) stores.push({ id: `allegro:${data.account.id}`, external_id: String(data.account.id), provider: 'allegro', name: data.account.login || 'Konto Allegro', site_url: 'https://allegro.pl', credentials: { backend_url: location.origin } } as OrderStore);
        } catch { /* Allegro is optional. */ }
        const results = await Promise.allSettled(stores.map(fetchOrders));
        if (!active) return;
        const actualEntries = results.flatMap(result => result.status === 'fulfilled' ? result.value.orders.map(order => ({ order, store: result.value.store, statuses: result.value.statuses })) : []);
        const localPreview = ['localhost', '127.0.0.1'].includes(location.hostname);
        setEntries(localPreview ? [...actualEntries, ...createDemoEntries()] : actualEntries);
        setFailures(results.filter(result => result.status === 'rejected').length);
      } catch (reason) { if (active) setError(reason instanceof Error ? reason.message : 'Nie udało się pobrać danych.'); }
      finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, []);
  const orders = entries.map(entry => entry.order);
  const values = { new: orders.filter(order => ['pending', 'on-hold', '1'].includes(normalizedStatus(order))).length, shipping: orders.filter(order => ['processing', '2', '3'].includes(normalizedStatus(order))).length, errors: failures };
  const recent = [...entries].sort((a, b) => orderDate(b.order).getTime() - orderDate(a.order).getTime()).slice(0, 5);
  return <Space direction="vertical" size={token.paddingLG} style={{ width: '100%' }} data-dashboard-metrics aria-busy={loading}>
    {error && <Alert type="error" showIcon message="Nie udało się pobrać danych pulpitu" description={error} />}
    <Row gutter={[token.marginLG, token.marginLG]}>
      {metricConfig.map(([key, title, detail]) => <Col key={key} xs={24} md={8}>
        <Card data-metric={key} variant="borderless" styles={{ body: { padding: token.paddingLG } }}>
          <Statistic title={title} value={values[key as keyof typeof values]} formatter={loading ? () => <span className="relative inline-block" aria-hidden="true"><span className="invisible">00</span><span className="absolute inset-x-0 inset-y-1 flex items-center"><Skeleton.Input active className="!h-full !min-w-0 !w-full [&_.ant-skeleton-input]:!h-full [&_.ant-skeleton-input]:!min-w-0" block /></span></span> : undefined} valueStyle={{ color: key === 'errors' && values.errors ? token.colorError : token.colorPrimary }} />
          <Typography.Text type="secondary">{detail}</Typography.Text>
          <div style={{ marginTop: token.marginSM }}><Tag color={key === 'errors' && values.errors ? 'error' : loading ? 'processing' : 'success'}>{loading ? 'Pobieranie danych' : key === 'errors' && values.errors ? `${values.errors} sklep wymaga uwagi` : loading ? 'Pobieranie danych' : 'Aktualne dane'}</Tag></div>
        </Card>
      </Col>)}
    </Row>
    <Row className="dashboard-home-orders-row" gutter={[token.marginLG, token.marginLG]} align="stretch">
      <Col xs={24} xl={16}><Card title="Ostatnie zamówienia" extra={<Button type="link" href="/admin/zamowienia/lista">Zobacz wszystkie →</Button>} style={loading ? { minHeight: token.controlHeight * 11 + token.paddingXS } : undefined}>
        {loading ? <List dataSource={[1, 2, 3, 4, 5]} renderItem={item => <List.Item key={item} style={{ minHeight: token.controlHeight + token.paddingLG + token.paddingXXS }}><Skeleton active title={{ width: '34%' }} paragraph={false} /></List.Item>} /> : recent.length ? <List dataSource={recent} renderItem={({ order, store, statuses }) => { const status = normalizedStatus(order); const label = statuses[status] || statusNames[status] || (status ? `Status ${status}` : 'Brak statusu'); return <List.Item actions={[<Typography.Text strong key="total">{formatMoney(order)}</Typography.Text>]}><List.Item.Meta title={<a href={`/admin/zamowienia/lista?order=${encodeURIComponent(String(order.id || order.number || ''))}&store=${encodeURIComponent(store.external_id)}`}>#{order.number || order.id} · {customerName(order)}</a>} description={<Space wrap><Tag>{store.name}</Tag><Tag color={statusTone(`${status} ${label}`)}>{label}</Tag><Typography.Text type="secondary">{orderDate(order).toLocaleString('pl-PL')}</Typography.Text></Space>} /></List.Item>; }} /> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Nowe zamówienia pojawią się tutaj automatycznie." />}
        <Typography.Text type="secondary">Wyświetlamy 5 najnowszych zamówień</Typography.Text>
      </Card></Col>
      <Col xs={24} xl={8}><Card title="Dobre miejsce na start" extra={<Tag color="processing">PIERWSZE KROKI</Tag>}>
        <Typography.Paragraph type="secondary">Poznaj swoją nową przestrzeń do zarządzania sprzedażą.</Typography.Paragraph>
        <List size="small" dataSource={[['Poznaj pulpit', 'Najważniejsze informacje zawsze pod ręką.', 'Jesteś tutaj'], ['Połącz kanały sprzedaży', 'Allegro i Wordpress w jednej przestrzeni.', 'W przygotowaniu'], ['Uprość codzienną pracę', 'Zamówienia, wysyłki i automatyzacje.', 'W przygotowaniu']]} renderItem={([title, description, state]) => <List.Item><List.Item.Meta title={title} description={description} /><Tag color={state === 'Jesteś tutaj' ? 'success' : undefined}>{state}</Tag></List.Item>} />
        <Alert type="info" showIcon message="To podgląd Twojego panelu. Dane pojawią się po uruchomieniu integracji." />
      </Card></Col>
    </Row>
  </Space>;
}

export default function DashboardHome() { return <AdminAntProvider><DashboardHomeContent /></AdminAntProvider>; }
