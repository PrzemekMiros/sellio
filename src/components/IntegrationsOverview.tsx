import { cloneElement, isValidElement, useCallback, useEffect, useMemo, useState, type HTMLAttributes } from 'react';
import { createPortal } from 'react-dom';
import { Alert, Button, Card, Empty, Input, Modal, Space, Table, Tag, Typography, theme } from 'antd';
import type { TableColumnsType } from 'antd';
import { PlusOutlined, SearchOutlined, SettingOutlined } from '@ant-design/icons';
import AdminAntProvider from './ui/AdminAntProvider';
import { authenticatedFetch } from '../lib/auth';
import './integrations-overview.css';
import SlackSettings, { slackRequest } from './SlackSettings';
import type { SlackStatus } from '../lib/slack-events';

type Store = { id: string; external_id: string; provider: 'fakturownia' | 'woocommerce' | 'prestashop' | 'csv' | 'subiekt'; name: string; site_url: string };
type AllegroState = { connected: boolean; reconnect?: boolean; account?: { login?: string } | null };
type EbayState = { connected: boolean; reconnect?: boolean; account?: { username?: string; marketplace?: string } | null };
type Integration = { id: string; name: string; type: string; mark?: string; logo?: string; ready?: boolean };
type Row = { key: string; type: string; typeClass: string; name: string; mark?: string; logo?: string; read: string[]; write: string[]; configure: 'allegro' | 'ebay' | 'slack' | Store['provider']; externalId?: string };

// Provider logos and their cards retain a light surface in either page theme.
const lightTokens = theme.getDesignToken({ algorithm: theme.defaultAlgorithm });
const lightCardTokens = {
  '--surface': lightTokens.colorBgContainer,
  '--paper': lightTokens.colorBgContainer,
  '--text': lightTokens.colorText,
  '--muted': lightTokens.colorTextSecondary,
  '--border': lightTokens.colorBorder,
  '--list-header': lightTokens.colorFillAlter,
  background: lightTokens.colorBgContainer,
  color: lightTokens.colorText,
} as React.CSSProperties;

const integrations: Integration[] = [
  { id: 'subiekt', name: 'Subiekt GT', type: 'Magazyn InsERT GT 1.89', mark: 'GT', ready: true },
  { id: 'csv', name: 'Produkty bez sklepu', type: 'Import pliku CSV', mark: 'CSV', ready: true },
  { id: 'woocommerce', name: 'WooCommerce', type: 'Sklep WordPress', logo: '/brands/woocommerce.svg', ready: true },
  { id: 'prestashop', name: 'PrestaShop', type: 'Sklep internetowy', logo: '/brands/prestashop.svg', ready: true },
  { id: 'allegro', name: 'Allegro', type: 'Marketplace', logo: '/brands/allegro.ico', ready: true },
  { id: 'ebay', name: 'eBay', type: 'Marketplace', logo: '/brands/ebay-logo.svg', ready: true },
  { id: 'erli', name: 'ERLI.pl', type: 'Marketplace', mark: 'ERLI' },
  { id: 'inpost', name: 'InPost', type: 'Dostawy', mark: 'InPost' },
  { id: 'apaczka', name: 'Apaczka', type: 'Dostawy', logo: '/brands/apaczka.svg' },
  { id: 'dpd', name: 'DPD', type: 'Dostawy', mark: 'dpd' },
  { id: 'furgonetka', name: 'Furgonetka', type: 'Dostawy', mark: 'Furgonetka' },
  { id: 'fakturownia', name: 'Fakturownia', type: 'Faktury', logo: '/brands/fakturownia.png', ready: true },
  { id: 'slack', name: 'Slack', type: 'Powiadomienia', logo: '/brands/slack-logo.svg', ready: true },
];

function uniqueStores(stores: Store[]) {
  return stores.filter((store, index, list) => list.findIndex(item => item.id === store.id) === index);
}

function ProviderTag({ label, logo }: { label: string; logo?: string }) {
  return <Tag className="!m-0 inline-flex min-h-10 items-center whitespace-nowrap !px-3 !py-1.5 !text-base font-medium" bordered><Space align="center" size="small">{logo && <img src={logo} alt="" width={24} height={24} className="h-6 w-6 object-contain" />}<span>{label}</span></Space></Tag>;
}

