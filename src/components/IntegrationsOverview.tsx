import IntegrationSyncSettings from './IntegrationSyncSettings';
import InpostPanel from './InpostPanel';
import { lazy, Suspense, cloneElement, isValidElement, useCallback, useEffect, useMemo, useRef, useState, type HTMLAttributes, type ReactNode } from 'react';
import { Alert, Button, Card, Empty, Input, Modal, Space, Table, Tag, Typography, theme } from 'antd';
import type { TableColumnsType } from 'antd';
import { PlusOutlined, SearchOutlined, SettingOutlined, TruckOutlined } from '@ant-design/icons';
import AdminAntProvider from './ui/AdminAntProvider';
import { authenticatedFetch } from '../lib/auth';
import './integrations-overview.css';
import { polkurierStatus, type PolkurierStatus } from '../lib/polkurier-client';
const PolkurierSettings = lazy(() => import('./PolkurierSettings'));
import { slackRequest } from '../lib/slack-client';
const SlackSettings = lazy(() => import('./SlackSettings'));
import type { SlackStatus } from '../lib/slack-events';

type Store = { id: string; external_id: string; provider: 'fakturownia' | 'woocommerce' | 'prestashop' | 'csv' | 'subiekt'; name: string; site_url: string; stock_writeback_enabled?: boolean };
type AllegroState = { connected: boolean; reconnect?: boolean; account?: { login?: string } | null };
type EbayState = { connected: boolean; reconnect?: boolean; account?: { username?: string; marketplace?: string } | null };
type Integration = { id: string; name: string; type: string; mark?: string; logo?: string; ready?: boolean };
type Row = { key: string; type: string; typeClass: string; name: string; mark?: string; logo?: string; read: string[]; write: string[]; configure: 'allegro' | 'ebay' | 'slack' | 'polkurier' | Store['provider']; externalId?: string; demoOnly?: boolean };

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
  { id: 'subiekt', name: 'Subiekt GT', type: 'Magazyn InsERT GT 1.89', logo: '/brands/subiekt-gt-logo.png', ready: true },
  { id: 'csv', name: 'Produkty bez sklepu', type: 'Import pliku CSV', logo: '/brands/csv.svg', ready: true },
  { id: 'woocommerce', name: 'WooCommerce', type: 'Sklep WordPress', logo: '/brands/woocommerce-logo.svg', ready: true },
  { id: 'prestashop', name: 'PrestaShop', type: 'Sklep internetowy', logo: '/brands/prestashop-logo.svg', ready: true },
  { id: 'allegro', name: 'Allegro', type: 'Marketplace', logo: '/brands/allegro-logo.svg', ready: true },
  { id: 'ebay', name: 'eBay', type: 'Marketplace', logo: '/brands/ebay-logo.svg', ready: true },
  { id: 'erli', name: 'ERLI.pl', type: 'Marketplace', mark: 'ERLI', logo: '/brands/erli-logo.svg' },
  { id: 'inpost', name: 'InPost', type: 'Dostawy', mark: 'InPost', logo: '/brands/inpost-logo.svg', ready: true },
  { id: 'polkurier', name: 'Polkurier', type: 'Dostawy', mark: 'Polkurier', logo: '/brands/polkurier-logo.svg', ready: true },
  { id: 'apaczka', name: 'Apaczka', type: 'Dostawy', logo: '/brands/apaczka-current.png' },
  { id: 'dpd', name: 'DPD', type: 'Dostawy', mark: 'dpd', logo: '/brands/dpd-current.svg' },
  { id: 'furgonetka', name: 'Furgonetka', type: 'Dostawy', mark: 'Furgonetka', logo: '/brands/furgonetka-current.svg' },
  { id: 'fakturownia', name: 'Fakturownia', type: 'Faktury', logo: '/brands/fakturownia-logo.svg', ready: true },
  { id: 'slack', name: 'Slack', type: 'Powiadomienia', logo: '/brands/slack-logo.svg', ready: true },
];

