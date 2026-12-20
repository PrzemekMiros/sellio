import { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Descriptions, Form, Input, Modal, Popconfirm, Progress, Result, Select, Space, Spin, Table, Tag, Typography, Upload } from 'antd';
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
  return <Modal open={open} onCancel={onClose} footer={null} destroyOnHidden title={<Space direction="vertical" size={0}><Typography.Text type="secondary">AKTYWNA INTEGRACJA</Typography.Text><Typography.Title level={3}>Połącz {providerName[kind]}</Typography.Title></Space>} width={760} centered>
    <div id={kind === 'woocommerce' ? 'wordpress-setup' : 'prestashop-setup'}>
      <Button type="text" aria-label="Zamknij konfigurację" onClick={onClose} style={{ float: 'right', marginTop: -8 }}>×</Button>
      <Typography.Paragraph type="secondary">{kind === 'woocommerce' ? 'Utwórz bezpieczne dane dostępowe dla wtyczki Sellio Connector.' : 'W module Allsellio Connector wygeneruj token katalogu i skopiuj adres endpointu.'}</Typography.Paragraph>
      <Tag color={status.startsWith('Błąd') ? 'error' : status === 'Połączono' ? 'success' : 'default'}>{status}</Tag>
      <Form form={form} layout="vertical" onFinish={submit} initialValues={{ backend_url: defaultBackend }} style={{ marginTop: 20 }}>
        <Form.Item label="Adres backendu Sellio" name="backend_url" rules={[{ required: true }, { type: 'url' }]}><Input name="backend_url" /></Form.Item>
        <Form.Item label="Nazwa sklepu" name="name" rules={[{ required: true }]}><Input name="name" placeholder={`Mój sklep ${providerName[kind]}`} /></Form.Item>
        <Form.Item label={`Adres sklepu ${kind === 'woocommerce' ? 'WordPress' : 'PrestaShop'}`} name="site_url" rules={[{ required: true }, { type: 'url' }]}><Input name="site_url" /></Form.Item>
        {kind === 'prestashop' && <Form.Item label="Endpoint modułu" name="catalog_url" rules={[{ required: true }, { type: 'url' }]}><Input name="catalog_url" placeholder="https://sklep.example.pl/module/allsellioconnector/api" /></Form.Item>}
        <Form.Item label="Token katalogu" name="catalog_token" rules={[{ required: !storeId }]}><Input.Password name="catalog_token" autoComplete="off" /></Form.Item>
        <Space wrap><Button type="primary" htmlType="submit" loading={busy}>{storeId ? 'Zapisz połączenie' : 'Utwórz połączenie'}</Button>{storeId && <Popconfirm title="Usunąć połączenie?" description="Usunięcie ostatniego powiązania usuwa lokalny katalog, zamówienia i stan pakowania tego sklepu. Dane w sklepie pozostają bez zmian." onConfirm={remove}><Button danger icon={<DeleteOutlined />} disabled={busy}>Usuń połączenie</Button></Popconfirm>}</Space>
      </Form>
      {credentials && <><Typography.Title level={5}>Dane do wklejenia w module</Typography.Title><Descriptions bordered size="small" column={1} items={[{ key: 'api', label: 'API', children: credentials.api }, { key: 'id', label: 'ID sklepu', children: credentials.id }, { key: 'token', label: 'Token API', children: credentials.token }]} /><Button style={{ marginTop: 12 }} onClick={() => navigator.clipboard.writeText(`API: ${credentials.api}\nID sklepu: ${credentials.id}\nToken API: ${credentials.token}`)}>Skopiuj dane</Button></>}
      {feedback && <Alert className="integration-feedback" style={{ marginTop: 16 }} message={feedback} type={status.startsWith('Błąd') ? 'error' : 'info'} showIcon />}
    </div>
  </Modal>;
}

function FakturowniaDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [form] = Form.useForm(); const [busy, setBusy] = useState(false); const [feedback, setFeedback] = useState('');
  const submit = async (values: any) => { setBusy(true); setFeedback('Łączę z API Fakturowni…'); try { const data = await jsonRequest('/v1/admin/fakturownia/connection', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values) }); setFeedback(`Połączono konto ${data.account}. Token API został bezpiecznie zapisany na serwerze.`); form.setFieldValue('api_token', ''); window.dispatchEvent(new CustomEvent('sellio:integrations-changed')); } catch (error) { setFeedback(error instanceof Error ? error.message : 'Nie udało się połączyć z Fakturownią.'); } finally { setBusy(false); } };
  return <Modal open={open} onCancel={onClose} footer={null} destroyOnHidden title="Połącz Fakturownię"><Form form={form} layout="vertical" onFinish={submit} initialValues={{ name: 'Fakturownia' }}><Form.Item label="Nazwa połączenia" name="name" rules={[{ required: true }]}><Input /></Form.Item><Form.Item label="Adres konta Fakturowni" name="account_url" rules={[{ required: true }, { type: 'url' }]}><Input /></Form.Item><Form.Item label="Kod autoryzacyjny API" name="api_token" rules={[{ required: true }]}><Input.Password /></Form.Item><Button type="primary" htmlType="submit" loading={busy}>Sprawdź i połącz</Button>{feedback && <Alert style={{ marginTop: 16 }} message={feedback} showIcon />}</Form></Modal>;
}

function SubiektDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [form] = Form.useForm(); const [busy, setBusy] = useState(false); const [credentials, setCredentials] = useState(''); const [feedback, setFeedback] = useState('');
  const submit = async (values: any) => { setBusy(true); try { const data = await jsonRequest('/v1/admin/subiekt/stores', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values) }); setCredentials(`ID: ${data.store_id}\nToken: ${data.api_token}`); setFeedback('Zapisz token i podaj go podczas konfiguracji konektora.'); window.dispatchEvent(new CustomEvent('sellio:integrations-changed')); } catch (error) { setFeedback(error instanceof Error ? error.message : 'Błąd połączenia.'); } finally { setBusy(false); } };
  return <Modal open={open} onCancel={onClose} footer={null} destroyOnHidden title="Subiekt GT — produkty, ceny i stany"><Typography.Paragraph type="secondary">Konektor Windows odczytuje wybrany magazyn oraz ceny brutto w PLN.</Typography.Paragraph>{!credentials ? <Form form={form} layout="vertical" onFinish={submit}><Form.Item label="Nazwa podmiotu i magazynu" name="name" rules={[{ required: true }]}><Input placeholder="Moja firma — magazyn główny" /></Form.Item><Button type="primary" htmlType="submit" loading={busy}>Utwórz integrację</Button></Form> : <Result status="success" title="Integracja utworzona" subTitle={feedback} extra={<Typography.Paragraph copyable={{ text: credentials }}>{credentials}</Typography.Paragraph>} />}</Modal>;
}

function MarketplaceDialog({ kind, open, onClose }: { kind: 'allegro' | 'ebay'; open: boolean; onClose: () => void }) {
  const [busy, setBusy] = useState(false); const [status, setStatus] = useState<any>(null); const [feedback, setFeedback] = useState('');
  const request = async (path: string, method = 'GET') => jsonRequest(`/v1/admin/${kind}/${path}`, { method });
  useEffect(() => { if (!open) return; setBusy(true); void request('status').then(setStatus).catch(error => setFeedback(error.message)).finally(() => setBusy(false)); }, [open]);
  const connect = async () => { setBusy(true); try { const data = await request('connect', 'POST'); location.assign(data.url); } catch (error) { setFeedback(error instanceof Error ? error.message : 'Nie udało się połączyć.'); } finally { setBusy(false); } };
  const disconnect = async () => { setBusy(true); try { await request('connection', 'DELETE'); setStatus(await request('status')); setFeedback('Połączenie zostało usunięte.'); } catch (error) { setFeedback(error instanceof Error ? error.message : 'Nie udało się odłączyć.'); } finally { setBusy(false); } };
  return <Modal open={open} onCancel={onClose} footer={null} destroyOnHidden title={`Połączenie z ${providerName[kind]}`}><Typography.Paragraph type="secondary">Połącz konto sprzedawcy przez bezpieczne logowanie. Sellnexo zapisze połączenie na serwerze.</Typography.Paragraph>{busy && !status ? <Spin indicator={<LoadingOutlined spin />} /> : <Space direction="vertical" size="middle" style={{ width: '100%' }}><Tag color={status?.connected ? 'success' : status?.configured === false ? 'warning' : 'default'}>{!status ? 'Nie odczytano' : status.connected ? 'Połączono' : status.configured === false ? 'Wymaga konfiguracji' : 'Niepołączone'}</Tag>{status?.account && <Descriptions bordered size="small" items={Object.entries(status.account).map(([key, value]) => ({ key, label: key, children: String(value) }))} />}{status?.configured === false && <Alert type="warning" showIcon message="Wymagana konfiguracja aplikacji" description={`Skonfiguruj dane aplikacji ${providerName[kind]} na serwerze, aby aktywować autoryzację.`} /> }<Space wrap><Button type="primary" onClick={connect} disabled={status?.configured === false} loading={busy}>Połącz konto {providerName[kind]}</Button><Button icon={<ReloadOutlined />} onClick={() => { setBusy(true); void request('status').then(setStatus).finally(() => setBusy(false)); }}>Odśwież status</Button>{status?.connected && <Popconfirm title="Odłączyć konto?" onConfirm={disconnect}><Button danger icon={<DeleteOutlined />}>Odłącz od Sellnexo</Button></Popconfirm>}</Space>{feedback && <Alert message={feedback} type="error" showIcon />}</Space>}</Modal>;
}

function CSVDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  useEffect(() => {
    if (status.startsWith('Wybierz kolumny') && rows.length) { setRows([]); setResults([]); }
  });

  const [format, setFormat] = useState<CSVFormat>('custom'); const [source, setSource] = useState(''); const [mapping, setMapping] = useState<CSVMapping>({}); const [rows, setRows] = useState<CSVRow[]>([]); const [results, setResults] = useState<CSVResult[]>([]); const [running, setRunning] = useState(false); const [stopping, setStopping] = useState(false); const [progress, setProgress] = useState(0); const [imported, setImported] = useState(false); const [status, setStatus] = useState('Wybierz plik, aby sprawdzić dane przed importem.');
  const fields: Array<[keyof CSVProduct, string]> = [['sku', 'SKU *'], ['name', 'Nazwa *'], ['regular_price', 'Cena PLN'], ['stock_quantity', 'Stan magazynowy'], ['description', 'Opis'], ['short_description', 'Krótki opis'], ['ean', 'EAN'], ['image', 'Zdjęcie (HTTPS)']];
  const header = useMemo(() => source ? readCSVTable(source).header : [], [source]);
  const preview = (nextSource = source, nextFormat = format, nextMapping = mapping) => { if (!nextSource) { setRows([]); setResults([]); return; } try { const parsed = parseProductCSV(nextSource, nextFormat, nextFormat === 'custom' ? nextMapping : undefined); setRows(parsed.rows); setResults(parsed.errors); setStatus(`Gotowe do importu: ${parsed.rows.length}. Błędne lub powtórzone wiersze: ${parsed.errors.length}.`); } catch (error) { setStatus(error instanceof Error ? error.message : 'Nie udało się odczytać pliku.'); } };
  const file = async (upload: any) => { const raw = (upload.originFileObj || upload) as File; if (!raw?.arrayBuffer) return false; if (raw.size > 20_000_000) { setStatus('Plik może mieć maksymalnie 20 MB.'); return false; } try { const text = new TextDecoder('utf-8', { fatal: true }).decode(await raw.arrayBuffer()); const nextMapping = suggestCSVMapping(readCSVTable(text).header, 'custom'); setSource(text); setMapping(nextMapping); preview(text, format, nextMapping); } catch { setStatus('Zapisz plik w kodowaniu UTF-8 i spróbuj ponownie.'); } return false; };
  const importRows = async () => { if (!rows.length) return; setRunning(true); setStopping(false); let completed = 0; const importedResults: CSVResult[] = []; try { const store = await jsonRequest('/v1/admin/csv/stores', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }); for (let offset = 0; offset < rows.length && !stopping; offset += 25) { const batch = rows.slice(offset, offset + 25); const data = await jsonRequest(`/v1/admin/csv/stores/${store.store_id}/import`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rows: batch }) }); importedResults.push(...(data.results || [])); setResults(previous => [...previous, ...(data.results || [])]); completed += batch.length; setProgress(completed / rows.length * 100); } const added = importedResults.filter(result => result.status === 'imported').length; const skipped = importedResults.filter(result => result.status === 'skipped').length; const errors = importedResults.filter(result => result.status === 'error').length; setImported(true); setStatus(`${stopping ? 'Import przerwany.' : 'Import zakończony.'} Dodano: ${added}. Pominięto: ${skipped}. Błędy: ${errors}.`); window.dispatchEvent(new Event('sellio:integrations-changed')); } catch (error) { setStatus(error instanceof Error ? error.message : 'Nie udało się zaimportować pliku.'); } finally { setRunning(false); } };
  const formatOptions = [{ value: 'woocommerce', label: 'WooCommerce' }, { value: 'prestashop', label: 'PrestaShop' }, { value: 'custom', label: 'Własny format' }];
  return <Modal open={open} onCancel={() => !running && onClose()} footer={<Space wrap><Button onClick={onClose} disabled={running}>Zamknij</Button><Button danger onClick={() => setStopping(true)} disabled={!running} icon={<StopOutlined />}>Przerwij po tej partii</Button>{imported && <Button href="/admin/produkty/lista" data-csv-products>Przejdź do produktów</Button>}<Button type="primary" data-csv-import onClick={importRows} disabled={!rows.length || running} icon={<PlayCircleOutlined />}>Importuj produkty</Button></Space>} destroyOnHidden width={860} title="Produkty bez sklepu"><div id="csv-setup"><Space direction="vertical" size="large" style={{ width: '100%' }}><Typography.Paragraph type="secondary">Wgraj CSV i dodaj produkty do katalogu Sellnexo.</Typography.Paragraph><Form layout="vertical"><Form.Item label="Format pliku"><Select value={format} onChange={(value: CSVFormat) => { setFormat(value); preview(source, value, mapping); }} options={formatOptions} /><select aria-hidden="true" data-csv-format value={format} onChange={event => { const value = event.target.value as CSVFormat; setFormat(value); preview(source, value, mapping); }} style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}><option value="woocommerce">WooCommerce</option><option value="prestashop">PrestaShop</option><option value="custom">Własny format</option></select></Form.Item><Form.Item label="Plik z produktami"><Upload beforeUpload={file} maxCount={1} showUploadList><Button icon={<UploadOutlined />}>Wybierz plik CSV</Button></Upload></Form.Item></Form>{format === 'custom' && source && <Form layout="vertical"><Typography.Title level={5}>Dopasuj kolumny</Typography.Title><Space wrap>{fields.map(([field, label]) => <Form.Item key={field} label={label} style={{ minWidth: 200 }}><Select value={mapping[field] === undefined ? '' : String(mapping[field])} onChange={value => { const next = { ...mapping }; if (value === '') delete next[field]; else next[field] = Number(value); setMapping(next); preview(source, format, next); }} options={[{ value: '', label: field === 'sku' || field === 'name' ? 'Wybierz kolumnę' : 'Pomiń to pole' }, ...header.map((name, index) => ({ value: String(index), label: `${index + 1}. ${name}` }))]} /><select aria-hidden="true" data-csv-field={field} value={mapping[field] === undefined ? '' : String(mapping[field])} onChange={event => { const next = { ...mapping }; if (event.target.value === '') delete next[field]; else next[field] = Number(event.target.value); setMapping(next); preview(source, format, next); }} style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}><option value="">Wybierz kolumnę</option>{header.map((name, index) => <option key={index} value={index}>{`${index + 1}. ${name}`}</option>)}</select></Form.Item>)}</Space></Form>}{status && <Alert data-csv-status message={status} showIcon type={results.length ? 'warning' : 'info'} />}{running && <Progress percent={Math.round(progress)} status="active" />}{rows.length > 0 && <><div data-csv-rows style={{ display: 'none' }}>{rows.slice(0, 5).map(row => `${row.product.sku} ${row.product.name}`).join(' ')}</div><Table size="small" pagination={false} rowKey={(_, index) => String(index)} dataSource={rows.slice(0, 5).map(row => ({ sku: row.product.sku, name: row.product.name, price: row.product.regular_price ?? '-', stock: row.product.stock_quantity ?? '-' }))} columns={[{ title: 'SKU', dataIndex: 'sku' }, { title: 'Nazwa', dataIndex: 'name' }, { title: 'Cena PLN', dataIndex: 'price' }, { title: 'Stan', dataIndex: 'stock' }]} /></>}</Space></div></Modal>;
}

