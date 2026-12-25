import IntegrationProductSync from './IntegrationProductSync';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Descriptions, Form, Input, InputNumber, Modal, Popconfirm, Progress, Result, Select, Space, Spin, Switch, Table, Tag, Typography, Upload } from 'antd';
import type { TableColumnsType } from 'antd';
import { DeleteOutlined, LoadingOutlined, PlayCircleOutlined, ReloadOutlined, StopOutlined, UploadOutlined } from '@ant-design/icons';
import AdminAntProvider from './ui/AdminAntProvider';
import { authenticatedFetch, databaseFetch } from '../lib/auth';
import { parseProductCSV, readCSVTable, suggestCSVMapping, type CSVFormat, type CSVMapping, type CSVProduct, type CSVResult, type CSVRow } from '../lib/csv-products';

type Kind = 'woocommerce' | 'prestashop' | 'fakturownia' | 'subiekt' | 'csv' | 'allegro' | 'ebay';
type OpenDetail = { kind: Kind; externalId?: string };
type StoreValues = { backend_url?: string; name: string; site_url: string; catalog_url?: string; catalog_token?: string };

const providerName: Record<Kind, string> = { woocommerce: 'WooCommerce', prestashop: 'PrestaShop', fakturownia: 'Fakturownia', subiekt: 'Subiekt GT', csv: 'Produkty bez sklepu', allegro: 'Allegro', ebay: 'eBay' };

function readError(data: any, fallback: string) { return data?.error || fallback; }
async function jsonRequest(path: string, init?: RequestInit) {
  const response = await authenticatedFetch(path, init);
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(readError(data, 'Nie udało się wykonać operacji.'));
  return data;
}

