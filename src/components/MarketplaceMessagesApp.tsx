import { ConfigProvider, Empty, Tabs, Typography, theme } from 'antd';
import AdminAntProvider from './ui/AdminAntProvider';
import AllegroMessages from './AllegroMessages';

function Content({ initialPreview }: { initialPreview: boolean }) {
  const { token } = theme.useToken();
  const marketplaceTab = (name: string, logo: string, className: string) => <span className="marketplace-tab-label"><img className={`marketplace-tab-logo ${className}`} src={logo} alt="" aria-hidden="true" /><span className="marketplace-tab-name">{name}</span></span>;
  return <ConfigProvider theme={{ components: { Segmented: { trackBg: 'color-mix(in srgb, var(--text) 3%, var(--surface))', itemSelectedBg: 'var(--surface)', itemSelectedColor: 'var(--text)', itemHoverBg: 'color-mix(in srgb, var(--text) 6%, var(--surface))' } } }}><section className="messages-center" data-marketplace-messages aria-label="Wiadomości od klientów" style={{ minWidth: 0 }}>
    <Tabs defaultActiveKey="allegro" size="large" items={[
      { key: 'allegro', label: marketplaceTab('Allegro', '/brands/allegro.ico', 'marketplace-tab-logo-allegro'), children: <AllegroMessages initialPreview={initialPreview} /> },
      { key: 'ebay', label: marketplaceTab('eBay', '/brands/ebay-logo.svg', 'marketplace-tab-logo-ebay'), children: <div style={{ padding: `${token.paddingXL * 2}px ${token.paddingLG}px`, border: `1px solid ${token.colorBorderSecondary}`, borderRadius: token.borderRadiusLG, background: token.colorBgContainer }}><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={<><Typography.Title level={5}>Wiadomości eBay</Typography.Title><Typography.Text type="secondary">Obsługa wiadomości z eBay nie jest jeszcze dostępna.</Typography.Text></>} /></div> },
    ]} />
  </section></ConfigProvider>;
}
export default function MarketplaceMessagesApp({ initialPreview = false }: { initialPreview?: boolean }) { return <AdminAntProvider><Content initialPreview={initialPreview} /></AdminAntProvider>; }
