import { createRoot } from 'react-dom/client';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Alert, Button, Card, Col, ConfigProvider, Descriptions, Empty, Flex, Form, Modal, Row, Select, Table, Tag, Typography, theme } from 'antd';
import AdminAntProvider from '../ui/AdminAntProvider';
import { orderDetails } from '../../lib/order-details-store';
import { orderDate, orderPayment } from './OrderCells';
import './order-details.css';

const value = (input: unknown) => input == null || input === '' ? '—' : String(input);
const money = (input: unknown, currency: string) => input == null || input === '' ? '—' : `${input} ${currency}`;
const address = (input?: Record<string, any>) => input ? [
  [input.first_name, input.last_name].filter(Boolean).join(' '), input.company, input.address_1, input.address_2,
  [input.postcode, input.city].filter(Boolean).join(' '), input.state, input.country,
].filter(Boolean).join('\n') || 'Brak danych adresowych.' : 'Brak danych adresowych.';

export function mountOrderDetails(container: HTMLElement) {
  createRoot(container).render(<OrderDetails />);
}

export default function OrderDetails() {
  return <AdminAntProvider><OrderDetailsContent /></AdminAntProvider>;
}

function OrderDetailsContent() {
  const state = useSyncExternalStore(orderDetails.subscribe, orderDetails.snapshot, orderDetails.serverSnapshot);
  const { token } = theme.useToken();
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  useLayoutEffect(() => { if (!saving && notice) closeButton.current?.focus(); }, [saving, notice]);
  const detail = state.details;
  const identity = detail ? `${detail.config.provider}:${detail.config.storeId}:${detail.order.id}` : '';
  useEffect(() => { setStatus(String(detail?.order.status || '')); setNotice(null); }, [identity, state.open]);
  useEffect(() => { setStatus(String(detail?.order.status || '')); }, [detail?.order.status]);
  if (!detail) return null;
  const { order, config, statuses } = detail;
  const currency = order.currency || '';
  const editable = config.provider !== 'allegro';
  const options = statuses.map(([value, label]) => ({ value, label }));
  if (status && !options.some(option => option.value === status)) options.push({ value: status, label: `Status ze sklepu: ${status}` });
  const payment = orderPayment(order);
  const items = (Array.isArray(order.items) ? order.items : []).map((item, index) => ({ ...item, key: index }));
  const save = async () => {
    if (saving || !editable || !status || status === order.status) return;
    setSaving(true); setNotice(null);
    try { setNotice({ type: 'success', text: await detail.onSave(status) }); }
    catch (error) { setNotice({ type: 'error', text: error instanceof Error ? error.message : 'Nie udało się zapisać statusu.' }); }
    finally { setSaving(false); }
  };
  const close = () => { if (!saving) orderDetails.close(); };
  return <ConfigProvider componentSize="middle" theme={{ components: {
    Descriptions: {
      colorSplit: 'var(--border)',
      labelBg: 'var(--list-header)',
      labelColor: 'var(--muted)',
      contentColor: 'var(--text)',
    },
    Card: { headerBg: 'var(--list-header)' },
    Tag: { defaultBg: 'var(--list-header)' },
  } }}><Modal open={state.open} onCancel={close} keyboard={!saving} maskClosable={!saving}
    closable={!saving} width="calc(100% - 32px)" className="order-details-ant" rootClassName="order-details-root"
    classNames={{
      content: 'flex flex-col max-h-[calc(100dvh-32px)] max-[760px]:max-h-[calc(100dvh-16px)] max-[760px]:!p-4',
      body: 'overflow-auto min-h-0 py-4',
      header: 'shrink-0 pr-8',
      footer: 'shrink-0 pt-4 !text-left',
    }}
    title={<Flex vertical gap={token.marginXXS}><Typography.Text type="secondary">Szczegóły zamówienia · {config.name}</Typography.Text><span>Zamówienie #{order.number || order.id}</span></Flex>}
    footer={<Flex vertical gap={token.marginSM}>
      {notice && <Alert showIcon type={notice.type} message={notice.text} data-order-feedback role="status" />}
      {!editable && <Alert showIcon type="info" message="Status zamówienia Allegro zmieniaj w Centrum Sprzedaży Allegro." />}
      <Form layout="vertical" onFinish={save} className="order-details-status-form">
        <Flex gap={token.marginSM} align="end" wrap>
          <Form.Item label="Status zamówienia" htmlFor="order-detail-status" style={{ marginBottom: 0, flex: '1 1 220px' }}>
            <Select id="order-detail-status" aria-label="Status zamówienia" value={status} options={options} onChange={setStatus}
              disabled={saving || !editable} style={{ width: '100%' }} />
          </Form.Item>
          <Button ref={closeButton} onClick={close} disabled={saving}>Zamknij</Button>
          {editable && <Button type="primary" htmlType="submit" loading={saving} disabled={!status || status === order.status} data-order-save>Zapisz status</Button>}
        </Flex>
      </Form>
    </Flex>}>
    <Flex vertical gap={token.marginLG} data-order-dialog>
      <Descriptions bordered size="small" column={{ xs: 1, sm: 2, lg: 3 }} items={[
        { key: 'created', label: 'Data zamówienia', children: orderDate(order.created_at) },
        { key: 'status', label: 'Status', children: <Tag color={/cancel|fail|suspend/i.test(order.status || '') ? 'error' : /completed|picked_up/i.test(order.status || '') ? 'success' : /processing|ready|on-hold/i.test(order.status || '') ? 'warning' : 'processing'}>{statuses.find(([key]) => key === order.status)?.[1] || value(order.status)}</Tag> },
        { key: 'payment', label: 'Metoda płatności', children: <Flex vertical align="start" gap={token.marginXXS}><span>{value(order.payment_method)}</span><Tag color={payment.color}>{payment.label}</Tag></Flex> },
        { key: 'paid', label: 'Data opłacenia', children: orderDate(order.date_paid) },
        { key: 'shipping', label: 'Sposób dostawy', children: value(order.shipping_method) },
        { key: 'modified', label: 'Ostatnia zmiana', children: orderDate(order.modified_at) },
      ]} />
      <Row gutter={[token.margin, token.margin]}>
        <Col xs={24} md={12}><Card size="small" title="Dane klienta i rozliczeniowe" style={{ height: '100%' }}>
          <Typography.Paragraph className="order-details-address" data-order-billing>{address(order.billing)}</Typography.Paragraph>
          <Flex vertical gap={token.marginXXS} data-order-contact><Typography.Text>E-mail: {value(order.email || order.customer?.email)}</Typography.Text><Typography.Text>Telefon: {value(order.phone || order.customer?.phone || order.shipping?.phone)}</Typography.Text></Flex>
        </Card></Col>
        <Col xs={24} md={12}><Card size="small" title="Adres dostawy" style={{ height: '100%' }}>
          <Typography.Paragraph className="order-details-address" data-order-shipping>{address(order.shipping)}</Typography.Paragraph>
        </Card></Col>
      </Row>
      <section aria-labelledby="order-items-heading">
        <Typography.Title level={5} id="order-items-heading">Pozycje zamówienia</Typography.Title>
        <Table size="small" pagination={false} dataSource={items} scroll={{ x: 660 }}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Brak przesłanych pozycji zamówienia." /> }}
          columns={[
            { title: 'Produkt', dataIndex: 'name', render: value, width: 240 },
            { title: 'SKU', dataIndex: 'sku', render: value },
            { title: 'Wariant', dataIndex: 'variation_attributes', render: attributes => attributes && typeof attributes === 'object' ? Object.entries(attributes).map(([key, val]) => `${key}: ${val}`).join(', ') || '—' : '—' },
            { title: 'Ilość', dataIndex: 'quantity', align: 'right', render: value },
            { title: 'Wartość netto', dataIndex: 'total', align: 'right', render: val => money(val, currency) },
            { title: 'Podatek', dataIndex: 'total_tax', align: 'right', render: val => money(val, currency) },
          ]} />
      </section>
      <Descriptions bordered size="small" column={{ xs: 1, sm: 2, lg: 4 }} items={[
        { key: 'discount', label: 'Rabat netto', children: money(order.discount_total, currency) },
        { key: 'shipping', label: 'Dostawa netto', children: money(order.shipping_total, currency) },
        { key: 'tax', label: 'Podatek', children: money(order.total_tax, currency) },
        { key: 'total', label: 'Razem brutto', children: <Typography.Text strong>{money(order.total, currency)}</Typography.Text> },
      ]} />
    </Flex>
  </Modal></ConfigProvider>;
}
