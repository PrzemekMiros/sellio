import { useEffect, useMemo, useState } from 'react';
import { Alert, Badge, Button, Card, Checkbox, Collapse, ConfigProvider, Descriptions, Empty, Form, Result, Select, Space, Spin, Steps, Tag, Typography, theme } from 'antd';
import { CheckCircleOutlined, CloudDownloadOutlined, ReloadOutlined, SettingOutlined } from '@ant-design/icons';
import AdminAntProvider from './ui/AdminAntProvider';
import { authenticatedFetch, databaseFetch, isDemo } from '../lib/auth';

type Provider = 'woocommerce' | 'prestashop';
type InventorySettings = { inventory_source?: string; sync_stock?: boolean };
type Store = { id: string; external_id: string; provider: Provider; name: string; site_url: string; credentials: { backend_url?: string; inventory_sync?: InventorySettings } };
type Category = { id: string | number; name: string };
type ImportValues = { scope: 'all' | 'categories'; mode: 'incremental' | 'full'; categories?: string[] };
type SyncValues = { inventory_source: string; sync_stock: boolean };

const providerMeta = (provider: Provider) => provider === 'prestashop' ? { name: 'PrestaShop', short: 'PS' } : { name: 'WooCommerce', short: 'WOO' };
const errorMessage = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;

async function readJson(response: Response) {
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error || 'Nie udało się wykonać operacji.');
  return data;
}