function StoreDialog({ kind, externalId, open, onClose }: { kind: 'woocommerce' | 'prestashop'; externalId?: string; open: boolean; onClose: () => void }) {
  const [form] = Form.useForm<StoreValues>();
  const [busy, setBusy] = useState(false);
  const [storeId, setStoreId] = useState('');
  const [credentials, setCredentials] = useState<{ api?: string; id?: string; token?: string }>();
  const [feedback, setFeedback] = useState('');
  const [status, setStatus] = useState('Nie skonfigurowano');
  const backend = () => String(form.getFieldValue('backend_url') || location.origin).replace(/\/$/, '');

  useEffect(() => {
    if (!open) return;
    form.resetFields(); setStoreId(''); setCredentials(undefined); setFeedback(''); setStatus('Nie skonfigurowano');
    form.setFieldValue('backend_url', location.origin);
    if (!externalId) return;
    let active = true;
    setStatus('Wczytywanie połączenia…');
    void databaseFetch(`stores?provider=eq.${kind === 'woocommerce' ? 'woocommerce' : 'prestashop'}&external_id=eq.${encodeURIComponent(externalId)}&select=external_id,name,site_url,credentials`).then(async response => {
      const stores = await response.json();
      const store = stores?.[0];
      if (!active || !store) return;
      setStoreId(store.external_id); setStatus(`Skonfigurowano: ${store.name}`);
      form.setFieldsValue({ backend_url: store.credentials?.backend_url || location.origin, name: store.name, site_url: store.site_url, catalog_url: store.credentials?.catalog_url });
    }).catch(error => { if (active) { setStatus('Błąd odczytu połączenia'); setFeedback(error instanceof Error ? error.message : 'Nie udało się odczytać połączenia.'); } });
    return () => { active = false; };
  }, [open, externalId, kind]);

  const submit = async (values: StoreValues) => {
    setBusy(true); setFeedback('Tworzę połączenie…'); setCredentials(undefined);
    try {
      const payload = kind === 'woocommerce'
        ? { name: values.name.trim(), site_url: values.site_url.trim(), catalog_url: values.site_url.trim(), catalog_token: values.catalog_token?.trim() }
        : { name: values.name.trim(), site_url: values.site_url.trim().replace(/\/$/, ''), catalog_url: values.catalog_url?.trim(), catalog_token: values.catalog_token?.trim() };
      const data = await jsonRequest(`${backend()}/v1/admin/${kind === 'woocommerce' ? 'wordpress' : 'prestashop'}/stores`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      setStoreId(data.store_id); setCredentials({ api: backend(), id: data.store_id, token: data.api_token }); setStatus(kind === 'woocommerce' ? 'Oczekuje na weryfikację w WordPress' : 'Połączono');
      setFeedback(`Połączenie utworzone. Skopiuj token API do ${kind === 'woocommerce' ? 'wtyczki' : 'modułu'}. Import produktów uruchom osobno w zakładce Import/Eksport.`);
      form.setFieldValue('catalog_token', ''); window.dispatchEvent(new CustomEvent('sellio:integrations-changed'));
    } catch (error) { setStatus('Błąd konfiguracji'); setFeedback(error instanceof Error ? error.message : 'Nie udało się utworzyć połączenia.'); }
    finally { setBusy(false); }
  };
  const remove = async () => {
    if (!storeId) return;
    setBusy(true); setFeedback('Usuwam połączenie…');
    try { await jsonRequest(`${backend()}/v1/admin/${kind === 'woocommerce' ? 'wordpress' : 'prestashop'}/stores/${encodeURIComponent(storeId)}`, { method: 'DELETE' }); setStoreId(''); setCredentials(undefined); setStatus('Nie skonfigurowano'); setFeedback('Połączenie zostało usunięte.'); window.dispatchEvent(new CustomEvent('sellio:integrations-changed')); }
    catch (error) { setFeedback(error instanceof Error ? error.message : 'Nie udało się usunąć połączenia.'); }
    finally { setBusy(false); }
  };
  const defaultBackend = typeof window === 'undefined' ? '' : window.location.origin;
  return <Modal classNames={{ content: 'flex max-h-[calc(100dvh-2rem)] flex-col', header: 'shrink-0', body: 'min-h-0 overflow-y-auto', footer: 'shrink-0' }} open={open} onCancel={() => !busy && onClose()} closable={!busy} maskClosable={!busy} destroyOnHidden
    title={`${storeId ? 'Konfiguracja' : 'Połącz'} ${providerName[kind]}`} width={720} centered
    footer={<div className="flex flex-wrap items-center justify-between gap-3">
      {storeId ? <Popconfirm title="Usunąć połączenie?" description="Usunięcie ostatniego powiązania usuwa lokalny katalog, zamówienia i stan pakowania tego sklepu. Dane w sklepie pozostają bez zmian." okText="Usuń" cancelText="Anuluj" onConfirm={remove}><Button danger icon={<DeleteOutlined />} disabled={busy}>Usuń połączenie</Button></Popconfirm> : <span />}
      <Space wrap><Button onClick={onClose} disabled={busy}>Anuluj</Button><Button type="primary" onClick={() => form.submit()} loading={busy}>{storeId ? 'Zapisz zmiany' : 'Utwórz połączenie'}</Button></Space>
    </div>}>
    <div id={kind === 'woocommerce' ? 'wordpress-setup' : 'prestashop-setup'} className="flex min-w-0 flex-col gap-4">
      <Typography.Text type="secondary">{kind === 'woocommerce' ? 'Utwórz bezpieczne dane dostępowe dla wtyczki Sellio Connector.' : 'W module Allsellio Connector wygeneruj token katalogu i skopiuj adres endpointu.'}</Typography.Text>
      <div><Tag color={status.startsWith('Błąd') ? 'error' : storeId ? 'success' : 'default'}>{status}</Tag></div>
      {open && <IntegrationProductSync endpoint={storeId ? `/v1/admin/${kind === 'woocommerce' ? 'wordpress' : 'prestashop'}/stores/${storeId}/product-sync` : undefined} />}
      <Form form={form} layout="vertical" onFinish={submit} disabled={busy} initialValues={{ backend_url: defaultBackend }}>
        <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
          <Form.Item label="Nazwa sklepu" name="name" rules={[{ required: true }]}><Input name="name" placeholder={`Mój sklep ${providerName[kind]}`} /></Form.Item>
          <Form.Item label={`Adres sklepu ${kind === 'woocommerce' ? 'WordPress' : 'PrestaShop'}`} name="site_url" rules={[{ required: true }, { type: 'url' }]}><Input name="site_url" placeholder="https://sklep.pl" /></Form.Item>
        </div>
        {kind === 'prestashop' && <Form.Item label="Endpoint modułu" name="catalog_url" rules={[{ required: true }, { type: 'url' }]}><Input name="catalog_url" placeholder="https://sklep.pl/module/allsellioconnector/api" /></Form.Item>}
        <Form.Item label="Token katalogu" name="catalog_token" extra={storeId ? 'Pozostaw puste, aby zachować zapisany token.' : undefined} rules={[{ required: !storeId }]}><Input.Password name="catalog_token" autoComplete="off" placeholder={storeId ? 'Wpisz nowy token, aby go zmienić' : 'Wklej token z modułu'} /></Form.Item>
        <details><summary className="mb-3 cursor-pointer">Ustawienia zaawansowane</summary><Form.Item label="Adres API Sellnexo" name="backend_url" rules={[{ required: true }, { type: 'url' }]}><Input name="backend_url" /></Form.Item></details>
      </Form>
      {credentials && <><Typography.Title level={5}>Dane do wklejenia w module</Typography.Title><Descriptions size="small" layout="vertical" column={1} items={[{ key: 'api', label: 'API', children: <span className="break-all">{credentials.api}</span> }, { key: 'id', label: 'ID sklepu', children: credentials.id }, { key: 'token', label: 'Token API', children: <span className="break-all">{credentials.token}</span> }]} /><Button onClick={() => navigator.clipboard.writeText(`API: ${credentials.api}\nID sklepu: ${credentials.id}\nToken API: ${credentials.token}`)}>Skopiuj dane</Button></>}
      {feedback && <Alert className="integration-feedback" message={feedback} type={status.startsWith('Błąd') ? 'error' : 'info'} showIcon />}
    </div>
  </Modal>;
}

function FakturowniaDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [form] = Form.useForm(); const [busy, setBusy] = useState(false); const [feedback, setFeedback] = useState('');
  const submit = async (values: any) => { setBusy(true); setFeedback('Łączę z API Fakturowni…'); try { const data = await jsonRequest('/v1/admin/fakturownia/connection', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values) }); setFeedback(`Połączono konto ${data.account}. Token API został bezpiecznie zapisany na serwerze.`); form.setFieldValue('api_token', ''); window.dispatchEvent(new CustomEvent('sellio:integrations-changed')); } catch (error) { setFeedback(error instanceof Error ? error.message : 'Nie udało się połączyć z Fakturownią.'); } finally { setBusy(false); } };
  return <Modal open={open} onCancel={onClose} footer={null} destroyOnHidden title="Połącz Fakturownię"><Form form={form} layout="vertical" onFinish={submit} initialValues={{ name: 'Fakturownia' }}><Form.Item label="Nazwa połączenia" name="name" rules={[{ required: true }]}><Input /></Form.Item><Form.Item label="Adres konta Fakturowni" name="account_url" rules={[{ required: true }, { type: 'url' }]}><Input /></Form.Item><Form.Item label="Kod autoryzacyjny API" name="api_token" rules={[{ required: true }]}><Input.Password /></Form.Item><Button type="primary" htmlType="submit" loading={busy}>Sprawdź i połącz</Button>{feedback && <Alert style={{ marginTop: 16 }} message={feedback} showIcon />}</Form></Modal>;
}