const demoSamples: Array<Omit<Row, 'demoOnly'>> = [
  { key: 'demo-subiekt', type: 'Subiekt GT', typeClass: 'subiekt-type', name: 'Firma demo', logo: '/brands/subiekt-gt-logo.png', read: ['Produkty', 'Ceny', 'Stany'], write: ['Stany (PW/RW)'], configure: 'subiekt' },
  { key: 'demo-csv', type: 'Produkty bez sklepu', typeClass: 'csv-type', name: 'Przykładowy plik CSV', mark: 'CSV', logo: '/brands/csv.svg', read: ['Produkty', 'Ceny', 'Stany'], write: ['Brak - import CSV'], configure: 'csv' },
  { key: 'demo-woocommerce', type: 'WooCommerce', typeClass: 'woo-type', name: 'Sklep demonstracyjny', logo: '/brands/woocommerce-logo.svg', read: ['Produkty', 'Ceny', 'Stany'], write: ['Zamówienia', 'Statusy'], configure: 'woocommerce' },
  { key: 'demo-prestashop', type: 'PrestaShop', typeClass: 'prestashop-type', name: 'Sklep demonstracyjny', mark: 'PS', logo: '/brands/prestashop-logo.svg', read: ['Produkty', 'Ceny', 'Stany'], write: ['Zamówienia', 'Statusy'], configure: 'prestashop' },
  { key: 'demo-allegro', type: 'Allegro', typeClass: 'allegro-type', name: 'Konto demonstracyjne', logo: '/brands/allegro-logo.svg', read: ['Oferty', 'Statusy'], write: ['Oferty', 'Stany'], configure: 'allegro' },
  { key: 'demo-ebay', type: 'eBay', typeClass: 'ebay-type', name: 'przemi-0', logo: '/brands/ebay-logo.svg', read: ['Oferty', 'Zamówienia'], write: ['Oferty', 'Stany'], configure: 'ebay' },
  { key: 'demo-polkurier', type: 'Polkurier', typeClass: 'polkurier-type', name: 'Polkurier · Sandbox', mark: 'Polkurier', logo: '/brands/polkurier-logo.svg', read: ['Wyceny', 'Etykiety', 'Statusy'], write: ['Zlecenia'], configure: 'polkurier' },
  { key: 'demo-fakturownia', type: 'Fakturownia', typeClass: 'fakturownia-type', name: 'Konto demonstracyjne', logo: '/brands/fakturownia-logo.svg', mark: 'F', read: ['Faktury', 'PDF'], write: ['Brak - odczyt dokumentów'], configure: 'fakturownia' },
  { key: 'demo-slack', type: 'Slack', typeClass: 'slack-type', name: 'Demo · #general', logo: '/brands/slack-logo.svg', read: ['Brak'], write: ['Centrum zadań'], configure: 'slack' },
];

function uniqueStores(stores: Store[]) {
  return stores.filter((store, index, list) => list.findIndex(item => item.id === store.id) === index);
}

const logoSizes: Record<string, string> = {
  subiekt: 'w-[132px] h-12', csv: 'size-10', woocommerce: 'w-[120px] h-12',
  prestashop: 'w-[132px] h-10', allegro: 'w-[116px] h-12', ebay: 'w-[110px] h-11',
  erli: 'w-[108px] h-11', inpost: 'w-[124px] h-[58px]', polkurier: 'w-[132px] h-11',
  apaczka: 'w-[128px] h-12', dpd: 'w-[112px] h-12', furgonetka: 'w-[138px] h-11',
  fakturownia: 'w-[124px] h-12', slack: 'size-11',
};
function IntegrationLogo({ id, logo, label, compact = false }: { id: string; logo?: string; label: string; compact?: boolean }) {
  const source = integrations.find(item => item.id === id)?.logo || logo;
  return <span className="grid h-[72px] w-full shrink-0 place-items-center px-4 text-[#24272d]">
    {source ? <img src={source} alt={label} loading="lazy" decoding="async" className={`block max-w-full object-contain ${compact ? 'scale-[0.85]' : ''} ${logoSizes[id] || 'w-[124px] h-12'}`} /> : <strong className="text-xl">{label}</strong>}
  </span>;
}