function IntegrationPickerModal({ open, visible, query, feedback, visualTokens, token, onQuery, onChoose, onClose }: { open: boolean; visible: Integration[]; query: string; feedback: string; visualTokens: React.CSSProperties; token: any; onQuery: (value: string) => void; onChoose: (item: Integration) => void; onClose: () => void }) {
  useEffect(() => {
    if (!open) return;
    const legacy = document.querySelectorAll('#integration-picker.integration-picker');
    legacy.forEach(element => element.setAttribute('id', 'integration-picker-legacy'));
    const modal = document.querySelector('.integration-picker-modal-wrap .ant-modal');
    modal?.setAttribute('id', 'integration-picker');
    modal?.setAttribute('aria-label', 'Wybierz system do połączenia');
  }, [open]);

  return <Modal open={open} onCancel={onClose} footer={null} closable={false} title={<span className="integration-picker-accessible-title">Wybierz system do połączenia</span>} modalRender={node => isValidElement(node) ? cloneElement(node as React.ReactElement<{ id?: string }>, { id: 'integration-picker' }) : node} width={1040} wrapClassName="integration-picker-modal-wrap" className="integration-picker-modal" destroyOnHidden>
    <div className="integration-picker-panel flex flex-col min-h-0" style={{ ...visualTokens, maxHeight: 'min(820px, 100%)', overflow: 'hidden', border: `1px solid ${token.colorBorder}`, borderRadius: token.borderRadiusLG, background: token.colorBgElevated, boxShadow: token.boxShadowSecondary }}>
      <header><div><span className="eyebrow">CENTRUM INTEGRACJI</span><Typography.Title id="integration-picker-title-ant" level={2}>Wybierz system do połączenia</Typography.Title><Typography.Paragraph>Połącz kanał sprzedaży, sklep, dostawy lub fakturowanie z Sellio.</Typography.Paragraph></div><Button className="integration-picker-close" type="text" aria-label="Zamknij" onClick={onClose}>×</Button></header>
      <label className="integration-picker-search"><SearchOutlined /><Input className="!items-center" type="search" autoFocus allowClear value={query} onChange={event => onQuery(event.target.value)} placeholder="Szukaj integracji" aria-label="Szukaj integracji" variant="borderless" /></label>
      <div className="integration-picker-grid" data-integration-grid>{visible.map(item => <Button key={item.id} className="integration-choice" data-integration-choice={item.id} aria-label={`${item.name} - ${item.type}${item.ready ? '' : ', wkrótce'}`} onClick={() => onChoose(item)} style={lightCardTokens}><span className={`integration-choice-logo integration-choice-logo-${item.id}`}>{item.logo ? <img src={item.logo} alt="" /> : <strong>{item.mark}</strong>}</span><span className="integration-choice-copy grid gap-[var(--space-1)] pt-3.25 pr-3.25 pb-1.25 pl-3.25"><strong>{item.name}</strong><small>{item.type}</small></span><span className={`integration-choice-state${item.ready ? ' ready' : ''}`}>{item.ready ? 'Połącz' : 'Wkrótce'}</span></Button>)}</div>
      {feedback && <p className="integration-picker-feedback" role="status">{feedback}</p>}
    </div>
  </Modal>;
}

