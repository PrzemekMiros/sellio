import { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Collapse, ConfigProvider, Empty, Select, Space, Table, Typography, theme } from 'antd';
import type { TableColumnsType } from 'antd';
import { authenticatedFetch } from '../lib/auth';

type Channel = { key: string; type: string; name: string; logo?: string; configure: string; externalId?: string };
type Setting = { enabled?: boolean; loading?: boolean; saving?: boolean; error?: string; saved?: boolean };
const supported = new Set(['allegro', 'ebay', 'woocommerce', 'prestashop']);
function endpoint(row: Channel) {
  if (row.configure === 'allegro' || row.configure === 'ebay') return `/v1/admin/${row.configure}/product-sync`;
  return `/v1/admin/${row.configure === 'woocommerce' ? 'wordpress' : 'prestashop'}/stores/${encodeURIComponent(row.externalId || '')}/product-sync`;
}
export default function IntegrationSyncSettings({ channels, demo, loading, configure }: { channels: Channel[]; demo: boolean; loading: boolean; configure: (kind: string, id?: string) => void }) {
  const rows = useMemo(() => channels.filter(row => supported.has(row.configure)), [channels]);
  const identity = JSON.stringify(rows.map(row => [row.key, endpoint(row)]));
  const [settings, setSettings] = useState<Record<string, Setting>>({});
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const refresh = () => setReload(value => value + 1);
    window.addEventListener('sellio:integrations-changed', refresh);
    return () => window.removeEventListener('sellio:integrations-changed', refresh);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const entries = JSON.parse(identity) as [string, string][];
    setSettings(Object.fromEntries(entries.map(([id]) => [id, { loading: !demo }])));
    if (!demo) for (const [id, url] of entries) {
      void authenticatedFetch(url, { signal: controller.signal }).then(async response => {
        const data = await response.json();
        if (!response.ok || typeof data.enabled !== 'boolean') throw new Error(data.error || 'Nie udało się odczytać ustawienia.');
        if (!controller.signal.aborted) setSettings(current => ({ ...current, [id]: { enabled: data.enabled } }));
      }).catch(reason => {
        if (!controller.signal.aborted) setSettings(current => ({ ...current, [id]: { error: reason.message || 'Nie udało się odczytać ustawienia.' } }));
      });
    }
    return () => controller.abort();
  }, [identity, demo, reload]);
  async function save(row: Channel, enabled: boolean) {
    if (demo || settings[row.key]?.saving || typeof settings[row.key]?.enabled !== 'boolean') return;
    setSettings(current => ({ ...current, [row.key]: { ...current[row.key], saving: true, error: undefined, saved: false } }));
    try {
      const response = await authenticatedFetch(endpoint(row), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled }) });
      const data = await response.json();
      if (!response.ok || data.enabled !== enabled) throw new Error(data.error || 'Nie udało się zapisać ustawienia.');
      setSettings(current => ({ ...current, [row.key]: { enabled, saved: true } }));
      window.dispatchEvent(new Event('sellio:integrations-changed'));
    } catch (reason) {
      setSettings(current => ({ ...current, [row.key]: { ...current[row.key], saving: false, error: reason instanceof Error ? reason.message : 'Błąd zapisu.' } }));
    }
  }
  const baseColumns: TableColumnsType<Channel> = [
    { title: 'Typ', width: 200, render: (_, row) => <Space size={10}>{row.logo && <span className="grid h-8 w-12 place-items-center rounded bg-white p-1"><img src={row.logo} alt="" className="max-h-6 max-w-full object-contain" /></span>}<Typography.Text>{row.type}</Typography.Text></Space> },
    { title: 'Nazwa', dataIndex: 'name', render: value => <Typography.Text strong>{value}</Typography.Text> },
  ];
  function content(kind: 'stock' | 'price' | 'orders') {
    const columns: TableColumnsType<Channel> = [...baseColumns, {
      title: 'Opcje', width: 400,
      render: (_, row) => {
        const state = settings[row.key] || {};
        if (kind === 'orders') return <Select
          className="w-full"
          aria-label={`Pobieranie zamówień: ${row.name}`}
          value="integration"
          disabled={demo}
          options={[
            { value: 'integration', label: 'Według ustawień połączenia' },
            { value: 'configure', label: 'Zmień ustawienia połączenia…' },
          ]}
          onSelect={value => { if (value === 'configure') configure(row.configure, row.externalId); }}
        />;
        return <div className="flex flex-col gap-2">
          <Select className="w-full" aria-label={`${kind === 'stock' ? 'Synchronizacja stanów' : 'Synchronizacja cen'}: ${row.name}`} placeholder={demo ? 'Podgląd demo' : 'Wczytywanie ustawienia'}
            value={typeof state.enabled === 'boolean' ? (state.enabled ? 'enabled' : 'disabled') : undefined}
            loading={state.loading || state.saving} disabled={demo || state.loading || state.saving || typeof state.enabled !== 'boolean'}
            options={[{ value: 'enabled', label: 'Zezwalaj na synchronizację produktów' }, { value: 'disabled', label: 'Synchronizacja produktów wyłączona' }]}
            onChange={value => void save(row, value === 'enabled')} />
          {state.error && <Alert type="error" showIcon message={state.error} action={<Button size="small" onClick={() => setReload(value => value + 1)}>Odśwież</Button>} />}
          {state.saved && <Typography.Text type="success" role="status">Zapisano ustawienie stanów i cen.</Typography.Text>}
        </div>;
      },
    }];
    return <div className="flex flex-col gap-4">
      <Typography.Paragraph type="secondary" className="mb-0!">
        {kind === 'orders' ? 'Sklepy przekazują zamówienia przez konektor. Opcje dla marketplace znajdziesz w konfiguracji konta.' : 'Stany i ceny korzystają ze wspólnego przełącznika synchronizacji produktów. Zmiana tutaj obowiązuje w obu sekcjach. Włączenie zezwala na operacje; nie uruchamia automatycznie importu ani harmonogramu.'}
      </Typography.Paragraph>
      {kind === 'stock' && <Typography.Link href={demo ? '/demo/produkty/import-eksport' : '/admin/produkty/import-eksport'}>Źródło stanów ustawisz w Import/Eksport</Typography.Link>}
      {demo && <Alert type="info" showIcon message="Podgląd ustawień. Zmiany są dostępne po podłączeniu rzeczywistych kont." />}
      <Table<Channel> size="middle" rowKey="key" columns={columns} dataSource={rows} loading={loading} pagination={false} scroll={{ x: 760 }} locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Brak podłączonych sklepów i marketplace obsługujących te ustawienia." /> }} />
    </div>;
  }
  return <ConfigProvider theme={{ inherit: false, algorithm: theme.defaultAlgorithm, components: { Collapse: { headerBg: '#ffffff', contentBg: '#ffffff' } } }}><div className="mt-4 flex flex-col gap-3">
    {([{ key: 'stock', title: 'Synchronizacja stanów' }, { key: 'price', title: 'Synchronizacja cen' }, { key: 'orders', title: 'Pobieranie zamówień' }] as const).map(section =>
      <Collapse key={section.key} defaultActiveKey={[]} expandIconPosition="end" items={[{ key: section.key, label: <Typography.Text strong>{section.title}</Typography.Text>, children: content(section.key) }]} />)}
  </div></ConfigProvider>;
}