type SubiektConnectionStatus = { store_id: string; name: string; version: string; can_delete: boolean; can_manage_stock_sync: boolean; stock_writeback_enabled: boolean; last_received_at: string | null; last_stock_verified_at: string | null; received: number | null };
type SubiektInventoryRow = { id: string; item_id: string; sku: string; name: string; on_hand: number; reserved: number; safety_stock: number; available: number; version: number; last_synced_stock: number; last_subiekt_stock: number; status: 'synced' | 'pending_to_subiekt' | 'conflict'; conflict_subiekt: number | null; conflict_sellnexo: number | null };

function SubiektDialog({ open, externalId, onClose }: { open: boolean; externalId?: string; onClose: () => void }) {
  const [form] = Form.useForm();
  const [busy, setBusy] = useState(false);
  const [credentials, setCredentials] = useState<{ storeId: string; token: string }>();
  const [connection, setConnection] = useState<SubiektConnectionStatus>();
  const [stockItems, setStockItems] = useState<SubiektInventoryRow[]>([]);
  const [stockTotal, setStockTotal] = useState(0);
  const [stockPage, setStockPage] = useState(1);
  const [stockFilter, setStockFilter] = useState<'all' | 'pending_to_subiekt' | 'conflict'>('all');
  const [stockBusy, setStockBusy] = useState(false);
  const [stockFeedback, setStockFeedback] = useState('');
  const [stockFeedbackType, setStockFeedbackType] = useState<'info' | 'error'>('info');
  const [stockWritebackBusy, setStockWritebackBusy] = useState(false);
  const [stockDrafts, setStockDrafts] = useState<Record<string, number>>({});
  const [feedback, setFeedback] = useState('');
  const [feedbackType, setFeedbackType] = useState<'info' | 'error'>('info');

  useEffect(() => {
    if (!open) return;
    form.resetFields(); setCredentials(undefined); setConnection(undefined); setFeedback(''); setStockItems([]); setStockTotal(0); setStockPage(1); setStockFilter('all'); setStockFeedback(''); setStockDrafts({});
    if (!externalId) return;
    let active = true;
    setBusy(true);
    void jsonRequest(`/v1/admin/subiekt/stores/${encodeURIComponent(externalId)}`)
      .then(data => { if (active) setConnection(data as SubiektConnectionStatus); })
      .catch(error => { if (active) { setFeedbackType('error'); setFeedback(error instanceof Error ? error.message : 'Nie udało się odczytać integracji.'); } })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [open, externalId, form]);

  useEffect(() => {
    if (!open || !externalId) return;
    let active = true;
    const params = new URLSearchParams({ limit: '50', offset: String((stockPage - 1) * 50) });
    if (stockFilter !== 'all') params.set('status', stockFilter);
    setStockBusy(true); setStockFeedback('');
    void jsonRequest(`/v1/admin/subiekt/stores/${encodeURIComponent(externalId)}/stock?${params}`)
      .then(data => { if (active) { setStockItems(data.items || []); setStockTotal(data.total || 0); } })
      .catch(error => { if (active) { setStockFeedbackType('error'); setStockFeedback(error instanceof Error ? error.message : 'Nie udało się odczytać centralnego zapasu.'); } })
      .finally(() => { if (active) setStockBusy(false); });
    return () => { active = false; };
  }, [open, externalId, stockPage, stockFilter]);

  const submit = async (values: { name: string }) => {
    setBusy(true); setFeedback('');
    try {
      const data = await jsonRequest('/v1/admin/subiekt/stores', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values) });
      setCredentials({ storeId: data.store_id, token: data.api_token });
      setFeedback('Zapisz token — ze względów bezpieczeństwa nie będzie można go ponownie wyświetlić.');
      setFeedbackType('info');
      window.dispatchEvent(new CustomEvent('sellio:integrations-changed'));
    } catch (error) {
      setFeedbackType('error'); setFeedback(error instanceof Error ? error.message : 'Nie udało się utworzyć integracji.');
    } finally { setBusy(false); }
  };

  const remove = async () => {
    if (!externalId) return;
    setBusy(true); setFeedback('');
    try {
      await jsonRequest(`/v1/admin/subiekt/stores/${encodeURIComponent(externalId)}`, { method: 'DELETE' });
      window.dispatchEvent(new CustomEvent('sellio:integrations-changed'));
      onClose();
    } catch (error) {
      setFeedbackType('error'); setFeedback(error instanceof Error ? error.message : 'Nie udało się usunąć integracji.');
    } finally { setBusy(false); }
  };

  const refreshStock = async () => {
    if (!externalId) return;
    const params = new URLSearchParams({ limit: '50', offset: String((stockPage - 1) * 50) });
    if (stockFilter !== 'all') params.set('status', stockFilter);
    setStockBusy(true); setStockFeedback('');
    try {
      const data = await jsonRequest(`/v1/admin/subiekt/stores/${encodeURIComponent(externalId)}/stock?${params}`);
      setStockItems(data.items || []); setStockTotal(data.total || 0);
    } catch (error) {
      setStockFeedbackType('error'); setStockFeedback(error instanceof Error ? error.message : 'Nie udało się odświeżyć centralnego zapasu.');
    } finally { setStockBusy(false); }
  };

  const setWriteback = async (enabled: boolean) => {
    if (!externalId) return;
    setStockWritebackBusy(true); setStockFeedback('');
    try {
      const data = await jsonRequest(`/v1/admin/subiekt/stores/${encodeURIComponent(externalId)}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stock_writeback_enabled: enabled }),
      });
      setConnection(current => current ? { ...current, stock_writeback_enabled: data.stock_writeback_enabled === true } : current);
      window.dispatchEvent(new CustomEvent('sellio:integrations-changed'));
    } catch (error) {
      setStockFeedbackType('error'); setStockFeedback(error instanceof Error ? error.message : 'Nie udało się zmienić ustawienia PW/RW.');
    } finally { setStockWritebackBusy(false); }
  };

  const saveCentralStock = async (row: SubiektInventoryRow) => {
    if (!externalId) return;
    const onHand = stockDrafts[row.item_id] ?? row.on_hand;
    if (!Number.isSafeInteger(onHand) || onHand < 0) return;
    setStockBusy(true); setStockFeedback('');
    try {
      await jsonRequest(`/v1/admin/subiekt/stores/${encodeURIComponent(externalId)}/stock/${encodeURIComponent(row.item_id)}/adjust`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ version: row.version, on_hand: onHand, safety_stock: row.safety_stock }),
      });
      setStockDrafts(current => { const next = { ...current }; delete next[row.item_id]; return next; });
      await refreshStock();
    } catch (error) {
      setStockFeedbackType('error'); setStockFeedback(error instanceof Error ? error.message : 'Nie udało się zapisać centralnego stanu.');
    } finally { setStockBusy(false); }
  };

  const resolveConflict = async (row: SubiektInventoryRow, winner: 'subiekt' | 'sellnexo') => {
    if (!externalId || row.conflict_subiekt === null || row.conflict_sellnexo === null) return;
    setStockBusy(true); setStockFeedback('');
    try {
      await jsonRequest(`/v1/admin/subiekt/stores/${encodeURIComponent(externalId)}/stock/${encodeURIComponent(row.item_id)}/resolve`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ version: row.version, conflict_subiekt: row.conflict_subiekt, conflict_sellnexo: row.conflict_sellnexo, winner }),
      });
      await refreshStock();
    } catch (error) {
      setStockFeedbackType('error'); setStockFeedback(error instanceof Error ? error.message : 'Nie udało się rozstrzygnąć konfliktu.');
    } finally { setStockBusy(false); }
  };

  const stockColumns: TableColumnsType<SubiektInventoryRow> = [
    { title: 'Towar', key: 'product', render: (_, row) => <div className="flex min-w-0 flex-col"><Typography.Text strong className="truncate">{row.name}</Typography.Text><Typography.Text type="secondary">{row.sku || `ID ${row.id}`}</Typography.Text></div> },
    { title: 'Subiekt', dataIndex: 'last_subiekt_stock', key: 'subiekt', align: 'right', width: 92 },
    { title: 'Centralny on hand', dataIndex: 'on_hand', key: 'on_hand', width: 176, render: (_, row) => row.status === 'conflict' ? <Typography.Text>{row.on_hand}</Typography.Text> : <Space size="small"><InputNumber size="small" min={0} precision={0} value={stockDrafts[row.item_id] ?? row.on_hand} disabled={!connection?.can_manage_stock_sync || stockBusy} onChange={value => { if (typeof value === 'number') setStockDrafts(current => ({ ...current, [row.item_id]: value })); }} /><Button type="link" size="small" disabled={!connection?.can_manage_stock_sync || stockBusy || (stockDrafts[row.item_id] ?? row.on_hand) === row.on_hand} onClick={() => void saveCentralStock(row)}>Zapisz</Button></Space> },
    { title: 'Dostępne', dataIndex: 'available', key: 'available', align: 'right', width: 86 },
    { title: 'Status', dataIndex: 'status', key: 'status', width: 170, render: (_, row) => row.status === 'conflict' ? <Tag color="error">Konflikt</Tag> : row.status === 'pending_to_subiekt' ? <Tag color={connection?.stock_writeback_enabled ? 'warning' : 'default'}>{connection?.stock_writeback_enabled ? 'Oczekuje na PW/RW' : 'PW/RW wyłączone'}</Tag> : <Tag color="success">Zgodne</Tag> },
    { title: 'Rozstrzygnięcie', key: 'resolution', width: 220, render: (_, row) => row.status !== 'conflict' ? null : <Space wrap><Popconfirm title={`Ustawić centralny stan na ${row.conflict_subiekt}?`} description="Zostanie użyta wartość odczytana z Subiekta." okText="Użyj Subiekta" cancelText="Anuluj" onConfirm={() => resolveConflict(row, 'subiekt')}><Button size="small" disabled={!connection?.can_manage_stock_sync || stockBusy}>Subiekt</Button></Popconfirm><Popconfirm title={`Wysłać do Subiekta stan ${row.conflict_sellnexo}?`} description="Konektor utworzy dokument PW/RW po ponownym odczycie stanu." okText="Użyj SellNexo" cancelText="Anuluj" onConfirm={() => resolveConflict(row, 'sellnexo')}><Button size="small" type="primary" disabled={!connection?.can_manage_stock_sync || stockBusy}>SellNexo</Button></Popconfirm></Space> },
  ];

  const setup = <Button href="/connectors/subiekt-gt.zip">Pobierz konektor Windows (.zip)</Button>;
  const credentialText = credentials ? `ID: ${credentials.storeId}\nToken: ${credentials.token}` : '';
  const lastSync = connection?.last_received_at ? new Date(connection.last_received_at).toLocaleString('pl-PL') : 'Nie odebrano jeszcze partii danych';

  return <Modal open={open} onCancel={onClose} footer={null} destroyOnHidden title="Subiekt GT — produkty, ceny i stany">
    <Typography.Paragraph type="secondary">Konektor Windows importuje produkty, ceny brutto i stany do SellNexo. Centralny stan można uzgadniać dokumentami PW/RW przez Sferę; nie wykonujemy bezpośrednich zapisów SQL do Subiekta.</Typography.Paragraph>
    {externalId ? <Spin spinning={busy}>
      {connection && <>
        <Descriptions size="small" column={1} items={[
          { key: 'name', label: 'Podmiot i magazyn', children: connection.name },
          { key: 'id', label: 'ID integracji', children: connection.store_id },
          { key: 'version', label: 'Wersja docelowa', children: connection.version },
          { key: 'sync', label: 'Ostatnia synchronizacja', children: lastSync },
          ...(connection.last_stock_verified_at ? [{ key: 'verified', label: 'Potwierdzony stan w Subiekcie', children: new Date(connection.last_stock_verified_at).toLocaleString('pl-PL') }] : []),
          ...(connection.received !== null ? [{ key: 'received', label: 'Ostatnia odebrana partia', children: `${connection.received} produktów` }] : []),
        ]} />
        <Alert type="info" showIcon message="Token jest pokazywany tylko raz, przy tworzeniu integracji. Jeśli go utracono, usuń to połączenie i utwórz nowe." />
        <Space wrap style={{ marginTop: 16 }}>
          {setup}
          {connection.can_delete && <Popconfirm title="Usunąć integrację Subiekt GT?" description="Token zostanie unieważniony. Zatrzymaj harmonogram konektora przed usunięciem." okText="Usuń integrację" cancelText="Anuluj" okButtonProps={{ danger: true }} onConfirm={remove}><Button danger disabled={busy}>Usuń integrację</Button></Popconfirm>}
        </Space>
        <section className="mt-6 flex min-w-0 flex-col gap-3" aria-label="Centralny zapas Subiekta">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-col">
              <Typography.Title level={5} className="!mb-1">Centralny zapas</Typography.Title>
              <Typography.Text type="secondary">Pierwszy odczyt z Subiekta inicjuje stan. Równoczesne zmiany zatrzymują synchronizację do ręcznego wyboru.</Typography.Text>
            </div>
            <Space align="center">
              <Typography.Text>Automatyczne PW/RW</Typography.Text>
              <Switch checked={connection.stock_writeback_enabled} disabled={!connection.can_manage_stock_sync || stockWritebackBusy} loading={stockWritebackBusy} checkedChildren="Wł." unCheckedChildren="Wył." onChange={enabled => void setWriteback(enabled)} />
            </Space>
          </div>
          <Alert type={connection.stock_writeback_enabled ? 'warning' : 'info'} showIcon message={connection.stock_writeback_enabled ? 'Zapis PW/RW jest włączony po stronie SellNexo. Konektor musi mieć też zapis lokalnie włączony przez -Configure i przejść -Preview.' : 'PW/RW są wyłączone. Po sprawdzeniu podglądu możesz jawnie włączyć zapis po stronie SellNexo i konektora.'} />
          {stockFeedback && <Alert type={stockFeedbackType} showIcon message={stockFeedback} />}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Typography.Text type="secondary">Stan centralny jest fizycznym on hand; Dostępne uwzględnia rezerwacje i próg bezpieczeństwa.</Typography.Text>
            <Select aria-label="Filtruj stan synchronizacji" value={stockFilter} onChange={value => { setStockFilter(value); setStockPage(1); }} options={[{ value: 'all', label: 'Wszystkie pozycje' }, { value: 'pending_to_subiekt', label: 'Oczekujące na Subiekta' }, { value: 'conflict', label: 'Konflikty' }]} style={{ minWidth: 190 }} />
          </div>
          <Table<SubiektInventoryRow> size="small" rowKey="item_id" columns={stockColumns} dataSource={stockItems} loading={stockBusy} scroll={{ x: 940, y: 360 }} pagination={{ current: stockPage, pageSize: 50, total: stockTotal, showSizeChanger: false, onChange: page => setStockPage(page) }} locale={{ emptyText: stockFeedback ? 'Nie udało się odczytać stanów.' : 'Brak pozycji centralnych. Najpierw sprawdź -Preview, potem uruchom import bez -Preview.' }} />
        </section>
      </>}
      {!connection && feedback && <Alert type={feedbackType} showIcon message={feedback} />}
    </Spin> : credentials ? <Result status="success" title="Integracja utworzona" subTitle={feedback} extra={<Space direction="vertical" size="middle">
      <Typography.Paragraph copyable={{ text: credentialText }}>{credentialText}</Typography.Paragraph>
      {setup}
      <Typography.Text type="secondary">Pobrany zestaw zawiera skrypt i instrukcję konfiguracji oraz harmonogramu synchronizacji.</Typography.Text>
    </Space>} /> : <Form form={form} layout="vertical" onFinish={submit}>
      <Form.Item label="Nazwa podmiotu i magazynu" name="name" rules={[{ required: true, whitespace: true, message: 'Podaj nazwę podmiotu i magazynu.' }, { max: 100, message: 'Nazwa może mieć maksymalnie 100 znaków.' }]}><Input placeholder="Moja firma — magazyn główny" /></Form.Item>
      <Button type="primary" htmlType="submit" loading={busy}>Utwórz integrację</Button>
      {feedback && <Alert style={{ marginTop: 16 }} type={feedbackType} showIcon message={feedback} />}
    </Form>}
    {externalId && connection && feedback && <Alert style={{ marginTop: 16 }} type={feedbackType} showIcon message={feedback} />}
  </Modal>;
}

function MarketplaceDialog({ kind, open, onClose }: { kind: 'allegro' | 'ebay'; open: boolean; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<any>(null);
  const [feedback, setFeedback] = useState('');
  const [feedbackType, setFeedbackType] = useState<'error' | 'success'>('error');
  const request = async (path: string, method = 'GET') => jsonRequest(`/v1/admin/${kind}/${path}`, { method });
  const fail = (error: unknown) => { setFeedbackType('error'); setFeedback(error instanceof Error ? error.message : 'Nie udało się wykonać operacji.'); };
  useEffect(() => {
    if (!open) return;
    let active = true;
    setStatus(null); setFeedback(''); setBusy(true);
    void request('status').then(data => { if (active) setStatus(data); }).catch(error => { if (active) fail(error); }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [open, kind]);
  const refresh = async () => {
    setBusy(true); setFeedback('');
    try { setStatus(await request('status')); } catch (error) { fail(error); } finally { setBusy(false); }
  };
  const connect = async () => { setBusy(true); setFeedback(''); try { const data = await request('connect', 'POST'); location.assign(data.url); } catch (error) { fail(error); } finally { setBusy(false); } };
  const disconnect = async () => {
    setBusy(true); setFeedback('');
    try { await request('connection', 'DELETE'); setStatus(await request('status')); setFeedbackType('success'); setFeedback('Konto zostało odłączone od Sellnexo.'); window.dispatchEvent(new Event('sellio:integrations-changed')); }
    catch (error) { fail(error); } finally { setBusy(false); }
  };
  const labels: Record<string, string> = { id: 'ID konta', login: 'Login', username: 'Login', accountType: 'Typ konta', marketplace: 'Rynek' };
  const accountItems = Object.entries(status?.account || {}).filter(([, value]) => value != null && value !== '').map(([key, value]) => ({
    key, label: labels[key] || key,
    children: <span className="break-words">{key === 'accountType' ? ({ INDIVIDUAL: 'Prywatne', BUSINESS: 'Firmowe' }[String(value)] || String(value)) : String(value)}</span>,
  }));
  return <Modal classNames={{ content: 'flex max-h-[calc(100dvh-2rem)] flex-col', header: 'shrink-0', body: 'min-h-0 overflow-y-auto', footer: 'shrink-0' }} open={open} centered width={600} onCancel={onClose} destroyOnHidden title={`Połączenie z ${providerName[kind]}`}
    footer={<div className="flex flex-wrap items-center justify-between gap-3">
      {status?.connected ? <Popconfirm title="Odłączyć konto od Sellnexo?" description="Aby ponownie korzystać z integracji, trzeba będzie połączyć konto." okText="Odłącz" cancelText="Anuluj" onConfirm={disconnect}><Button danger disabled={busy} icon={<DeleteOutlined />}>Odłącz konto</Button></Popconfirm> : <span />}
      <Space wrap><Button onClick={onClose}>Zamknij</Button><Button type="primary" onClick={connect} disabled={!status || status.configured === false} loading={busy}>{status?.connected ? 'Połącz ponownie' : `Połącz konto ${providerName[kind]}`}</Button></Space>
    </div>}>
    <div className="flex min-w-0 flex-col gap-4">
      <Typography.Text type="secondary">{status?.connected ? 'Zarządzaj połączonym kontem sprzedawcy. Ponowne połączenie pozwala odnowić dostęp lub wybrać inne konto.' : 'Zaloguj się u dostawcy i udziel Sellnexo dostępu do konta sprzedawcy.'}</Typography.Text>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tag color={status?.connected ? 'success' : status?.configured === false ? 'warning' : 'default'}>{busy && !status ? 'Sprawdzanie połączenia…' : !status ? 'Nie odczytano statusu' : status.connected ? 'Połączono' : status.configured === false ? 'Wymaga konfiguracji' : 'Niepołączone'}</Tag>
        <Button type="text" icon={<ReloadOutlined />} onClick={refresh} disabled={busy}>Odśwież status</Button>
      </div>
      {busy && !status && <Spin indicator={<LoadingOutlined spin />} />}
      {accountItems.length > 0 && <Descriptions size="small" layout="vertical" column={1} items={accountItems} />}
      {status?.configured === false && <Alert type="warning" showIcon message="Wymagana konfiguracja aplikacji" description={`Skonfiguruj dane aplikacji ${providerName[kind]} na serwerze, aby aktywować autoryzację.`} />}
      {open && <IntegrationProductSync endpoint={status?.connected ? `/v1/admin/${kind}/product-sync` : undefined} />}
      {feedback && <Alert message={feedback} type={feedbackType} showIcon />}
    </div>
  </Modal>;
}

function CSVDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  useEffect(() => {
    if (status.startsWith('Wybierz kolumny') && rows.length) { setRows([]); setResults([]); }
  });

  const stopRequested = useRef(false);
  const [format, setFormat] = useState<CSVFormat>('custom'); const [source, setSource] = useState(''); const [mapping, setMapping] = useState<CSVMapping>({}); const [rows, setRows] = useState<CSVRow[]>([]); const [results, setResults] = useState<CSVResult[]>([]); const [running, setRunning] = useState(false); const [stopping, setStopping] = useState(false); const [progress, setProgress] = useState(0); const [imported, setImported] = useState(false); const [status, setStatus] = useState('Wybierz plik, aby sprawdzić dane przed importem.');
  const fields: Array<[keyof CSVProduct, string]> = [['sku', 'SKU *'], ['name', 'Nazwa *'], ['regular_price', 'Cena PLN'], ['stock_quantity', 'Stan magazynowy'], ['description', 'Opis'], ['short_description', 'Krótki opis'], ['ean', 'EAN'], ['image', 'Zdjęcie (HTTPS)']];
  const header = useMemo(() => source ? readCSVTable(source).header : [], [source]);
  const preview = (nextSource = source, nextFormat = format, nextMapping = mapping) => { if (!nextSource) { setRows([]); setResults([]); return; } try { const parsed = parseProductCSV(nextSource, nextFormat, nextFormat === 'custom' ? nextMapping : undefined); setRows(parsed.rows); setResults(parsed.errors); setStatus(`Gotowe do importu: ${parsed.rows.length}. Błędne lub powtórzone wiersze: ${parsed.errors.length}.`); } catch (error) { setStatus(error instanceof Error ? error.message : 'Nie udało się odczytać pliku.'); } };
  const file = async (upload: any) => { const raw = (upload.originFileObj || upload) as File; if (!raw?.arrayBuffer) return false; if (raw.size > 20_000_000) { setStatus('Plik może mieć maksymalnie 20 MB.'); return false; } try { const text = new TextDecoder('utf-8', { fatal: true }).decode(await raw.arrayBuffer()); const nextMapping = suggestCSVMapping(readCSVTable(text).header, 'custom'); setSource(text); setMapping(nextMapping); preview(text, format, nextMapping); } catch { setStatus('Zapisz plik w kodowaniu UTF-8 i spróbuj ponownie.'); } return false; };
  const importRows = async () => { if (!rows.length) return; setRunning(true); setStopping(false); stopRequested.current = false; let completed = 0; const importedResults: CSVResult[] = []; try { const store = await jsonRequest('/v1/admin/csv/stores', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }); for (let offset = 0; offset < rows.length && !stopRequested.current; offset += 25) { const batch = rows.slice(offset, offset + 25); const data = await jsonRequest(`/v1/admin/csv/stores/${store.store_id}/import`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rows: batch }) }); importedResults.push(...(data.results || [])); setResults(previous => [...previous, ...(data.results || [])]); completed += batch.length; setProgress(completed / rows.length * 100); } const added = importedResults.filter(result => result.status === 'imported').length; const skipped = importedResults.filter(result => result.status === 'skipped').length; const errors = importedResults.filter(result => result.status === 'error').length; setImported(true); setStatus(`${stopRequested.current ? 'Import przerwany.' : 'Import zakończony.'} Dodano: ${added}. Pominięto: ${skipped}. Błędy: ${errors}.`); window.dispatchEvent(new Event('sellio:integrations-changed')); } catch (error) { setStatus(error instanceof Error ? error.message : 'Nie udało się zaimportować pliku.'); } finally { setRunning(false); } };
  const formatOptions = [{ value: 'woocommerce', label: 'WooCommerce' }, { value: 'prestashop', label: 'PrestaShop' }, { value: 'custom', label: 'Własny format' }];
  return <Modal open={open} centered closable={!running} maskClosable={!running} onCancel={() => !running && onClose()} footer={<Space wrap><Button onClick={onClose} disabled={running}>Zamknij</Button>{running && <Button danger onClick={() => { stopRequested.current = true; setStopping(true); }} disabled={stopping} icon={<StopOutlined />}>{stopping ? 'Zatrzymywanie…' : 'Przerwij po tej partii'}</Button>}{imported && <Button href="/admin/produkty/lista" data-csv-products>Przejdź do produktów</Button>}<Button type="primary" data-csv-import onClick={importRows} loading={running} disabled={!rows.length || running} icon={<PlayCircleOutlined />}>Importuj produkty</Button></Space>} destroyOnHidden width={860} title="Produkty bez sklepu"><div id="csv-setup"><div className="flex min-w-0 flex-col gap-4"><Typography.Paragraph type="secondary">Wgraj CSV i dodaj produkty do katalogu Sellnexo.</Typography.Paragraph><Form layout="vertical" disabled={running} className="grid grid-cols-1 gap-x-4 sm:grid-cols-2"><Form.Item label="Format pliku"><Select value={format} onChange={(value: CSVFormat) => { setFormat(value); preview(source, value, mapping); }} options={formatOptions} /><select aria-hidden="true" data-csv-format value={format} onChange={event => { const value = event.target.value as CSVFormat; setFormat(value); preview(source, value, mapping); }} tabIndex={-1} className="sr-only"><option value="woocommerce">WooCommerce</option><option value="prestashop">PrestaShop</option><option value="custom">Własny format</option></select></Form.Item><Form.Item label="Plik z produktami"><Upload beforeUpload={file} disabled={running} accept=".csv,text/csv" maxCount={1} showUploadList onRemove={() => { setSource(''); setRows([]); setResults([]); setImported(false); setStatus('Wybierz plik, aby sprawdzić dane przed importem.'); }}><Button icon={<UploadOutlined />}>Wybierz plik CSV</Button></Upload></Form.Item></Form>{format === 'custom' && source && <Form layout="vertical" disabled={running}><Typography.Title level={5}>Dopasuj kolumny</Typography.Title><div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">{fields.map(([field, label]) => <Form.Item key={field} label={label}><Select value={mapping[field] === undefined ? '' : String(mapping[field])} onChange={value => { const next = { ...mapping }; if (value === '') delete next[field]; else next[field] = Number(value); setMapping(next); preview(source, format, next); }} options={[{ value: '', label: field === 'sku' || field === 'name' ? 'Wybierz kolumnę' : 'Pomiń to pole' }, ...header.map((name, index) => ({ value: String(index), label: `${index + 1}. ${name}` }))]} /><select aria-hidden="true" data-csv-field={field} value={mapping[field] === undefined ? '' : String(mapping[field])} onChange={event => { const next = { ...mapping }; if (event.target.value === '') delete next[field]; else next[field] = Number(event.target.value); setMapping(next); preview(source, format, next); }} tabIndex={-1} className="sr-only"><option value="">Wybierz kolumnę</option>{header.map((name, index) => <option key={index} value={index}>{`${index + 1}. ${name}`}</option>)}</select></Form.Item>)}</div></Form>}{status && <Alert data-csv-status message={status} showIcon type={results.length ? 'warning' : 'info'} />}{running && <Progress percent={Math.round(progress)} status="active" />}{rows.length > 0 && <><div data-csv-rows className="hidden">{rows.slice(0, 5).map(row => `${row.product.sku} ${row.product.name}`).join(' ')}</div><Table size="small" scroll={{ x: 480 }} pagination={false} rowKey={(_, index) => String(index)} dataSource={rows.slice(0, 5).map(row => ({ sku: row.product.sku, name: row.product.name, price: row.product.regular_price ?? '-', stock: row.product.stock_quantity ?? '-' }))} columns={[{ title: 'SKU', dataIndex: 'sku' }, { title: 'Nazwa', dataIndex: 'name' }, { title: 'Cena PLN', dataIndex: 'price' }, { title: 'Stan', dataIndex: 'stock' }]} /></>}</div></div></Modal>;
}

export default function IntegrationsDialogsAnt() {
  const [active, setActive] = useState<OpenDetail | null>(null);
  useEffect(() => { const open = (event: Event) => setActive((event as CustomEvent<OpenDetail>).detail); const listener = (event: Event) => { const detail = (event as CustomEvent<OpenDetail>).detail; if (detail?.kind) open(event); }; window.addEventListener('sellio:open-integration', listener); window.dispatchEvent(new Event('sellio:open-integration:ready')); return () => window.removeEventListener('sellio:open-integration', listener); }, []);
  const close = () => setActive(null);
  return <AdminAntProvider><StoreDialog kind="woocommerce" externalId={active?.kind === 'woocommerce' ? active.externalId : undefined} open={active?.kind === 'woocommerce'} onClose={close} /><StoreDialog kind="prestashop" externalId={active?.kind === 'prestashop' ? active.externalId : undefined} open={active?.kind === 'prestashop'} onClose={close} /><FakturowniaDialog open={active?.kind === 'fakturownia'} onClose={close} /><SubiektDialog externalId={active?.kind === 'subiekt' ? active.externalId : undefined} open={active?.kind === 'subiekt'} onClose={close} /><CSVDialog open={active?.kind === 'csv'} onClose={close} /><MarketplaceDialog kind="allegro" open={active?.kind === 'allegro'} onClose={close} /><MarketplaceDialog kind="ebay" open={active?.kind === 'ebay'} onClose={close} /></AdminAntProvider>;
}