function ProviderTag({ label, logo, icon }: { label: string; logo?: string; icon?: ReactNode }) {
  const wideLogo = logo?.endsWith('subiekt-gt-logo.png') === true;
  return <span className="inline-flex min-w-0 max-w-full items-center gap-3 align-middle text-[var(--text)]">
    <span className="inline-grid size-9 shrink-0 place-items-center rounded-lg border border-[#e3e6eb] bg-white" aria-hidden="true">
      {logo ? <img src={logo} alt="" className={`block h-5 object-contain ${wideLogo ? 'w-[30px]' : 'w-5'}`} width={wideLogo ? 30 : 20} height={20} /> : icon}
    </span>
    <span className="text-sm font-medium leading-normal whitespace-normal [overflow-wrap:anywhere]">{label}</span>
  </span>;
}

function IntegrationPickerModal({ open, visible, query, feedback, visualTokens, token, onQuery, onChoose, onClose, afterClose }: { open: boolean; visible: Integration[]; query: string; feedback: string; visualTokens: React.CSSProperties; token: any; onQuery: (value: string) => void; onChoose: (item: Integration) => void; onClose: () => void; afterClose: () => void }) {
  useEffect(() => {
    if (!open) return;
    const modal = document.querySelector('.integration-picker-modal-wrap .ant-modal');
    modal?.setAttribute('id', 'integration-picker');
    modal?.setAttribute('aria-label', 'Wybierz system do połączenia');
  }, [open]);

  return <Modal open={open} afterClose={afterClose} onCancel={onClose} footer={null} closable={false} title={<span className="integration-picker-accessible-title">Wybierz system do połączenia</span>} modalRender={node => isValidElement(node) ? cloneElement(node as React.ReactElement<{ id?: string }>, { id: 'integration-picker' }) : node} width={1040} wrapClassName="integration-picker-modal-wrap" className="integration-picker-modal" destroyOnHidden>
    <div className="integration-picker-panel flex flex-col min-h-0" style={{ ...visualTokens, maxHeight: 'min(820px, 100%)', overflow: 'hidden', border: `1px solid ${token.colorBorder}`, borderRadius: token.borderRadiusLG, background: token.colorBgElevated, boxShadow: token.boxShadowSecondary }}>
      <header><div><span className="eyebrow">CENTRUM INTEGRACJI</span><Typography.Title id="integration-picker-title-ant" level={2}>Wybierz system do połączenia</Typography.Title><Typography.Paragraph>Połącz kanał sprzedaży, sklep, dostawy lub fakturowanie z Sellio.</Typography.Paragraph></div><Button className="integration-picker-close" type="text" aria-label="Zamknij" onClick={onClose}>×</Button></header>
      <label className="integration-picker-search"><SearchOutlined /><Input className="!items-center" type="search" autoFocus allowClear value={query} onChange={event => onQuery(event.target.value)} placeholder="Szukaj integracji" aria-label="Szukaj integracji" variant="borderless" /></label>
      <div className="integration-picker-grid auto-rows-[minmax(176px,auto)]" data-integration-grid>{visible.map(item => <Button key={item.id} className="integration-choice h-full! basis-auto! gap-0!" data-integration-choice={item.id} aria-label={`${item.name} - ${item.type}${item.ready ? '' : ', wkrótce'}`} onClick={() => onChoose(item)} style={lightCardTokens}><IntegrationLogo id={item.id} logo={item.logo} label={item.name} compact /><span className="mt-3 grid justify-items-center gap-1 px-2.5 py-2 text-center text-sm"><strong>{item.name}</strong></span><span className={`integration-choice-state${item.ready ? ' ready' : ''} self-center! mt-0! mx-2.5! mb-2.5!`}>{item.ready ? 'Połącz' : 'Wkrótce'}</span></Button>)}</div>
      {feedback && <p className="integration-picker-feedback" role="status">{feedback}</p>}
    </div>
  </Modal>;
}