export default function IntegrationsDialogsAnt() {
  const [active, setActive] = useState<OpenDetail | null>(null);
  useEffect(() => { const open = (event: Event) => setActive((event as CustomEvent<OpenDetail>).detail); const listener = (event: Event) => { const detail = (event as CustomEvent<OpenDetail>).detail; if (detail?.kind) open(event); }; window.addEventListener('sellio:open-integration', listener); window.dispatchEvent(new Event('sellio:open-integration:ready')); return () => window.removeEventListener('sellio:open-integration', listener); }, []);
  const close = () => setActive(null);
  return <AdminAntProvider><StoreDialog kind="woocommerce" externalId={active?.kind === 'woocommerce' ? active.externalId : undefined} open={active?.kind === 'woocommerce'} onClose={close} /><StoreDialog kind="prestashop" externalId={active?.kind === 'prestashop' ? active.externalId : undefined} open={active?.kind === 'prestashop'} onClose={close} /><FakturowniaDialog open={active?.kind === 'fakturownia'} onClose={close} /><SubiektDialog open={active?.kind === 'subiekt'} onClose={close} /><CSVDialog open={active?.kind === 'csv'} onClose={close} /><MarketplaceDialog kind="allegro" open={active?.kind === 'allegro'} onClose={close} /><MarketplaceDialog kind="ebay" open={active?.kind === 'ebay'} onClose={close} /></AdminAntProvider>;
}