function ProductImportExportContent() {
  const { token } = theme.useToken();
  const demo = isDemo();
  const [stores, setStores] = useState<Store[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [categories, setCategories] = useState<Record<string, Category[]>>({});
  const [categoryLoading, setCategoryLoading] = useState<Record<string, boolean>>({});
  const [categoryErrors, setCategoryErrors] = useState<Record<string, string>>({});
  const [importing, setImporting] = useState<Record<string, boolean>>({});
  const [feedback, setFeedback] = useState<Record<string, { type: 'success' | 'error' | 'info'; text: string }>>({});
  const [syncFeedback, setSyncFeedback] = useState('');

  const loadCategories = async (store: Store) => {
    if (demo) return;
    setCategoryLoading(current => ({ ...current, [store.id]: true }));
    setCategoryErrors(current => ({ ...current, [store.id]: '' }));
    try {
      const backend = String(store.credentials?.backend_url || location.origin).replace(/\/$/, '');
      const response = await authenticatedFetch(`${backend}/v1/admin/${store.provider === 'prestashop' ? 'prestashop' : 'wordpress'}/stores/${encodeURIComponent(store.external_id)}/categories`);
      const data = await readJson(response);
      if (!Array.isArray(data?.categories)) throw new Error('Nieprawidłowa odpowiedź listy kategorii.');
      setCategories(current => ({ ...current, [store.id]: data.categories.map((item: Category) => ({ id: String(item.id), name: String(item.name) })) }));
    } catch (reason) {
      setCategoryErrors(current => ({ ...current, [store.id]: errorMessage(reason, 'Nie udało się pobrać kategorii.') }));
    } finally { setCategoryLoading(current => ({ ...current, [store.id]: false })); }
  };

  const loadStores = async () => {
    setLoading(true); setError('');
    try {
      const activeResponse = await authenticatedFetch('/v1/admin/integrations/stores');
      const activeStores = await readJson(activeResponse);
      if (!Array.isArray(activeStores)) throw new Error('Nieprawidłowa odpowiedź aktywnych integracji.');
      const activeIds = new Set(activeStores.map((store: { id: string }) => store.id));
      const response = await databaseFetch('stores?provider=in.(woocommerce,prestashop)&select=id,external_id,provider,name,site_url,credentials&order=updated_at.desc');
      const records = await readJson(response);
      if (!Array.isArray(records)) throw new Error('Nieprawidłowa odpowiedź listy sklepów.');
      const seen = new Set<string>();
      const nextStores = records.filter((store: Store) => store?.id && activeIds.has(store.id) && store.external_id && (store.provider === 'woocommerce' || store.provider === 'prestashop') && !seen.has(store.id) && seen.add(store.id));
      setStores(nextStores);
      nextStores.forEach(store => void loadCategories(store));
    } catch (reason) { setError(errorMessage(reason, 'Nie udało się pobrać zapisanych integracji.')); }
    finally { setLoading(false); }
  };

  useEffect(() => {
    void loadStores();
    const refresh = () => void loadStores();
    window.addEventListener('sellio:integrations-changed', refresh);
    return () => window.removeEventListener('sellio:integrations-changed', refresh);
  }, []);

  const syncStoreOptions = useMemo(() => stores.map(store => ({ value: store.id, label: `${store.name} · ${providerMeta(store.provider).name}` })), [stores]);

  const importStore = async (store: Store, values: ImportValues) => {
    if (demo) return;
    setImporting(current => ({ ...current, [store.id]: true }));
    setFeedback(current => ({ ...current, [store.id]: { type: 'info', text: 'Pobieranie katalogu…' } }));
    try {
      const backend = String(store.credentials?.backend_url || location.origin).replace(/\/$/, '');
      const path = store.provider === 'prestashop' ? 'prestashop' : 'wordpress';
      const response = await authenticatedFetch(`${backend}/v1/admin/${path}/stores/${encodeURIComponent(store.external_id)}/catalog/import`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: store.provider !== 'prestashop' && values.scope === 'categories' ? 'full' : values.mode || 'full', category_ids: values.scope === 'categories' ? values.categories || [] : [] }) });
      const data = await readJson(response);
      if (data.job) {
        setFeedback(current => ({ ...current, [store.id]: { type: 'info', text: `Import dodano do kolejki. Postęp i wynik znajdziesz w Centrum zadań. Zadanie: ${data.job.id}.` } }));
        return;
      }
      const message = data.mode === 'incremental' ? `Gotowe. Pobrano ${data.imported} nowych lub zmienionych produktów.` : `Gotowe. Pobrano ${data.imported} produktów w ${data.pages} partiach${data.removed ? ` i usunięto ${data.removed} nieaktualnych pozycji.` : ''}`;
      setFeedback(current => ({ ...current, [store.id]: { type: 'success', text: values.scope === 'categories' && values.categories?.length ? `${message} Zakres: ${values.categories.length} kategorii.` : message } }));
    } catch (reason) { setFeedback(current => ({ ...current, [store.id]: { type: 'error', text: errorMessage(reason, 'Nie udało się zaimportować katalogu.') } })); }
    finally { setImporting(current => ({ ...current, [store.id]: false })); }
  };

  const saveSync = async (values: SyncValues) => {
    setSyncFeedback('Zapisywanie zasad…');
    try {
      const store = stores.find(item => item.id === values.inventory_source);
      if (!store) throw new Error('Wybierz aktywny sklep źródłowy.');
      for (const previous of stores.filter(item => item.id !== store.id && item.credentials?.inventory_sync)) {
        const cleared = await databaseFetch(`stores?id=eq.${encodeURIComponent(previous.id)}&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ credentials: { ...previous.credentials, inventory_sync: null } }) });
        await readJson(cleared);
      }
      const settings = { inventory_source: store.id, sync_stock: values.sync_stock === true };
      const response = await databaseFetch(`stores?id=eq.${encodeURIComponent(store.id)}&select=id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ credentials: { ...store.credentials, inventory_sync: settings } }) });
      const data = await readJson(response);
      if (!Array.isArray(data) || !data.length) throw new Error('Nie udało się zapisać zasad synchronizacji.');
      setStores(current => current.map(item => item.id === store.id
        ? { ...item, credentials: { ...item.credentials, inventory_sync: settings } }
        : item.credentials?.inventory_sync ? { ...item, credentials: { ...item.credentials, inventory_sync: undefined } } : item));
      setSyncFeedback('Zasady synchronizacji zostały zapisane.');
    } catch (reason) { setSyncFeedback(errorMessage(reason, 'Nie udało się zapisać zasad synchronizacji.')); }
  };

  if (loading) return <Card data-catalog-state><Space><Spin size="small" />Pobieranie zapisanych integracji…</Space></Card>;
  if (error) return <Result status="error" title="Nie udało się wczytać importu produktów" subTitle={error} extra={<Button type="primary" icon={<ReloadOutlined />} onClick={() => void loadStores()}>Spróbuj ponownie</Button>} />;
  if (!stores.length) return <Card data-catalog-state><Empty description="Brak integracji obsługujących import produktów"><Button type="primary" href="/admin/integracje">Przejdź do integracji</Button></Empty></Card>;

  return <div className="grid min-w-0 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]" data-catalog-accordions aria-live="polite">
    <aside className="min-w-0 xl:sticky xl:top-6 xl:col-start-2 xl:row-start-1">
    <ConfigProvider theme={{ components: { Steps: { iconSize: token.controlHeightLG, iconFontSize: token.fontSizeLG, titleLineHeight: token.lineHeightLG, descriptionMaxWidth: 260, colorText: token.colorText, colorTextDescription: token.colorTextSecondary, colorTextDisabled: token.colorTextSecondary, colorSplit: token.colorBorderSecondary } } }}>
      <Card
        title={<Space size={token.marginSM} align="start"><CloudDownloadOutlined style={{ color: token.colorPrimary, fontSize: token.fontSizeXL, marginTop: token.marginXXS }} /><span><Typography.Title level={4} style={{ margin: 0, fontSize: token.fontSizeHeading4, lineHeight: token.lineHeightHeading4 }}>Import produktów</Typography.Title><Typography.Text type="secondary" style={{ display: 'block', marginTop: token.marginXXS, fontSize: token.fontSizeSM }}>Synchronizuj katalog z połączonym sklepem</Typography.Text></span></Space>}
        classNames={{ title: 'whitespace-normal!' }}
        styles={{ header: { padding: `${token.paddingLG}px ${token.paddingLG}px`, minHeight: token.controlHeightLG + token.paddingSM }, body: { padding: `${token.paddingXL}px ${token.paddingLG}px ${token.paddingLG}px`, background: token.colorBgContainer } }}
      >
        <div className="mb-5"><Badge status="success" text={`${stores.length} ${stores.length === 1 ? 'połączony sklep' : 'połączone sklepy'}`} /></div>
        <Steps
          current={0}
          direction="vertical"
          items={[
            { title: <Typography.Text strong style={{ fontSize: token.fontSizeLG }}>Wybierz sklep</Typography.Text>, description: <Typography.Text type="secondary">Wybierz połączony sklep, z którego pobierzesz produkty.</Typography.Text> },
            { title: <Typography.Text style={{ fontSize: token.fontSizeLG }}>Ustal zakres</Typography.Text>, description: <Typography.Text type="secondary">Zdecyduj, czy pobrać zmiany, czy cały katalog.</Typography.Text> },
            { title: <Typography.Text style={{ fontSize: token.fontSizeLG }}>Uruchom import</Typography.Text>, description: <Typography.Text type="secondary">Sprawdź ustawienia i rozpocznij import produktów.</Typography.Text> },
          ]}
        />
        <Typography.Text type="secondary" style={{ display: 'block', marginTop: token.marginLG }}>Wybierz kartę sklepu, ustaw zakres danych i uruchom import.</Typography.Text>
      </Card>
    </ConfigProvider>
    </aside>
    <div className="flex min-w-0 flex-col gap-6 xl:col-start-1 xl:row-start-1">
    <Space direction="vertical" size={token.marginSM} style={{ width: '100%' }}>
      {stores.map(store => {
        const meta = providerMeta(store.provider); const isImporting = Boolean(importing[store.id]); const categoryOptions = (categories[store.id] || []).map(category => ({ value: String(category.id), label: category.name }));
        return <Card key={store.id} data-store-id={store.id} title={<Space size={token.marginSM} align="center"><Tag color={store.provider === 'prestashop' ? 'blue' : 'purple'} style={{ fontSize: token.fontSizeSM, paddingInline: token.paddingSM }}>{meta.short}</Tag><Typography.Title level={4} style={{ margin: 0, fontSize: token.fontSizeHeading4 }}>{store.name}</Typography.Title></Space>} extra={<Typography.Text type="secondary" ellipsis={{ tooltip: `${meta.name} · ${store.site_url}` }} style={{ maxWidth: 360 }}>{meta.name} · {store.site_url}</Typography.Text>} styles={{ header: { padding: `${token.paddingLG}px ${token.paddingLG}px` }, body: { padding: `${token.paddingXL}px ${token.paddingLG}px ${token.paddingLG}px` } }}>
          <Collapse defaultActiveKey={[]} expandIconPosition="start" ghost items={[{ key: store.id, label: <Space size={token.marginSM}><SettingOutlined style={{ color: token.colorPrimary, fontSize: token.fontSizeLG }} /><Typography.Text strong style={{ fontSize: token.fontSizeLG }}>Ustawienia importu</Typography.Text></Space>, children: <Form layout="vertical" initialValues={{ mode: 'full', scope: 'all', categories: [] }} onFinish={values => void importStore(store, values)}>
            <Descriptions className="mb-6!" size="small" column={{ xs: 1, lg: 2 }} items={[{ key: 'system', label: 'System', children: meta.name }, { key: 'id', label: 'ID połączenia', children: store.external_id }, { key: 'url', label: 'Adres sklepu', children: store.site_url }]} />
            <div className="grid grid-cols-1 gap-x-6 md:grid-cols-2">
            <Form.Item noStyle shouldUpdate={(previous, current) => previous.scope !== current.scope}>
              {({ getFieldValue }) => store.provider === 'prestashop' || getFieldValue('scope') !== 'categories' ? (
                <Form.Item name="mode" label="Sposób odczytu">
                  <Select options={[{ value: 'full', label: 'Pełny odczyt produktów' }, { value: 'incremental', label: 'Tylko nowe i zmienione produkty' }]} />
                </Form.Item>
              ) : null}
            </Form.Item>
            <Form.Item name="scope" label="Produkty do pobrania"><Select options={[{ value: 'all', label: 'Wszystkie produkty' }, { value: 'categories', label: 'Produkty z wybranych kategorii' }]} /></Form.Item>
            </div>
            <Form.Item noStyle shouldUpdate={(previous, current) => previous.scope !== current.scope}>
              {({ getFieldValue }) => getFieldValue('scope') === 'categories' ? <Form.Item name="categories" label="Kategorie do importu" rules={[{ required: true, type: 'array', min: 1, max: 100, message: 'Wybierz od 1 do 100 kategorii.' }]} extra="Pobierz produkty przypisane do przynajmniej jednej wybranej kategorii. Podkategorie wybierz osobno. Ten zakres jest odczytywany w całości, także po zmianie przypisania produktu.">
                <Select mode="multiple" allowClear optionFilterProp="label" placeholder="Wybierz kategorie" loading={categoryLoading[store.id]} disabled={Boolean(categoryErrors[store.id])} options={categoryOptions} />
              </Form.Item> : null}
            </Form.Item>
            {demo && <Alert className="mb-5!" type="info" showIcon message="Podgląd importu" description="W wersji demo możesz sprawdzić ustawienia. Import ze sklepu jest dostępny na rzeczywistym koncie." />}
            {!demo && categoryErrors[store.id] && <Alert className="mb-4!" type="warning" showIcon message={categoryErrors[store.id]} action={<Button size="small" icon={<ReloadOutlined />} onClick={() => void loadCategories(store)}>Ponów</Button>} />}
            <Button type="primary" htmlType="submit" loading={isImporting} disabled={demo || categoryLoading[store.id]} icon={<CloudDownloadOutlined />} className="mt-2">Importuj produkty</Button>
            {feedback[store.id] && <Alert type={feedback[store.id].type} showIcon message={feedback[store.id].text} style={{ marginTop: token.marginLG }} />}
          </Form> }]} />
        </Card>;
      })}
    </Space>
    <Card title={<Space size={token.marginSM}><SettingOutlined style={{ color: token.colorPrimary, fontSize: token.fontSizeXL }} /><Typography.Title level={4} style={{ margin: 0, fontSize: token.fontSizeHeading4 }}>Synchronizacja stanów między kanałami</Typography.Title></Space>} extra={<Tag color="processing" style={{ fontSize: token.fontSizeSM }}>{demo ? 'DEMO' : 'Synchronizacja'}</Tag>} styles={{ header: { padding: `${token.paddingLG}px ${token.paddingLG}px` }, body: { padding: `${token.paddingXL}px ${token.paddingLG}px ${token.paddingLG}px` } }}>
      <Alert className="block! mb-6!" type="info" showIcon message="Zmiana stanu w sklepie źródłowym uruchamia synchronizację" description="Po zakupie lub ręcznej zmianie stanu konektor ponownie odczytuje WooCommerce albo PrestaShop. Sellnexo przekazuje bieżącą ilość do pozostałych połączonych sklepów i aktywnych ofert Allegro oraz eBay. Produkt musi zarządzać stanem i mieć unikalny SKU w danym kanale. Włącz synchronizację produktów w każdym sklepie docelowym i marketplace’ie." />
      <Form layout="vertical" initialValues={{ inventory_source: stores.find(store => store.credentials?.inventory_sync?.sync_stock)?.id || stores[0]?.id, sync_stock: stores.find(store => store.credentials?.inventory_sync?.sync_stock)?.credentials.inventory_sync?.sync_stock === true }} onFinish={saveSync}>
        <Form.Item name="inventory_source" label="Główny magazyn" rules={[{ required: true, message: 'Wybierz sklep źródłowy.' }]}><Select size="middle" options={syncStoreOptions} disabled={loading || !stores.length} /></Form.Item>
        <Form.Item name="sync_stock" valuePropName="checked"><Checkbox>Przekazuj stany do połączonych sklepów i marketplace’ów</Checkbox></Form.Item>
        <Button type="primary" htmlType="submit" disabled={loading || !stores.length} icon={<CheckCircleOutlined />} style={{ marginTop: token.marginSM, background: token.colorPrimary, borderColor: token.colorPrimary, color: token.colorTextLightSolid }}>Zapisz zasady synchronizacji</Button>
      </Form>
      {syncFeedback && <Alert type={syncFeedback.includes('zapisane') ? 'success' : 'info'} showIcon message={syncFeedback} style={{ marginTop: token.marginLG }} />}
    </Card>
    </div>
  </div>;
}

export default function ProductImportExport() { return <AdminAntProvider><ProductImportExportContent /></AdminAntProvider>; }