function IntegrationsOverviewContent({ demo = false }: { demo?: boolean }) {
  const { token } = theme.useToken();
  const mapRef = useRef<HTMLDivElement>(null);
  const [wireLayout, setWireLayout] = useState<{ width: number; height: number; paths: Array<{ d: string; kind: 'branch' | 'bus' | 'trunk' | 'core'; centerX?: number }> }>({ width: 1, height: 1, paths: [] });
  const [polkurier, setPolkurier] = useState<PolkurierStatus>();
  const [inpostOpen, setInpostOpen] = useState(false);
  const [polkurierOpen, setPolkurierOpen] = useState(false);
  const [slack, setSlack] = useState<SlackStatus>();
  const [slackOutcome, setSlackOutcome] = useState<string>();
  const [slackOpen, setSlackOpen] = useState(false);
  const [pendingIntegration, setPendingIntegration] = useState<string>();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [feedback, setFeedback] = useState('');
  const [stores, setStores] = useState<Store[]>([]);
  const [allegro, setAllegro] = useState<AllegroState>({ connected: false });
  const [ebay, setEbay] = useState<EbayState>({ connected: false });
  const [loading, setLoading] = useState(true);
  const [errors, setErrors] = useState<string[]>([]);

  const openDialog = useCallback((kind: string, externalId?: string) => {
    if (kind === 'inpost') { setInpostOpen(true); return; }
    if (kind === 'polkurier') { setPolkurierOpen(true); return; }
    if (kind === 'slack') { setSlackOpen(true); return; }
    window.dispatchEvent(new CustomEvent('sellio:open-integration', { detail: { kind, externalId } }));
  }, []);

  const load = useCallback(async () => {
    setLoading(true); setErrors([]);
    const read = async (path: string) => { const response = await authenticatedFetch(path); if (!response.ok) throw new Error(path); return response.json(); };
    const results = await Promise.allSettled([read('/v1/admin/integrations/stores'), read('/v1/admin/allegro/status'), read('/v1/admin/ebay/status'), slackRequest(), polkurierStatus()]);
    const [storeResult, allegroResult, ebayResult, slackResult, polkurierResult] = results;
    const nextErrors: string[] = [];
    setStores(storeResult.status === 'fulfilled' && Array.isArray(storeResult.value) ? uniqueStores(storeResult.value) : []);
    if (storeResult.status === 'rejected' || !Array.isArray(storeResult.value)) nextErrors.push('Nie udało się sprawdzić sklepów.');
    if (allegroResult.status === 'fulfilled') setAllegro({ ...allegroResult.value, connected: allegroResult.value.connected === true && !allegroResult.value.reconnect });
    else nextErrors.push('Nie udało się odczytać statusu Allegro.');
    if (ebayResult.status === 'fulfilled') setEbay({ ...ebayResult.value, connected: ebayResult.value.connected === true && !ebayResult.value.reconnect });
    else nextErrors.push('Nie udało się odczytać statusu eBay.');
    if (slackResult.status === 'fulfilled') setSlack(slackResult.value);
    else nextErrors.push('Nie udało się odczytać ustawień Slacka.');
    if (polkurierResult.status === 'fulfilled') setPolkurier(polkurierResult.value);
    else nextErrors.push('Nie udało się odczytać ustawień Polkuriera.');
    setErrors(demo ? [] : nextErrors); setLoading(false);
  }, [demo]);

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

  const connected = stores.length + Number(allegro.connected) + Number(ebay.connected) + Number(!!slack?.connected) + Number(!!polkurier?.connected);
  const rows = useMemo<Row[]>(() => {
    const next: Row[] = [];
    if (allegro.connected) next.push({ key: 'allegro', type: 'Allegro', typeClass: 'allegro-type', logo: '/brands/allegro-logo.svg', name: allegro.account?.login || 'Konto Allegro', read: ['Oferty', 'Statusy'], write: ['Oferty', 'Stany'], configure: 'allegro' });
    if (ebay.connected) next.push({ key: 'ebay', type: 'eBay', typeClass: 'ebay-type', logo: '/brands/ebay-logo.svg', name: ebay.account?.username || 'Konto eBay', read: ['Oferty', 'Zamówienia'], write: ['Oferty', 'Stany'], configure: 'ebay' });
    if (polkurier?.connected) next.push({ key: 'polkurier', type: 'Polkurier', typeClass: 'polkurier-type',
      name: polkurier.sandbox ? 'Polkurier · Sandbox' : 'Polkurier', read: ['Wyceny', 'Etykiety', 'Statusy'], write: ['Zlecenia'], configure: 'polkurier' });
    if (slack?.connected) next.push({ key: 'slack', type: 'Slack', typeClass: 'slack-type', logo: '/brands/slack-logo.svg', name: slack.channel ? [slack.team, slack.channel].filter(Boolean).join(' · ') : 'Powiadomienia Slack', read: ['Brak'], write: ['Centrum zadań'], configure: 'slack' });
    stores.forEach(store => {
      const meta = store.provider === 'subiekt' ? ['Subiekt GT', 'Subiekt GT', 'subiekt-type'] : store.provider === 'csv' ? ['Produkty bez sklepu', 'CSV', 'csv-type'] : store.provider === 'fakturownia' ? ['Fakturownia', 'F', 'fakturownia-type'] : store.provider === 'prestashop' ? ['PrestaShop', 'PS', 'prestashop-type'] : ['WooCommerce', 'WOO', 'woo-type'];
      const logos: Partial<Record<Store['provider'], string>> = { woocommerce: '/brands/woocommerce-logo.svg', prestashop: '/brands/prestashop-logo.svg', fakturownia: '/brands/fakturownia-logo.svg', csv: '/brands/csv.svg', subiekt: '/brands/subiekt-gt-logo.png' };
      next.push({ key: store.id, type: meta[0], typeClass: meta[2], mark: meta[1], logo: logos[store.provider], name: store.name, read: store.provider === 'fakturownia' ? ['Faktury', 'PDF'] : ['Produkty', 'Ceny', 'Stany'], write: store.provider === 'subiekt' ? ['Stany (PW/RW)'] : store.provider === 'csv' ? ['Brak - import CSV'] : store.provider === 'fakturownia' ? ['Brak - odczyt dokumentów'] : ['Zamówienia', 'Statusy'], configure: store.provider, externalId: store.external_id });
    });
    return next;
  }, [allegro, ebay, stores, slack, polkurier]);
  const displayRows = demo ? demoSamples.map(row => ({ ...row, demoOnly: row.configure === 'slack' ? !slack?.connected : row.configure === 'polkurier' ? !polkurier?.connected : true })) : rows;
  const displayCount = demo ? displayRows.length : connected;

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    let frame = 0;
    const measure = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const mapRect = map.getBoundingClientRect();
        const boxes = [...map.querySelectorAll<HTMLElement>('[data-integration-card]')].map((element, index) => {
          const rect = element.getBoundingClientRect();
          return { index, left: rect.left - mapRect.left, right: rect.right - mapRect.left, top: rect.top - mapRect.top, bottom: rect.bottom - mapRect.top, center: rect.left - mapRect.left + rect.width / 2 };
        }).sort((a, b) => a.top - b.top || a.left - b.left);
        if (!boxes.length || mapRect.width <= 0) { setWireLayout({ width: Math.max(1, mapRect.width), height: Math.max(1, mapRect.height), paths: [] }); return; }
        const rows: Array<typeof boxes> = [];
        for (const box of boxes) {
          const row = rows.find(items => Math.abs(items[0].top - box.top) < 3);
          if (row) row.push(box); else rows.push([box]);
        }
        const paths: typeof wireLayout.paths = [];
        rows.forEach((row, rowIndex) => {
          const y = Math.max(8, row[0].top - 18);
          if (row.length > 1) paths.push({ kind: 'bus', d: `M ${row[0].center} ${y} H ${row[row.length - 1].center}` });
          row.forEach(box => paths.push({ kind: 'branch', centerX: box.center, d: `M ${box.center} ${y} V ${box.top}` }));
          if (rowIndex === 0) {
            const core = map.querySelector<HTMLElement>('[data-integration-core]')?.getBoundingClientRect();
            if (core) {
              const coreX = core.left - mapRect.left + core.width / 2;
              const coreBottom = core.bottom - mapRect.top;
              const stem = Math.min(y - 6, coreBottom + 16);
              paths.push({ kind: 'core', d: `M ${coreX} ${coreBottom} V ${stem} H ${(row[0].center + row[row.length - 1].center) / 2} V ${y}` });
            }
          }
        });
        setWireLayout({ width: mapRect.width, height: mapRect.height, paths });
      });
    };
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(map);
    const nodes = map.querySelector('[data-current-integration-nodes]');
    if (nodes) observer?.observe(nodes);
    const core = map.querySelector('[data-integration-core]');
    if (core) observer?.observe(core);
    for (const card of map.querySelectorAll('[data-integration-card]')) observer?.observe(card);
    window.addEventListener('resize', measure);
    measure();
    return () => { if (frame) cancelAnimationFrame(frame); observer?.disconnect(); window.removeEventListener('resize', measure); };
  }, [displayRows.length, displayCount]);

  const columns: TableColumnsType<Row> = [
    { title: 'Typ', dataIndex: 'type', render: (value: string, row) => <ProviderTag label={value} logo={row.logo} icon={row.configure === 'polkurier' ? <TruckOutlined aria-hidden="true" style={{ fontSize: 20, color: 'var(--accent)' }} /> : undefined} /> },
    { title: 'Nazwa', dataIndex: 'name', render: (value: string) => <Typography.Text strong>{value}</Typography.Text> },
    { title: 'Pobierane dane', dataIndex: 'read', render: (values: string[]) => <Space wrap size={[4, 4]}>{values.map(value => <Tag key={value} color="success">{value}</Tag>)}</Space> },
    { title: 'Wysyłane dane', dataIndex: 'write', render: (values: string[]) => <Space wrap size={[4, 4]}>{values.map(value => <Tag key={value} color={value.startsWith('Brak') ? undefined : 'processing'}>{value}</Tag>)}</Space> },
    { title: 'Akcje', key: 'actions', align: 'right', render: (_, row) => <Button type="link" icon={<SettingOutlined />} className="integration-configure" data-integration-configure={row.configure} data-integration-store-id={row.externalId} onClick={() => openDialog(row.configure, row.externalId)}>Konfiguruj</Button> },
  ];

  const visible = integrations.filter(item => `${item.name} ${item.type}`.toLocaleLowerCase('pl').includes(query.trim().toLocaleLowerCase('pl')));
  const choose = (item: Integration) => {
    if ((item.id === 'slack' && !slack) || (item.id === 'polkurier' && !polkurier)) { setFeedback(loading ? 'Trwa pobieranie ustawień.' : 'Odśwież ustawienia integracji.'); return; }
    if (item.ready) { setPendingIntegration(item.id); setPickerOpen(false); }
    else setFeedback(`${item.name} będzie dostępna wkrótce.`);
  };
  const emptyMessage = loading ? 'Sprawdzanie aktywnych integracji…' : errors.length ? 'Nie udało się potwierdzić wszystkich połączeń.' : 'Brak aktywnych integracji. Kliknij „Dodaj integrację”, aby połączyć pierwszy system.';

  const visualTokens = { '--integration-radius': `${token.borderRadiusLG}px` } as React.CSSProperties;
  return <div className="integration-ant-overview min-w-0">
    <Card className="integration-overview" styles={{ body: { padding: 0 } }}>
      <div className="relative flex min-h-0 flex-col items-center px-6 pt-8 pb-6 max-[600px]:px-3 max-[600px]:pb-3" ref={mapRef} data-integration-map>
        <div className="relative z-2 grid h-[84px] w-52 max-w-full place-items-center rounded-[5px] border border-[#b7bbc6] px-6 py-4 shadow-none bg-white!" style={lightCardTokens} data-integration-core>
          <img src="/logo-sellnexo-dark.png" alt="Sellnexo" width={208} height={50} className="h-auto w-40 max-w-full" />
        </div>
        <svg className="integration-wires" data-integration-wires data-connected={displayCount ? 'true' : 'false'} aria-hidden="true" viewBox={`0 0 ${wireLayout.width} ${wireLayout.height}`} preserveAspectRatio="none">
          {wireLayout.paths.map((path, index) => <path key={`${path.kind}-${index}`} d={path.d} data-wire-kind={path.kind} data-wire-center-x={path.centerX} />)}
        </svg>
        <div className="relative z-1 mt-[42px] flex w-full max-w-[1440px] flex-wrap items-stretch justify-center gap-x-8 gap-y-[42px] max-[600px]:gap-x-3" data-current-integration-nodes>
          {displayRows.map(row => <Card key={row.key} data-integration-card={row.key} style={lightCardTokens}
            className="w-[calc((100%_-_160px)/6)] min-w-0 max-w-full shrink-0 rounded-[5px]! border-[#b7bbc6]! shadow-none! bg-white! max-[1100px]:w-[calc((100%_-_96px)/4)] max-[800px]:w-[calc((100%_-_64px)/3)] max-[600px]:w-[calc((100%_-_12px)/2)] max-[360px]:w-full"
            size="small" variant="outlined"
            classNames={{ body: 'grid! h-full min-h-[136px] grid-rows-[72px_24px] content-center place-items-center gap-2! px-2.5! py-3! max-[600px]:px-2!' }}>
            <IntegrationLogo id={row.configure} logo={row.logo} label={row.type} />
            <small title={row.name} className={`block min-h-6 w-fit min-w-0 max-w-full truncate rounded-full border border-current bg-transparent px-2 py-[3px] text-center text-[11px] leading-4 font-medium ${['allegro', 'ebay'].includes(row.configure) ? 'text-[#3574c5]' : ['woocommerce', 'prestashop'].includes(row.configure) ? 'text-[#58841d]' : row.configure === 'polkurier' ? 'text-[#087f82]' : 'text-[#667085]'}`}>{row.name}</small>
          </Card>)}
          {!displayCount && <Empty className="col-span-full" image={Empty.PRESENTED_IMAGE_SIMPLE} description={emptyMessage} />}
        </div>
      </div>
      <div className="integration-actions">
        <Button type="primary" disabled={loading} icon={<PlusOutlined />} onClick={() => { setFeedback(''); setPickerOpen(true); }}>Dodaj integrację</Button>
      </div>
    </Card>
    {demo && <Alert className="mx-6 mb-4" type="info" showIcon message="Wersja demo pokazuje przykłady wszystkich gotowych integracji. Rzeczywiste konta nie są łączone." />}
    <Card className="integration-settings" title={demo ? 'Gotowe integracje w demo' : 'Ustawienia integracji'} extra={loading ? <Tag>Sprawdzanie…</Tag> : <Tag color={displayCount ? 'success' : undefined}>{demo ? `${displayCount} gotowych` : `${connected} aktywnych`}</Tag>}>
      {errors.length > 0 && <Alert type="warning" showIcon message={errors.join(' ')} action={<Button size="small" onClick={() => void load()}>Odśwież</Button>} style={{ marginBottom: token.margin }} />}
      <Table<Row> rowKey="key" columns={demo ? columns.map(column => column.key === 'actions' ? { ...column, title: 'Demo', render: (_, row) => row.demoOnly ? <Tag color="processing">Przykład</Tag> : <Button type="link" data-integration-configure={row.configure} onClick={() => openDialog(row.configure)}>Konfiguruj</Button> } : column) : columns} dataSource={displayRows} pagination={false} scroll={{ x: 900 }} locale={{ emptyText: emptyMessage }} components={{ body: { wrapper: (props: HTMLAttributes<HTMLTableSectionElement>) => <tbody {...props} data-current-integrations /> } }} />
    </Card>
    <IntegrationSyncSettings channels={displayRows} demo={demo} loading={loading} configure={openDialog} />
    <Modal title="Integracja InPost" open={inpostOpen} onCancel={() => setInpostOpen(false)} footer={null} width={850} destroyOnHidden><InpostPanel demo={demo} /></Modal>
    {polkurierOpen && polkurier && <Suspense fallback={<div role="status">Wczytywanie konfiguracji...</div>}><PolkurierSettings status={polkurier} update={setPolkurier} close={() => setPolkurierOpen(false)} /></Suspense>}
    {slackOpen && slack && <Suspense fallback={<div role="status">Wczytywanie konfiguracji...</div>}><SlackSettings status={slack} outcome={slackOutcome} update={setSlack} close={() => { setSlackOpen(false); setSlackOutcome(undefined); }} /></Suspense>}
    <IntegrationPickerModal open={pickerOpen} visible={visible} query={query} feedback={feedback} visualTokens={visualTokens} token={token} onQuery={setQuery} onChoose={choose} onClose={() => setPickerOpen(false)}
      afterClose={() => {
        setQuery('');
        if (pendingIntegration) openDialog(pendingIntegration);
        setPendingIntegration(undefined);
      }} />

  </div>;
}

export default function IntegrationsOverview({ demo = false }: { demo?: boolean }) { return <AdminAntProvider><IntegrationsOverviewContent demo={demo} /></AdminAntProvider>; }