function IntegrationsOverviewContent() {
  const { token } = theme.useToken();
  const [slack, setSlack] = useState<SlackStatus>();
  const [slackOutcome, setSlackOutcome] = useState<string>();
  const [slackOpen, setSlackOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [feedback, setFeedback] = useState('');
  const [stores, setStores] = useState<Store[]>([]);
  const [allegro, setAllegro] = useState<AllegroState>({ connected: false });
  const [ebay, setEbay] = useState<EbayState>({ connected: false });
  const [loading, setLoading] = useState(true);
  const [errors, setErrors] = useState<string[]>([]);

  const openDialog = useCallback((kind: string, externalId?: string) => {
    if (kind === 'slack') { setSlackOpen(true); return; }
    window.dispatchEvent(new CustomEvent('sellio:open-integration', { detail: { kind, externalId } }));
  }, []);

  const load = useCallback(async () => {
    setLoading(true); setErrors([]);
    const read = async (path: string) => { const response = await authenticatedFetch(path); if (!response.ok) throw new Error(path); return response.json(); };
    const results = await Promise.allSettled([read('/v1/admin/integrations/stores'), read('/v1/admin/allegro/status'), read('/v1/admin/ebay/status'), slackRequest()]);
    const [storeResult, allegroResult, ebayResult, slackResult] = results;
    const nextErrors: string[] = [];
    setStores(storeResult.status === 'fulfilled' && Array.isArray(storeResult.value) ? uniqueStores(storeResult.value) : []);
    if (storeResult.status === 'rejected' || !Array.isArray(storeResult.value)) nextErrors.push('Nie udało się sprawdzić sklepów.');
    if (allegroResult.status === 'fulfilled') setAllegro({ ...allegroResult.value, connected: allegroResult.value.connected === true && !allegroResult.value.reconnect });
    else nextErrors.push('Nie udało się odczytać statusu Allegro.');
    if (ebayResult.status === 'fulfilled') setEbay({ ...ebayResult.value, connected: ebayResult.value.connected === true && !ebayResult.value.reconnect });
    else nextErrors.push('Nie udało się odczytać statusu eBay.');
    if (slackResult.status === 'fulfilled') setSlack(slackResult.value);
    else nextErrors.push('Nie udało się odczytać ustawień Slacka.');
    setErrors(nextErrors); setLoading(false);
  }, []);

  useEffect(() => {
    const url = new URL(location.href);
    const outcome = url.searchParams.get('slack');
    if (outcome && ['connected', 'cancelled', 'failed'].includes(outcome)) {
      setSlackOutcome(outcome);
      setSlackOpen(true);
      url.searchParams.delete('slack');
      history.replaceState(history.state, '', url);
    }
    void load();
    const onChanged = () => void load();
    const onAllegro = (event: Event) => setAllegro((event as CustomEvent<AllegroState>).detail);
    const onEbay = (event: Event) => setEbay((event as CustomEvent<EbayState>).detail);
    window.addEventListener('sellio:integrations-changed', onChanged);
    window.addEventListener('sellio:allegro-status', onAllegro);
    window.addEventListener('sellio:ebay-status', onEbay);
    return () => { window.removeEventListener('sellio:integrations-changed', onChanged); window.removeEventListener('sellio:allegro-status', onAllegro); window.removeEventListener('sellio:ebay-status', onEbay); };
  }, [load]);

  const connected = stores.length + Number(allegro.connected) + Number(ebay.connected) + Number(!!slack?.connected);
  const rows = useMemo<Row[]>(() => {
    const next: Row[] = [];
    if (allegro.connected) next.push({ key: 'allegro', type: 'Allegro', typeClass: 'allegro-type', logo: '/brands/allegro.ico', name: allegro.account?.login || 'Konto Allegro', read: ['Oferty', 'Statusy'], write: ['Oferty', 'Stany'], configure: 'allegro' });
    if (ebay.connected) next.push({ key: 'ebay', type: 'eBay', typeClass: 'ebay-type', logo: '/brands/ebay-logo.svg', name: ebay.account?.username || 'Konto eBay', read: ['Oferty', 'Zamówienia'], write: ['Oferty', 'Stany'], configure: 'ebay' });
    if (slack?.connected) next.push({ key: 'slack', type: 'Slack', typeClass: 'slack-type', logo: '/brands/slack-logo.svg', name: slack.channel ? [slack.team, slack.channel].filter(Boolean).join(' · ') : 'Powiadomienia Slack', read: ['Brak'], write: ['Centrum zadań'], configure: 'slack' });
    stores.forEach(store => {
      const meta = store.provider === 'subiekt' ? ['Subiekt GT', 'GT', 'csv-type'] : store.provider === 'csv' ? ['Produkty bez sklepu', 'CSV', 'csv-type'] : store.provider === 'fakturownia' ? ['Fakturownia', 'F', 'fakturownia-type'] : store.provider === 'prestashop' ? ['PrestaShop', 'PS', 'prestashop-type'] : ['WooCommerce', 'WOO', 'woo-type'];
      const logos: Partial<Record<Store['provider'], string>> = { woocommerce: '/brands/woocommerce.svg', prestashop: '/brands/prestashop.svg', fakturownia: '/brands/fakturownia.png' };
      next.push({ key: store.id, type: meta[0], typeClass: meta[2], mark: meta[1], logo: logos[store.provider], name: store.name, read: store.provider === 'fakturownia' ? ['Faktury', 'Klienci'] : ['Produkty', 'Ceny', 'Stany'], write: store.provider === 'subiekt' ? ['Brak'] : store.provider === 'csv' ? ['Brak - import CSV'] : store.provider === 'fakturownia' ? ['Faktury'] : ['Zamówienia', 'Statusy'], configure: store.provider, externalId: store.external_id });
    });
    return next;
  }, [allegro, ebay, stores, slack]);

  const columns: TableColumnsType<Row> = [
    { title: 'Typ', dataIndex: 'type', render: (value: string, row) => <ProviderTag label={value} logo={row.logo} /> },
    { title: 'Nazwa', dataIndex: 'name', render: (value: string) => <Typography.Text strong>{value}</Typography.Text> },
    { title: 'Pobierane dane', dataIndex: 'read', render: (values: string[]) => <Space wrap size={[4, 4]}>{values.map(value => <Tag key={value} color="success">{value}</Tag>)}</Space> },
    { title: 'Wysyłane dane', dataIndex: 'write', render: (values: string[]) => <Space wrap size={[4, 4]}>{values.map(value => <Tag key={value} color={value.startsWith('Brak') ? undefined : 'processing'}>{value}</Tag>)}</Space> },
    { title: 'Akcje', key: 'actions', align: 'right', render: (_, row) => <Button type="link" icon={<SettingOutlined />} className="integration-configure" data-integration-configure={row.configure} data-integration-store-id={row.externalId} onClick={() => openDialog(row.configure, row.externalId)}>Konfiguruj</Button> },
  ];

  const visible = integrations.filter(item => `${item.name} ${item.type}`.toLocaleLowerCase('pl').includes(query.trim().toLocaleLowerCase('pl')));
  const choose = (item: Integration) => {
    if (item.id === 'slack' && !slack) { setFeedback(loading ? 'Trwa pobieranie ustawień.' : 'Odśwież ustawienia integracji.'); return; }
    if (item.ready) { setPickerOpen(false); setQuery(''); openDialog(item.id); }
    else setFeedback(`${item.name} będzie dostępna wkrótce.`);
  };
  const emptyMessage = loading ? 'Sprawdzanie aktywnych integracji…' : errors.length ? 'Nie udało się potwierdzić wszystkich połączeń.' : 'Brak aktywnych integracji. Kliknij „Dodaj integrację”, aby połączyć pierwszy system.';

  const visualTokens = { '--integration-radius': `${token.borderRadiusLG}px` } as React.CSSProperties;
  return <div className="integration-ant-overview min-w-0">
    <Card className="integration-overview" styles={{ body: { padding: 0 } }}>
      <div className="integration-map">
        <div className="integration-core max-w-full px-6 py-4 sm:px-10" style={lightCardTokens}>
          <img src="/logo-sellnexo-dark.png" alt="Sellnexo" width={208} height={50} className="h-auto w-44" />
        </div>
        <div className="integration-wires absolute top-[104px] w-[min(440px,_62%)] h-[66px] [@media(max-width:620px)]:w-[68%]" data-integration-wires aria-hidden="true" hidden={!connected}><i /><i /><i /></div>
        <div className="integration-nodes" data-current-integration-nodes>
          {rows.map(row => <Card key={row.key} style={lightCardTokens} className={`integration-node integration-card ${row.typeClass.replace('-type', '-node')}`} size="small" variant="outlined" styles={{ body: { display: 'grid', placeItems: 'center', alignContent: 'center', gap: token.marginXS, padding: token.paddingLG } }}><span className="integration-node-brand">{row.logo ? <img src={row.logo} alt="" /> : <strong>{row.mark || row.type}</strong>}</span><span>{row.type.includes('Allegro') || row.type.includes('eBay') ? 'Marketplace' : 'Połączenie'}</span><small>{row.name}</small></Card>)}
          {!connected && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={emptyMessage} />}
        </div>
      </div>
      <div className="integration-actions">
        <Button type="primary" icon={<PlusOutlined />} onClick={() => { setFeedback(''); setPickerOpen(true); }}>Dodaj integrację</Button>
      </div>
    </Card>
    <Card className="integration-settings" title="Ustawienia integracji" extra={loading ? <Tag>Sprawdzanie…</Tag> : <Tag color={connected ? 'success' : undefined}>{connected} aktywnych</Tag>}>
      {errors.length > 0 && <Alert type="warning" showIcon message={errors.join(' ')} action={<Button size="small" onClick={() => void load()}>Odśwież</Button>} style={{ marginBottom: token.margin }} />}
      <Table<Row> rowKey="key" columns={columns} dataSource={rows} pagination={false} scroll={{ x: 900 }} locale={{ emptyText: emptyMessage }} components={{ body: { wrapper: (props: HTMLAttributes<HTMLTableSectionElement>) => <tbody {...props} data-current-integrations /> } }} />
    </Card>
    {slackOpen && slack && <SlackSettings status={slack} outcome={slackOutcome} update={setSlack} close={() => { setSlackOpen(false); setSlackOutcome(undefined); }} />}
    <IntegrationPickerModal open={pickerOpen} visible={visible} query={query} feedback={feedback} visualTokens={visualTokens} token={token} onQuery={setQuery} onChoose={choose} onClose={() => { setPickerOpen(false); setQuery(''); }} />
    {pickerOpen && createPortal(<div id="integration-picker" role="dialog" aria-modal="true" aria-labelledby="integration-picker-title" className="integration-picker" onKeyDown={event => { if (event.key === 'Escape') setPickerOpen(false); }} style={{ position: 'fixed', inset: 0, zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', margin: 0, padding: token.paddingLG, background: token.colorBgMask, border: 0, boxShadow: 'none', width: '100vw', maxWidth: 'none', maxHeight: 'none', color: token.colorText }}>
      <div className="integration-picker-panel flex flex-col min-h-0" style={{ ...visualTokens, width: 'min(1040px, 100%)', maxHeight: 'min(820px, 100%)', overflow: 'hidden', border: `1px solid ${token.colorBorder}`, borderRadius: token.borderRadiusLG, background: token.colorBgElevated, boxShadow: token.boxShadowSecondary }}>
      <header><div><span className="eyebrow">CENTRUM INTEGRACJI</span><Typography.Title id="integration-picker-title" level={2}>Wybierz system do połączenia</Typography.Title><Typography.Paragraph>Połącz kanał sprzedaży, sklep, dostawy lub fakturowanie z Sellio.</Typography.Paragraph></div><Button className="integration-picker-close" type="text" aria-label="Zamknij" onClick={() => setPickerOpen(false)}>×</Button></header>
      <label className="integration-picker-search"><SearchOutlined /><Input className="!items-center" type="search" autoFocus allowClear value={query} onChange={event => setQuery(event.target.value)} placeholder="Szukaj integracji" aria-label="Szukaj integracji" variant="borderless" /></label>
      <div className="integration-picker-grid" data-integration-grid>{visible.map(item => <Button key={item.id} className="integration-choice" data-integration-choice={item.id} aria-label={`${item.name} - ${item.type}${item.ready ? '' : ', wkrótce'}`} onClick={() => choose(item)} style={lightCardTokens}><span className={`integration-choice-logo integration-choice-logo-${item.id}`}>{item.logo ? <img src={item.logo} alt="" /> : <strong>{item.mark}</strong>}</span><span className="integration-choice-copy grid gap-[var(--space-1)] pt-3.25 pr-3.25 pb-1.25 pl-3.25"><strong>{item.name}</strong><small>{item.type}</small></span><span className={`integration-choice-state${item.ready ? ' ready' : ''}`}>{item.ready ? 'Połącz' : 'Wkrótce'}</span></Button>)}</div>
      {feedback && <p className="integration-picker-feedback" role="status">{feedback}</p>}
      </div>
    </div>, document.body)}
  </div>;
}

export default function IntegrationsOverview() { return <AdminAntProvider><IntegrationsOverviewContent /></AdminAntProvider>; }
